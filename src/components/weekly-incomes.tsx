import Link from "next/link";
import { cop } from "@/lib/format";
import type { getWeeklyIncomes } from "@/lib/finance";

type Week = ReturnType<typeof getWeeklyIncomes>[number];

const DAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const rangeText = (a: string, b: string) => {
  const d1 = new Date(a + "T00:00:00Z"), d2 = new Date(b + "T00:00:00Z");
  const m = d1.getUTCMonth() === d2.getUTCMonth() ? "" : ` ${MONTHS[d1.getUTCMonth()]}`;
  return `${DAYS[d1.getUTCDay()]} ${d1.getUTCDate()}${m} → ${DAYS[d2.getUTCDay()]} ${d2.getUTCDate()} ${MONTHS[d2.getUTCMonth()]}`;
};

/**
 * Ingreso extra para los gastos de la semana (no es sueldo): por cada semana, lo que llegó,
 * lo que ya se usó y lo que queda.
 */
export function WeeklyIncomes({ weeks, month }: { weeks: Week[]; month: string }) {
  if (weeks.length === 0) return null;
  const left = weeks.reduce((a, w) => a + (w.status === "recibido" ? w.left : 0), 0);
  return (
    <section aria-label="Ingreso semanal para gastos" className="space-y-3">
      <div className="flex items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold">🛒 Ingreso extra semanal</h2>
          <p className="text-xs text-slate-500">No es sueldo: llega cada semana para el mercado y lo que sobre queda libre.</p>
        </div>
        <Link href={`/ingresos?mes=${month}`} className="shrink-0 text-sm font-bold text-sky-600">Anotar →</Link>
      </div>
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0">
        {weeks.map((w) => {
          const share = w.got > 0 ? Math.min(w.spent / w.got, 1) : 0;
          const over = w.left < 0;
          return (
            <article
              key={`${w.scheduleId}-${w.key}`}
              className={`card w-[84%] shrink-0 snap-center sm:w-80 md:w-auto ${w.active ? "ring-2 ring-sky-400" : ""}`}
            >
              <header className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{rangeText(w.start, w.end)}</p>
                  <p className="text-xl font-extrabold tabular-nums">
                    {cop(w.got)}
                    {w.status !== "recibido" && <span className="ml-1 text-xs font-bold text-slate-400">esperado</span>}
                  </p>
                </div>
                <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${
                  w.skipped ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                  : w.status === "recibido" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                  : w.status === "atrasado" ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                  : "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"}`}>
                  {w.skipped ? "✖ No llegó" : w.status === "recibido" ? "✅ Llegó" : w.status === "atrasado" ? "⚠️ Sin anotar" : "⏳ Por llegar"}
                </span>
              </header>

              {w.reserve != null && w.free != null && (
                <>
                  <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-emerald-100 dark:bg-emerald-950" role="img" aria-label="Mercado y libre">
                    <div className="h-full bg-rose-400" style={{ width: `${w.got > 0 ? (w.reserve / w.got) * 100 : 0}%` }} />
                  </div>
                  <div className="mt-1 flex justify-between text-xs font-bold">
                    <span className="text-rose-500">🛒 Mercado {cop(w.reserve)}</span>
                    <span className={w.free < 0 ? "text-red-600" : "text-emerald-600"}>Libre {cop(w.free)}</span>
                  </div>
                </>
              )}
              {w.future ? (
                <p className="mt-3 text-sm text-slate-500">Todavía no empieza esta semana.</p>
              ) : w.reserve != null ? (
                <p className="mt-2 text-xs text-slate-500">Gastado en la semana (todo lo que anotaste): <span className="font-bold">{cop(w.spent)}</span></p>
              ) : (
                <>
                  <div
                    className="mt-3 h-3 overflow-hidden rounded-full bg-sky-100 dark:bg-sky-950" role="img"
                    aria-label={`Usaste ${Math.round(share * 100)}% de lo que llegó`}
                  >
                    <div className={`h-full rounded-full ${over ? "bg-red-500" : "bg-rose-400"}`} style={{ width: `${share * 100}%` }} />
                  </div>
                  <div className="mt-1 flex justify-between text-xs font-semibold">
                    <span className="text-rose-500">Usaste {cop(w.spent)}</span>
                    <span className={over ? "text-red-600" : "text-emerald-600"}>{over ? "Te pasaste" : "Quedan"} {cop(Math.abs(w.left))}</span>
                  </div>
                </>
              )}
              {w.extra > 0 && (
                <p className="mt-2 inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  + {cop(w.extra)} de más esta semana
                </p>
              )}
              {w.shortfall > 0 && (
                <p className="mt-2 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                  {cop(w.shortfall)} menos de lo esperado
                </p>
              )}
            </article>
          );
        })}
      </div>
      {left !== 0 && (
        <p className="text-center text-sm font-bold">
          Sobrante de las semanas que ya llegaron: <span className={left < 0 ? "text-red-600" : "text-emerald-600"}>{cop(left)}</span>
        </p>
      )}
    </section>
  );
}
