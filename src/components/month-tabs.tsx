"use client";

import Link from "next/link";
import { useState } from "react";

const NAMES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const LONG = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

const shift = (month: string, delta: number) => {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/**
 * Selector de mes compacto: ‹ Diciembre 2026 › con un botón "Hoy" y, al tocar el mes, los 12 meses del año.
 * (Mismo nombre y datos de antes: `path`, `month` y `todayMonth`.)
 */
export function MonthTabs({ path, month, todayMonth }: { path: string; month: string; todayMonth: string }) {
  const [open, setOpen] = useState<string | null>(null); // se cierra solo al cambiar de mes
  const year = Number(month.slice(0, 4));
  const mm = month.slice(5);
  const isOpen = open === month;
  const href = (m: string) => `${path}?mes=${m}`;
  const arrow = "grid size-10 shrink-0 place-items-center rounded-full bg-white text-lg font-bold shadow-sm dark:bg-[#151c33]";

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Link href={href(shift(month, -1))} aria-label="Mes anterior" className={arrow}>‹</Link>
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => setOpen(isOpen ? null : month)}
          className="flex min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-extrabold shadow-sm dark:bg-[#151c33]"
        >
          📅 {LONG[Number(mm) - 1]} {year} <span aria-hidden className="text-slate-400">{isOpen ? "▴" : "▾"}</span>
        </button>
        <Link href={href(shift(month, 1))} aria-label="Mes siguiente" className={arrow}>›</Link>
        {month !== todayMonth && (
          <Link href={href(todayMonth)} className="shrink-0 rounded-full bg-emerald-500 px-3.5 py-2.5 text-sm font-extrabold text-white shadow-sm">Hoy</Link>
        )}
      </div>

      {isOpen && (
        <div className="pop card">
          <div className="mb-2 flex items-center justify-between text-sm font-extrabold">
            <Link href={href(`${year - 1}-${mm}`)} aria-label="Año anterior" className="rounded-full px-3 py-1 hover:bg-slate-100 dark:hover:bg-slate-800">‹</Link>
            <span>{year}</span>
            <Link href={href(`${year + 1}-${mm}`)} aria-label="Año siguiente" className="rounded-full px-3 py-1 hover:bg-slate-100 dark:hover:bg-slate-800">›</Link>
          </div>
          <nav aria-label={`Meses de ${year}`} className="grid grid-cols-4 gap-2">
            {NAMES.map((name, i) => {
              const m = `${year}-${String(i + 1).padStart(2, "0")}`;
              const active = m === month;
              return (
                <Link
                  key={m}
                  href={href(m)}
                  onClick={() => setOpen(null)}
                  aria-current={active ? "page" : undefined}
                  className={`relative rounded-xl py-2 text-center text-sm font-bold ${
                    active ? "bg-emerald-500 text-white" : "bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700"
                  }`}
                >
                  {name}
                  {m === todayMonth && (
                    <span aria-label="mes actual" className={`absolute right-1.5 top-1.5 size-1.5 rounded-full ${active ? "bg-white" : "bg-emerald-500"}`} />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      )}
    </div>
  );
}
