type StickerSource = {
  stickerCode?: unknown;
  vehicleStickerCode?: unknown;
  chassisNumber?: unknown;
  vehicleId?: unknown;
};

/** Human-readable sticker printed on the scooter and shown to riders/staff. */
export function formatVehicleStickerCode(value: unknown) {
  const code = String(value ?? "").trim().replace(/^#/, "").toUpperCase();
  if (/^EVS-\d{3}$/.test(code)) return code;
  if (/^\d{1,3}$/.test(code)) return `EVS-${code.padStart(3, "0")}`;
  return code;
}

const CURRENT_FLEET_STICKER_CODES: Record<string, string> = {
  R6VA003COTL180327: "327",
  R6VA003COTL181378: "378",
  R6VA003COTL180297: "297",
  R6VA003COTL185088: "088",
  R6VA003COTL185191: "191",
  R6VA003COTL186211: "211",
  R6VA003COTL185169: "169",
  // The chassis ends in 169 too, so this scooter gets the next free code.
  R6VA003COTL186169: "170",
  R6VA003COTL185139: "139",
  R6VA003COTL186461: "461",
  R6VA003COTL177956: "956",
  R6VA003COTL181295: "295",
  // New supplier batch from the Dec 2026 chassis register.
  R6VA003COTL185057: "057",
  R6VA003COTL181337: "337",
  R6VA003COTL186180: "180",
  R6VA003COTL180252: "252",
  R6VA003COTL180249: "249",
  R6VA003COTL181385: "385",
  R6VA003COTL185179: "179",
  R6VA003COTL180258: "258",
  R6VA003COTL185058: "058",
  R6VA013COTL177835: "835",
  R6VA003COTL185093: "093",
  SSAPZL2606CH0149: "149",
};

function normalizedChassis(value: unknown) {
  return String(value ?? "").trim().toUpperCase();
}

function chassisBaseCode(value: unknown) {
  const digits = normalizedChassis(value).replace(/\D/g, "");
  return digits ? digits.slice(-3).padStart(3, "0") : "001";
}

function nextFreeCode(base: string, used: Set<string>) {
  const start = Number(base) % 1000;
  for (let offset = 0; offset < 1000; offset += 1) {
    const candidate = String((start + offset) % 1000).padStart(3, "0");
    if (!used.has(candidate)) return candidate;
  }
  throw new Error("All three-digit scooter sticker codes are in use.");
}

export function getVehicleStickerCode(source: StickerSource | null | undefined) {
  if (!source) return "";
  const stored = String(source.stickerCode ?? source.vehicleStickerCode ?? "").trim();
  if (/^\d{3}$/.test(stored)) return stored;

  const chassis = normalizedChassis(source.chassisNumber);
  return CURRENT_FLEET_STICKER_CODES[chassis] || chassisBaseCode(chassis);
}

export function withVehicleStickerCodes<T>(rows: T[]) {
  const sources = rows as Array<T & StickerSource>;
  const used = new Set<string>();
  const assigned = new Map<number, string>();

  // Respect already saved codes first so later imports do not renumber scooters.
  sources.forEach((row, index) => {
    const stored = String(row.stickerCode ?? "").trim();
    if (/^\d{3}$/.test(stored) && !used.has(stored)) {
      assigned.set(index, stored);
      used.add(stored);
    }
  });

  // Keep known chassis assignments stable, including the original duplicate 169 suffix.
  sources.forEach((row, index) => {
    if (assigned.has(index)) return;
    const known = CURRENT_FLEET_STICKER_CODES[normalizedChassis(row.chassisNumber)];
    if (known && !used.has(known)) {
      assigned.set(index, known);
      used.add(known);
    }
  });

  // Legacy and future records use the chassis suffix, probing for the next free
  // code when a suffix is already assigned. Sorting makes collision handling
  // deterministic across list order and refreshes.
  const remaining = sources
    .map((row, index) => ({ row, index }))
    .filter(({ index }) => !assigned.has(index))
    .sort((a, b) => {
      const chassisOrder = normalizedChassis(a.row.chassisNumber).localeCompare(
        normalizedChassis(b.row.chassisNumber)
      );
      return chassisOrder || String(a.row.vehicleId ?? "").localeCompare(String(b.row.vehicleId ?? ""));
    });

  for (const { row, index } of remaining) {
    const code = nextFreeCode(chassisBaseCode(row.chassisNumber), used);
    assigned.set(index, code);
    used.add(code);
  }

  return sources.map((row, index) => ({
    ...row,
    stickerCode: assigned.get(index) || "",
  })) as Array<T & { stickerCode: string }>;
}

export function nextVehicleStickerCode(chassisNumber: unknown, usedCodes: Iterable<string>) {
  const used = new Set(Array.from(usedCodes, (code) => String(code).trim()).filter(Boolean));
  const chassis = normalizedChassis(chassisNumber);
  const preferred = CURRENT_FLEET_STICKER_CODES[chassis] || chassisBaseCode(chassisNumber);
  return nextFreeCode(preferred, used);
}
