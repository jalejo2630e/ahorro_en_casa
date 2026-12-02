import { markPaidAction, unmarkPaidAction, updatePaidAmountAction } from "@/app/actions";
import { daysInMonth, monthOf } from "@/lib/dates";
import { cop, iconFor } from "@/lib/format";
import type { getPayments } from "@/lib/finance";
import { EditAmount } from "./edit-amount";
import type { IncomeChoice } from "./forms";
import { PaymentName } from "./rename-payment";
import { StatusBadge } from "./status-badge";

type Payment = ReturnType<typeof getPayments>[number];

function when(p: Payment) {
  if (p.status === "pagado") return `Pagado el ${p.paidAt}`;
  if (p.daysLeft < 0) return `Vencido hace ${-p.daysLeft} d`;
  if (p.daysLeft === 0) return "Vence hoy";
  return `Vence en ${p.daysLeft} d`;
}

const field =
  "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900";

/**
 * Fila de pago pensada para celular: arriba el ícono, el nombre y el monto; abajo el estado y UN botón
 * grande ("✓ Pagar"). Si pagaste otro monto u otro día, está escondido en "Pagué otro monto o día".
 */
export function PaymentRow({ p, month, today, incomePlans }: { p: Payment; month: string; today: string; incomePlans: IncomeChoice[] }) {
  // Día en que se pagó: dentro del mes del pago y nunca en el futuro (un mes futuro no tiene días ya pasados)
  const cur = monthOf(today);
  const dateMax = month > cur ? null : month === cur ? today : `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
  const tone = p.status === "pagado" ? "bg-emerald-100 dark:bg-emerald-950" : p.status === "urgente" ? "bg-red-100 dark:bg-red-950" : "bg-amber-100 dark:bg-amber-950";
  return (
    <li className="py-3.5">
      <div className="flex items-start gap-3">
        <div className={`grid size-12 shrink-0 place-items-center rounded-2xl text-2xl ${tone}`} aria-hidden>
          {iconFor(p.category, p.categoryIcon)}
        </div>
        <div className="min-w-0 flex-1">
          <PaymentName id={p.id} name={p.name} amount={p.amount} day={p.dayOfMonth} month={month} slot={p.incomeSlot} incomePlans={incomePlans} />
          <p className="text-xs text-slate-500">
            Día {Number(p.due.slice(8))} · {p.category ?? "Sin categoría"}
            {p.priority === "critica" && <span className="font-bold text-red-600"> · crítica</span>}
          </p>
          <p className={`text-xs font-semibold ${p.status === "urgente" ? "text-red-600" : "text-slate-500"}`}>{when(p)}</p>
          {p.incomeSlot != null && p.incomeSlotName ? (
            <p className="text-xs font-semibold text-sky-600">💼 Se paga con {p.incomeSlotName}</p>
          ) : (
            p.fundingSource && <p className="text-xs text-slate-400">Se paga con: {p.fundingSource}</p>
          )}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-base font-extrabold tabular-nums">{cop(p.effectiveAmount)}</p>
          {p.status === "pagado" && p.effectiveAmount !== p.amount && (
            <p className="text-[11px] text-slate-500">programado {cop(p.amount)}</p>
          )}
        </div>
      </div>

      {p.status === "pagado" && (
        <div className="mt-2 flex flex-wrap items-center justify-end gap-1 text-xs text-slate-500">
          ¿Pagaste otro monto?
          <EditAmount action={updatePaidAmountAction} fields={{ scheduleId: p.id, month }} amount={p.effectiveAmount} label={p.name} className="font-bold text-slate-700 dark:text-slate-200" />
        </div>
      )}
      {p.status === "pagado" ? (
        <form action={unmarkPaidAction} className="mt-2 flex items-center justify-between gap-2">
          <StatusBadge status="pagado" />
          <input type="hidden" name="scheduleId" value={p.id} />
          <input type="hidden" name="month" value={month} />
          <button type="submit" className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600 hover:text-red-600 dark:bg-slate-800 dark:text-slate-300">
            ↩ Deshacer
          </button>
        </form>
      ) : (
        <form action={markPaidAction} className="mt-2">
          <input type="hidden" name="scheduleId" value={p.id} />
          <input type="hidden" name="month" value={month} />
          <div className="flex items-center gap-2">
            <StatusBadge status={p.status} />
            <span className="flex-1" />
            <button type="submit" className="rounded-full bg-emerald-500 px-4 py-2 text-sm font-extrabold text-white shadow-sm shadow-emerald-500/40 active:scale-95">
              ✓ Pagar
            </button>
          </div>
          <details className="mt-1.5">
            <summary className="cursor-pointer text-xs font-semibold text-slate-500">Pagué otro monto o día</summary>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input
                name="amount" inputMode="numeric" placeholder={p.amount.toLocaleString("es-CO")}
                aria-label={`Monto pagado de ${p.name} (vacío = ${cop(p.amount)})`} className={`${field} text-right tabular-nums`}
              />
              {dateMax ? (
                <input
                  name="paidDate" type="date" min={`${month}-01`} max={dateMax}
                  aria-label={`Día en que pagaste ${p.name} (vacío = ${month === cur ? "hoy" : "el día programado"})`}
                  className={field}
                />
              ) : <span />}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Vacío = el monto programado y hoy. Luego toca “✓ Pagar”.</p>
          </details>
        </form>
      )}
    </li>
  );
}
