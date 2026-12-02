"use client";

import { useActionState, useState } from "react";
import type { FormState } from "@/app/actions";
import { cop } from "@/lib/format";

/**
 * Un monto que se puede corregir en el mismo sitio: muestra la cifra y un ✎; al tocarlo aparece un campo
 * para escribir el valor real. `action` es la acción del servidor que guarda; `fields` son los datos que
 * identifican el registro (id, mes…).
 */
export function EditAmount({
  action, fields, amount, label, className = "",
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  fields: Record<string, string | number>;
  amount: number;
  label: string;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [state, formAction, pending] = useActionState(async (prev: FormState, fd: FormData) => {
    const r = await action(prev, fd);
    if (r?.ok) setEditing(false);
    return r;
  }, null);

  if (!editing) {
    return (
      <span className={`inline-flex items-center gap-1 ${className}`}>
        <span className="tabular-nums">{cop(amount)}</span>
        <button
          type="button" onClick={() => setEditing(true)} aria-label={`Corregir monto: ${label}`} title="Corregir el monto"
          className="rounded px-1 text-slate-400 hover:text-emerald-600 focus-visible:outline-2 focus-visible:outline-emerald-600"
        >
          ✎
        </button>
      </span>
    );
  }
  return (
    <form action={formAction} className="flex w-full flex-wrap items-center justify-end gap-1.5">
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <input
        name="amount" required autoFocus inputMode="numeric" defaultValue={amount.toLocaleString("es-CO")} aria-label={`Monto real: ${label}`}
        className="w-28 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-right text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
      />
      <button type="submit" disabled={pending} className="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-extrabold text-white disabled:opacity-60">
        Guardar
      </button>
      <button type="button" onClick={() => setEditing(false)} className="px-1.5 py-1.5 text-xs text-slate-500 underline">
        Cancelar
      </button>
      {state && !state.ok && <p role="alert" className="w-full text-right text-xs text-red-600">{state.message}</p>}
    </form>
  );
}
