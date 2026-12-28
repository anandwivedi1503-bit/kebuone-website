#!/usr/bin/env python3
"""Create printable EVS QR stickers and a chassis-to-code manifest from an xlsx."""

from __future__ import annotations

import argparse
import csv
import io
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

import cv2
from PIL import Image, ImageDraw, ImageFont

NS = {
    "main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "rel": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}

KNOWN_CODES = {
    "327", "378", "297", "088", "191", "211", "169", "170", "139", "461", "956", "295",
}


def workbook_rows(path: Path) -> list[tuple[str, str]]:
    with zipfile.ZipFile(path) as book:
        strings: list[str] = []
        if "xl/sharedStrings.xml" in book.namelist():
            root = ET.fromstring(book.read("xl/sharedStrings.xml"))
            strings = [
                "".join(node.itertext())
                for node in root.findall("main:si", NS)
            ]
        sheet = ET.fromstring(book.read("xl/worksheets/sheet1.xml"))

        def value(cell: ET.Element) -> str:
            kind = cell.attrib.get("t", "")
            if kind == "inlineStr":
                inline = cell.find("main:is", NS)
                return "".join(inline.itertext()) if inline is not None else ""
            node = cell.find("main:v", NS)
            raw = node.text if node is not None and node.text else ""
            if kind == "s" and raw:
                return strings[int(raw)]
            return raw

        rows = sheet.findall("main:sheetData/main:row", NS)
        headings: dict[str, int] = {}
        records: list[tuple[str, str]] = []
        for row_index, row in enumerate(rows):
            cells: dict[int, str] = {}
            for cell in row.findall("main:c", NS):
                col = re.match(r"[A-Z]+", cell.attrib.get("r", ""))
                if col:
                    number = 0
                    for char in col.group(0):
                        number = number * 26 + ord(char) - 64
                    cells[number] = value(cell).strip()
            if row_index == 0:
                headings = {text.lower(): index for index, text in cells.items()}
                continue
            chassis_column = next((i for text, i in headings.items() if "chassis" in text), None)
            serial_column = next((i for text, i in headings.items() if "s.no" in text or "s.no." in text), None)
            chassis = cells.get(chassis_column or -1, "").strip().upper()
            serial = cells.get(serial_column or -1, str(row_index)).strip()
            if chassis:
                records.append((serial, chassis))
    return records


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = [
        Path("C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf"),
        Path("C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf"),
    ]
    for candidate in candidates:
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default(size=size)


def make_qr(payload: str, encoder: cv2.QRCodeEncoder) -> Image.Image:
    matrix = encoder.encode(payload)
    qr = Image.fromarray(matrix).convert("L")
    qr = qr.resize((440, 440), Image.Resampling.NEAREST)
    canvas = Image.new("L", (480, 480), 255)
    canvas.paste(qr, (20, 20))
    return canvas.convert("RGB")


def make_sticker(payload: str, chassis: str, encoder: cv2.QRCodeEncoder) -> Image.Image:
    image = Image.new("RGB", (700, 700), "white")
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((8, 8, 691, 691), radius=22, outline="#16233a", width=5)
    draw.text((350, 38), "EVUDDY SCOOTER", font=font(34, True), fill="#12233f", anchor="mt")
    qr = make_qr(payload, encoder)
    image.paste(qr, (110, 100))
    draw.text((350, 597), payload, font=font(48, True), fill="#0b1530", anchor="mt")
    draw.text((350, 658), chassis, font=font(18), fill="#34445d", anchor="mt")
    return image


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--workbook", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    records = workbook_rows(args.workbook)
    if not records:
        raise SystemExit("No chassis numbers found in the workbook.")

    args.output.mkdir(parents=True, exist_ok=True)
    encoder = cv2.QRCodeEncoder_create()
    used = set(KNOWN_CODES)
    manifest: list[dict[str, str]] = []
    stickers: list[tuple[str, str, Image.Image]] = []
    for serial, chassis in records:
        digits = re.sub(r"\D", "", chassis)
        start = int((digits[-3:] or "001"))
        code = next((f"{(start + offset) % 1000:03d}" for offset in range(1000)
                     if f"{(start + offset) % 1000:03d}" not in used), None)
        if code is None:
            raise SystemExit(f"No sticker ID available for {chassis}.")
        used.add(code)
        payload = f"EVS-{code}"
        stickers.append((payload, chassis, make_sticker(payload, chassis, encoder)))
        manifest.append({
            "source_row": serial,
            "sticker_code": payload,
            "qr_payload": payload,
            "chassis_number": chassis,
            "vehicle_id": "",
            "registration_number": "",
            "vehicle_model": "",
            "current_hub": "",
            "crm_status": "Awaiting required inventory details",
        })

    csv_path = args.output / "scooter-qr-manifest.csv"
    with csv_path.open("w", newline="", encoding="utf-8-sig") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(manifest[0]))
        writer.writeheader()
        writer.writerows(manifest)

    for payload, _, image in stickers:
        image.save(args.output / f"{payload}.png", dpi=(300, 300), optimize=True)

    page = Image.new("RGB", (2480, 3508), "white")
    page_draw = ImageDraw.Draw(page)
    page_draw.text((1240, 48), "EVUDDY · SCOOTER QR STICKERS", font=font(42, True), fill="#10213b", anchor="mt")
    page_draw.text((1240, 105), "Batch from supplied chassis register · 300 DPI", font=font(22), fill="#45536a", anchor="mt")
    cell_w, cell_h = 730, 820
    left, top = 110, 205
    for index, (payload, chassis, image) in enumerate(stickers):
        row, col = divmod(index, 3)
        x = left + col * 750
        y = top + row * 825
        page.paste(image.resize((cell_w, cell_h), Image.Resampling.LANCZOS), (x, y))
    contact_sheet_path = args.output / "scooter-qr-stickers-contact-sheet.pdf"
    page.save(contact_sheet_path, "PDF", resolution=300.0)

    # Print-ready bundle: one sticker per A4 page, plus a one-page PDF per
    # scooter for designers or printers that need individual files.
    print_pages: list[Image.Image] = []
    individual_pdf_dir = args.output / "individual-pdfs"
    individual_pdf_dir.mkdir(parents=True, exist_ok=True)
    for payload, _, sticker in stickers:
        print_page = Image.new("RGB", (2480, 3508), "white")
        print_sticker = sticker.resize((2100, 2100), Image.Resampling.LANCZOS)
        print_page.paste(print_sticker, ((2480 - 2100) // 2, (3508 - 2100) // 2))
        print_pages.append(print_page)
        print_page.save(individual_pdf_dir / f"{payload}.pdf", "PDF", resolution=300.0)

    pdf_path = args.output / "scooter-qr-stickers.pdf"
    print_pages[0].save(
        pdf_path,
        "PDF",
        resolution=300.0,
        save_all=True,
        append_images=print_pages[1:],
    )

    readme = """EVUDDY scooter QR sticker pack

Each QR encodes the short EVS-### sticker ID, matching the existing EVUDDY scooter label format.
The CSV maps each sticker ID to the chassis number in the supplied workbook.

The print-ready scooter-qr-stickers.pdf has one sticker per A4 page. individual-pdfs contains
one print-ready PDF per sticker. scooter-qr-stickers-contact-sheet.pdf is a compact overview.

The workbook contains chassis numbers only. The CSV leaves vehicle ID, registration number,
vehicle model, and current hub blank because those are required CRM inventory fields. Add each
scooter to Fleet / Vehicle Management with its actual details before it will appear as bookable.
The QR identifies the scooter after its EVS sticker code is saved on the CRM vehicle record.
"""
    (args.output / "README.txt").write_text(readme, encoding="utf-8")

    zip_path = args.output.with_suffix(".zip")
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(args.output.rglob("*")):
            if path.is_file():
                archive.write(path, path.relative_to(args.output))

    print(f"created={len(stickers)}")
    print(f"pdf={pdf_path}")
    print(f"manifest={csv_path}")
    print(f"zip={zip_path}")


if __name__ == "__main__":
    main()
