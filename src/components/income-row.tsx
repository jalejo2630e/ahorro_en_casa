import { markIncomeReceivedAction, skipIncomeAction, unmarkIncomeReceivedAction, updateIncomeReceivedAction } from "@/app/actions";
import { cop } from "@/lib/format";
import type { getIncomePlan } from "@/lib/finance";
import { StatusBadge } from "./status-badge";

type Row = ReturnType<typeof getIncomePlan>[number];

const BADGE = {
  recibido: { status: "pagado", label: "Recibido" },
  pendiente: { status: "pendiente", label: "Pendiente" },
  atrasado: { status: "urgente", label: "Atrasado" },
} as const;

const field =
  "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-right text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900";

/**
 * Un ingreso esperado, pensado para el celular: arriba qué es y cuánto; abajo UN botón grande
 * ("✓ Ya llegó") y, escondido, "llegó otro monto" para cuando no fue lo programado.
 */
export function IncomeRow({ r }: { r: Row }) {
  const b = r.skipped ? { status: "urgente" as const, label: "No llegó" } : BADGE[r.status];
  const real = r.receivedAmount;
  return (
    <li className="py-3.5">
      <div className="flex items-center gap-3">
        <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-sky-100 text-center dark:bg-sky-950">
          {r.date ? (
            <span className="leading-none">
              <span className="block text-lg font-extrabold">{Number(r.date.slice(8))}</span>
              <span className="block text-[9px] font-bold uppercase text-slate-500">día</span>
            </span>
          ) : (
            <span className="text-[9px] font-bold uppercase leading-tight text-slate-500">sin día</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="break-words font-bold leading-tight">{r.name}</p>
          <p className="text-xs text-slate-500">
            {r.purpose === "gastos" ? "🛒 Ingreso extra" : "💼 Sueldo"}
            {r.savePercent > 0 && ` · aparta ${r.savePercent}% al ahorro`}
          </p>
        </div>
        <p className="shrink-0 text-right text-base font-extrabold tabular-nums">{cop(real ?? r.amount)}</p>
      </div>

      {real != null && real !== r.amount && !r.skipped && (
        <p className={`mt-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${r.extra > 0 ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" : "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300"}`}>
          {r.extra > 0 ? `${cop(r.extra)} de más: cuenta como extra` : `${cop(r.amount - real)} menos de lo esperado`}
        </p>
      )}
      {r.skipped && (
        <p className="mt-1.5 rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700 dark:bg-amber-950 dark:text-amber-300">
          Esta vez no llegó: el mes cuenta con {cop(r.amount)} menos.
        </p>
      )}

      {r.status === "recibido" ? (
        <div className="mt-2 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <StatusBadge status={b.status} label={b.label} />
            <form action={unmarkIncomeReceivedAction}>
              <input type="hidden" name="scheduleId" value={r.scheduleId} />
              <input type="hidden" name="key" value={r.key} />
              <button type="submit" className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600 hover:text-red-600 dark:bg-slate-800 dark:text-slate-300">
                ↩ Deshacer
              </button>
            </form>
          </div>
          <details className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
            <summary className="cursor-pointer text-xs font-bold text-sky-600">{r.skipped ? "Sí llegó: anotar cuánto" : "Corregir cuánto llegó"}</summary>
            <form action={updateIncomeReceivedAction} className="mt-2 flex items-center gap-2">
              <input type="hidden" name="scheduleId" value={r.scheduleId} />
              <input type="hidden" name="key" value={r.key} />
              <input name="amount" inputMode="numeric" required placeholder={(real ?? r.amount).toLocaleString("es-CO")} aria-label={`Monto real que llegó de ${r.name}`} className={field} />
              <button type="submit" className="shrink-0 rounded-xl bg-sky-600 px-4 py-2 text-sm font-extrabold text-white">Guardar</button>
            </form>
          </details>
        </div>
      ) : (
        <form action={markIncomeReceivedAction} className="mt-2">
          <input type="hidden" name="scheduleId" value={r.scheduleId} />
          <input type="hidden" name="key" value={r.key} />
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={b.status} label={b.label} />
            <span className="flex-1" />
            <button
              type="submit" formAction={skipIncomeAction} formNoValidate
              className="rounded-full bg-slate-100 px-3 py-2 text-xs font-bold text-slate-600 active:scale-95 dark:bg-slate-800 dark:text-slate-300"
            >
              No llegó
            </button>
            <button type="submit" className="rounded-full bg-emerald-500 px-4 py-2 text-sm font-extrabold text-white shadow-sm shadow-emerald-500/40 active:scale-95">
              ✓ Ya llegó
            </button>
          </div>
          <details className="mt-1.5">
            <summary className="cursor-pointer text-xs font-semibold text-slate-500">Llegó otro monto</summary>
            <div className="mt-2 flex items-center gap-2">
              <input
                name="amount" inputMode="numeric" placeholder={r.amount.toLocaleString("es-CO")}
                aria-label={`Monto recibido de ${r.name} (vacío = ${cop(r.amount)})`} className={field}
              />
              <p className="w-44 shrink-0 text-[11px] leading-tight text-slate-500">Escribe cuánto llegó y toca “Ya llegó”. Lo de más cuenta como extra.</p>
            </div>
          </details>
        </form>
      )}
    </li>
  );
}
