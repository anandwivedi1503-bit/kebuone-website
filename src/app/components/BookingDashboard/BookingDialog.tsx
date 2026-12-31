"use client";

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

export default function BookingDialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number; right: number; bottom: number } | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const startDrag = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0 || (event.target as HTMLElement).closest("button") || !panel.current) return;
    const rect = panel.current.getBoundingClientRect();
    drag.current = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: PointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    const d = drag.current;
    const dx = Math.max(8 - d.left, Math.min(window.innerWidth - 8 - d.right, event.clientX - d.x));
    const dy = Math.max(8 - d.top, Math.min(window.innerHeight - 8 - d.bottom, event.clientY - d.y));
    setOffset({ x: dragOrigin.current.x + dx, y: dragOrigin.current.y + dy });
  };
  const dragOrigin = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", onKey); };
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(<div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={panel} role="dialog" aria-modal="true" aria-label={title} style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }} className={`max-h-[92dvh] w-full overflow-y-auto rounded-3xl bg-white shadow-2xl ${wide ? "max-w-2xl" : "max-w-lg"}`}>
      <header onPointerDown={event => { dragOrigin.current = offset; startDrag(event); }} onPointerMove={moveDrag} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4 sm:cursor-move sm:px-6">
        <h2 className="text-xl font-bold text-slate-950">{title}</h2>
        <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-3 py-2 font-semibold text-slate-700">Close</button>
      </header>
      <div className="p-5 sm:p-6">{children}</div>
    </section>
  </div>, document.body);
}
