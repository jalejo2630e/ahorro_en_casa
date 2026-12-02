"use client";

import { useActionState, useEffect, useState } from "react";
import { addExpenseAction, addSavingsAction, deleteExpenseAction, type FormState } from "@/app/actions";

export type QuickCategory = { name: string; color: string; icon: string };
export type QuickKind = "gasto" | "ahorro";

const EVENT = "quick-add";

/** Abre la hoja de agregar desde cualquier botón de la app. */
export function openQuick(kind: QuickKind) {
  window.dispatchEvent(new CustomEvent<QuickKind>(EVENT, { detail: kind }));
}

/** Botón que abre la hoja de agregar gasto/ahorro sin cambiar de pantalla. */
export function OpenQuick({ kind, className, style, children }: {
  kind: QuickKind; className?: string; style?: React.CSSProperties; children: React.ReactNode;
}) {
  return (
    <button type="button" onClick={() => openQuick(kind)} className={className} style={style}>
      {children}
    </button>
  );
}

const money = (s: string) => {
  const d = s.replace(/\D/g, "");
  return d ? Number(d).toLocaleString("es-CO") : "";
};
const todayLocal = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD en la hora del celular

type Toast = { text: string; undoId?: number; ok: boolean };

/** Hoja para agregar un gasto (monto + categoría) o un ahorro, y el aviso con "Deshacer". */
export function QuickAdd({ categories }: { categories: QuickCategory[] }) {
  const [kind, setKind] = useState<QuickKind | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    const open = (e: Event) => setKind((e as CustomEvent<QuickKind>).detail);
    window.addEventListener(EVENT, open);
    return () => window.removeEventListener(EVENT, open);
  }, []);
  useEffect(() => {
    if (!kind) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setKind(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [kind]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  const done = (r: FormState) => {
    if (!r) return;
    setKind(null);
    setToast({ text: r.message, undoId: r.undoId, ok: r.ok });
  };

  async function undo(id: number) {
    const fd = new FormData();
    fd.set("id", String(id));
    await deleteExpenseAction(fd);
    setToast({ text: "Gasto deshecho", ok: true });
  }

  return (
    <>
      {kind && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center" role="dialog" aria-modal="true" aria-label={kind === "gasto" ? "Agregar gasto" : "Agregar ahorro"}>
          <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" onClick={() => setKind(null)} />
          <div className="pop relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:bg-[#151c33] md:w-[28rem] md:rounded-3xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-extrabold">{kind === "gasto" ? "🛍️ Agregar gasto" : "🐷 Agregar ahorro"}</h2>
              <button type="button" onClick={() => setKind(null)} aria-label="Cerrar" className="grid size-9 place-items-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800">✕</button>
            </div>
            {kind === "gasto" ? <ExpenseSheet categories={categories} onDone={done} /> : <SavingsSheet onDone={done} />}
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className={`pop fixed inset-x-3 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-[60] mx-auto flex max-w-md items-center gap-3 rounded-2xl px-4 py-3 text-sm font-bold text-white shadow-xl md:bottom-6 ${toast.ok ? "bg-slate-900 dark:bg-emerald-600" : "bg-red-600"}`}
        >
          <span className="min-w-0 flex-1">{toast.text}</span>
          {toast.undoId !== undefined && (
            <button type="button" onClick={() => undo(toast.undoId as number)} className="shrink-0 rounded-full bg-white/20 px-3 py-1 text-xs font-extrabold">
              Deshacer
            </button>
          )}
        </div>
      )}
    </>
  );
}

const sheetInput = "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-900";
const bigButton =
  "w-full rounded-2xl bg-gradient-to-br from-emerald-400 to-sky-500 px-4 py-3.5 text-base font-extrabold text-white shadow-lg shadow-sky-500/30 disabled:opacity-60";

function ExpenseSheet({ categories, onDone }: { categories: QuickCategory[]; onDone: (r: FormState) => void }) {
  const [amount, setAmount] = useState("");
  const [cat, setCat] = useState("");
  const [state, action, pending] = useActionState(async (prev: FormState, fd: FormData) => {
    const r = await addExpenseAction(prev, fd);
    if (r?.ok) onDone(r);
    return r;
  }, null);

  return (
    <form action={action} className="space-y-4">
      <div className="rounded-2xl bg-rose-50 p-4 text-center dark:bg-rose-950/40">
        <label htmlFor="q-amount" className="text-xs font-bold text-rose-500">¿Cuánto gastaste?</label>
        <div className="flex items-center justify-center gap-1">
          <span className="text-3xl font-extrabold text-rose-400">$</span>
          <input
            id="q-amount" name="amount" required autoFocus inputMode="numeric" autoComplete="off" placeholder="0"
            value={amount} onChange={(e) => setAmount(money(e.target.value))}
            className="w-full min-w-0 bg-transparent text-center text-4xl font-extrabold tabular-nums text-rose-600 outline-none placeholder:text-rose-200"
          />
        </div>
      </div>

      <fieldset>
        <legend className="mb-2 text-xs font-bold text-slate-500">Categoría</legend>
        <div className="grid max-h-44 grid-cols-4 gap-2 overflow-y-auto">
          {categories.map((c) => (
            <label key={c.name} className="cursor-pointer">
              <input type="radio" name="category" value={c.name} checked={cat === c.name} onChange={() => setCat(c.name)} className="peer sr-only" />
              <span
                className="flex flex-col items-center gap-1 rounded-2xl border-2 border-transparent bg-slate-50 p-2 text-center text-[11px] font-bold leading-tight peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500 dark:bg-slate-800"
                style={cat === c.name ? { background: c.color, borderColor: c.color } : undefined}
              >
                <span aria-hidden className="text-2xl">{c.icon}</span>
                <span className="line-clamp-2 break-words">{c.name}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-5 gap-2">
        <input name="concept" maxLength={120} placeholder="¿En qué? (opcional)" aria-label="¿En qué? (opcional)" className={`${sheetInput} col-span-3`} />
        <input name="date" type="date" aria-label="Fecha (vacío = hoy)" max={todayLocal()} className={`${sheetInput} col-span-2`} />
      </div>

      {state && !state.ok && <p role="alert" className="text-sm font-semibold text-red-600">{state.message}</p>}
      <button type="submit" disabled={pending} className={bigButton}>{pending ? "Guardando…" : "Guardar gasto"}</button>
    </form>
  );
}

function SavingsSheet({ onDone }: { onDone: (r: FormState) => void }) {
  const [amount, setAmount] = useState("");
  const [state, action, pending] = useActionState(async (prev: FormState, fd: FormData) => {
    const r = await addSavingsAction(prev, fd);
    if (r?.ok) onDone(r);
    return r;
  }, null);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="date" value={todayLocal()} />
      <div className="rounded-2xl bg-violet-50 p-4 text-center dark:bg-violet-950/40">
        <label htmlFor="s-amount" className="text-xs font-bold text-violet-500">¿Cuánto ahorraste?</label>
        <div className="flex items-center justify-center gap-1">
          <span className="text-3xl font-extrabold text-violet-400">$</span>
          <input
            id="s-amount" name="amount" required autoFocus inputMode="numeric" autoComplete="off" placeholder="0"
            value={amount} onChange={(e) => setAmount(money(e.target.value))}
            className="w-full min-w-0 bg-transparent text-center text-4xl font-extrabold tabular-nums text-violet-600 outline-none placeholder:text-violet-200"
          />
        </div>
      </div>
      <input name="note" maxLength={120} placeholder="Nota (cuenta de ahorros, alcancía…)" aria-label="Nota" className={sheetInput} />
      {state && !state.ok && <p role="alert" className="text-sm font-semibold text-red-600">{state.message}</p>}
      <button type="submit" disabled={pending} className={bigButton.replace("from-emerald-400 to-sky-500", "from-violet-400 to-fuchsia-500")}>
        {pending ? "Guardando…" : "Guardar ahorro"}
      </button>
    </form>
  );
}
