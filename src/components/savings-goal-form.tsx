"use client";

import { useActionState } from "react";
import { setSavingsGoalAction } from "@/app/actions";
import { input, label, Message, Submit } from "./forms";

/** Cambiar la meta de ahorro del año (mensual y anual): puedes ajustarla cuando quieras. */
export function SavingsGoalForm({ year, monthly, yearly }: { year: number; monthly: number; yearly: number }) {
  const [state, action, pending] = useActionState(setSavingsGoalAction, null);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="year" value={year} />
      <div>
        <label className={label} htmlFor="g-monthly">Meta de cada mes (COP)</label>
        <input id="g-monthly" name="monthly" inputMode="numeric" defaultValue={monthly ? monthly.toLocaleString("es-CO") : ""} className={input} placeholder="1.000.000" />
      </div>
      <div>
        <label className={label} htmlFor="g-yearly">Meta de {year} (COP)</label>
        <input id="g-yearly" name="yearly" inputMode="numeric" defaultValue={yearly ? yearly.toLocaleString("es-CO") : ""} className={input} placeholder="12.000.000" />
      </div>
      <Message state={state} />
      <Submit pending={pending}>Guardar meta</Submit>
    </form>
  );
}
