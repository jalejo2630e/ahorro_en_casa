import Link from "next/link";
import { cop, iconFor } from "@/lib/format";
import { PayButton } from "./quick-pay";
import type { getIncomeBuckets } from "@/lib/finance";

type Bucket = ReturnType<typeof getIncomeBuckets>[number];

const DAY = (d: string | null) => (d ? `${Number(d.slice(8))}` : "—");
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const dateText = (d: string | null) => (d ? `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}` : "sin día fijo");

/**
 * Un sueldo por tarjeta: cuánto es, qué pagos se cubren con él y cuánto queda libre.
 * La barra muestra la parte del sueldo que se va en pagos.
 */
export function IncomeBuckets({ buckets, month }: { buckets: Bucket[]; month: string }) {
  if (buckets.length === 0) return null;
  const totalFree = buckets.reduce((a, b) => a + b.free, 0);
  return (
    <section aria-label="Qué paga cada sueldo" className="space-y-3">
      <div className="flex items-end justify-between gap-2">
        <h2 className="text-lg font-extrabold">Qué paga cada sueldo</h2>
        <Link href={`/ingresos?mes=${month}`} className="text-sm font-bold text-sky-600">Ver ingresos →</Link>
      </div>
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0">
        {buckets.map((b) => {
          const share = b.amount > 0 ? Math.min(b.obligations / b.amount, 1) : 1;
          const short = b.free < 0;
          return (
            <article key={`${b.scheduleId}-${b.key}`} className="card w-[84%] shrink-0 snap-center sm:w-80 md:w-auto">
              <header className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{dateText(b.date)}</p>
                  <p className="break-words text-base font-extrabold leading-tight">{b.name}</p>
                  <p className="text-xl font-extrabold tabular-nums">{cop(b.amount)}</p>
                </div>
                <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${
                  b.skipped ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                  : b.status === "recibido" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                  : b.status === "atrasado" ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                  : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"}`}>
                  {b.skipped ? "✖ No llegó" : b.status === "recibido" ? "✅ Recibido" : b.status === "atrasado" ? "⚠️ Atrasado" : "⏳ Por llegar"}
                </span>
              </header>

              {b.extra > 0 && (
                <p className="mt-2 inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  + {cop(b.extra)} extra
                </p>
              )}
              {b.shortfall > 0 && (
                <p className="mt-2 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                  {cop(b.shortfall)} menos de lo esperado
                </p>
              )}
              <div className="mt-3 h-3 overflow-hidden rounded-full bg-emerald-100 dark:bg-emerald-950" role="img"
                aria-label={`${Math.round(share * 100)}% del sueldo se va en pagos`}>
                <div className="h-full rounded-full bg-amber-400" style={{ width: `${share * 100}%` }} />
              </div>
              <div className="mt-1 flex justify-between text-xs font-semibold">
                <span className="text-amber-600">Pagos {cop(b.obligations)}</span>
                <span className={short ? "text-red-600" : "text-emerald-600"}>{short ? "Falta" : "Libre"} {cop(Math.abs(b.free))}</span>
              </div>

              {b.payments.length > 0 ? (
                <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                  {b.payments.map((p) => (
                    <li key={p.id} className="flex items-center gap-2 text-sm">
                      <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-xl text-base ${
                        p.status === "pagado" ? "bg-emerald-100 dark:bg-emerald-950" : p.status === "urgente" ? "bg-red-100 dark:bg-red-950" : "bg-amber-100 dark:bg-amber-950"}`}>
                        {iconFor(p.category, p.categoryIcon)}
                      </span>
                      <span className={`min-w-0 flex-1 ${p.status === "pagado" ? "text-slate-400 line-through" : ""}`}>
                        <span className="block truncate font-semibold">{p.name}</span>
                        <span className="block text-[11px] text-slate-500 no-underline">día {DAY(p.due)}</span>
                      </span>
                      <span className="tabular-nums font-semibold">{cop(p.effectiveAmount)}</span>
                      <PayButton id={p.id} month={month} paid={p.status === "pagado"} compact />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 border-t border-slate-100 pt-3 text-sm text-slate-500 dark:border-slate-800">Sin pagos con este sueldo 🎉</p>
              )}
            </article>
          );
        })}
      </div>
      <p className="text-center text-xs text-slate-500">
        Para cambiar el nombre o el monto de un ingreso: <Link href={`/ingresos?mes=${month}#programados`} className="font-bold text-sky-600">Ingresos → ✎</Link>
      </p>
      <p className="text-center text-sm font-bold">
        Total libre tras pagos: <span className={totalFree < 0 ? "text-red-600" : "text-emerald-600"}>{cop(totalFree)}</span>
      </p>
    </section>
  );
}
