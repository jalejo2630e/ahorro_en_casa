import Link from "next/link";
import { markPaidAction, unmarkPaidAction } from "@/app/actions";
import { cop, iconFor } from "@/lib/format";
import type { getPayments } from "@/lib/finance";

type Payment = ReturnType<typeof getPayments>[number];

/** Un toque: marca el pago como pagado con su monto programado (o lo deshace si ya está pagado). */
export function PayButton({ id, month, paid, compact }: { id: number; month: string; paid: boolean; compact?: boolean }) {
  return (
    <form action={paid ? unmarkPaidAction : markPaidAction} className="shrink-0">
      <input type="hidden" name="scheduleId" value={id} />
      <input type="hidden" name="month" value={month} />
      {paid ? (
        <button type="submit" aria-label="Deshacer pago" title="Deshacer" className="grid size-8 place-items-center rounded-full bg-slate-100 text-sm text-slate-500 hover:text-red-600 dark:bg-slate-800">↩</button>
      ) : (
        <button
          type="submit"
          className={`rounded-full bg-emerald-500 font-extrabold text-white shadow-sm shadow-emerald-500/40 active:scale-95 ${compact ? "px-2.5 py-1 text-xs" : "px-3.5 py-1.5 text-sm"}`}
        >
          ✓ Pagar
        </button>
      )}
    </form>
  );
}

const when = (p: Payment) =>
  p.status === "pagado" ? "Pagado" : p.daysLeft < 0 ? `Vencido hace ${-p.daysLeft} d` : p.daysLeft === 0 ? "Vence hoy" : `Vence en ${p.daysLeft} d`;

/** Fila compacta de un pago pendiente: ícono, nombre, cuándo vence y botón de pagar con un toque. */
export function QuickPayRow({ p, month }: { p: Payment; month: string }) {
  const tone = p.status === "pagado" ? "bg-emerald-100 dark:bg-emerald-950" : p.status === "urgente" ? "bg-red-100 dark:bg-red-950" : "bg-amber-100 dark:bg-amber-950";
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span aria-hidden className={`grid size-10 shrink-0 place-items-center rounded-2xl text-xl ${tone}`}>{iconFor(p.category, p.categoryIcon)}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold">{p.name}</p>
        <p className={`text-xs font-semibold ${p.status === "urgente" ? "text-red-600" : "text-slate-500"}`}>
          día {Number(p.due.slice(8))} · {when(p)}
          {p.incomeSlot != null && <> · con sueldo {p.incomeSlot}</>}
        </p>
      </div>
      <p className="shrink-0 font-extrabold tabular-nums">{cop(p.effectiveAmount)}</p>
      <PayButton id={p.id} month={month} paid={p.status === "pagado"} />
    </li>
  );
}

export function EditPaymentsLink({ month }: { month: string }) {
  return (
    <p className="pt-2 text-center text-xs text-slate-500">
      ¿Pagaste otro monto? <Link href={`/pagos?mes=${month}`} className="font-bold text-sky-600">Edítalo en Pagos</Link>
    </p>
  );
}
