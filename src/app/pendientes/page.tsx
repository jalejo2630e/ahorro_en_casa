import { connection } from "next/server";
import { Suspense } from "react";
import { confirmPendingAction, dismissPendingAction, pasteMessageAction } from "@/app/pending-actions";
import { PageHero } from "@/components/page-hero";
import { requireUser } from "@/lib/auth";
import { listCategories } from "@/lib/finance";
import { cop, iconFor } from "@/lib/format";
import { listPending } from "@/lib/inbox";

export const metadata = { title: "Por confirmar · Ahorro en casa" };

const field =
  "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900";

export default function PendingPage({ searchParams }: PageProps<"/pendientes">) {
  return (
    <Suspense fallback={<p className="text-slate-500">Cargando…</p>}>
      <Pending searchParams={searchParams} />
    </Suspense>
  );
}

async function Pending({ searchParams }: { searchParams: PageProps<"/pendientes">["searchParams"] }) {
  const sp = await searchParams;
  await connection();
  await requireUser();
  const items = listPending();
  const categories = listCategories().sort((a, b) => a.name.localeCompare(b.name, "es"));
  const ok = typeof sp.ok === "string" ? sp.ok : null;
  const error = typeof sp.error === "string" ? sp.error : null;

  return (
    <div className="space-y-5">
      <PageHero
        tone="blue" icon="🔔" title="Por confirmar" big={String(items.length)}
        sub={items.length === 0 ? "Nada esperando. Lo que detecte tu celular o tu IA aparecerá aquí." : "Revisa cada uno: si es correcto toca Confirmar; si no, corrígelo o descártalo."}
      />

      {ok && <p role="status" className="rounded-2xl bg-emerald-100 px-4 py-3 text-sm font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">✓ {ok}</p>}
      {error && <p role="alert" className="rounded-2xl bg-red-100 px-4 py-3 text-sm font-bold text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>}

      <section className="card" aria-label="Pegar mensaje del banco">
        <h2 className="text-lg font-extrabold">📋 Pegar mensaje del banco</h2>
        <p className="mb-2 text-xs text-slate-500">Copia el SMS o la notificación y pégalo: la app saca el monto, si fue gasto o ingreso y el comercio.</p>
        <form action={pasteMessageAction} className="space-y-2">
          <textarea
            name="text" required rows={3} maxLength={500} placeholder="Ej: Compra por $45.000 en EXITO CHAPINERO"
            className={`${field} resize-none`}
          />
          <button type="submit" className="w-full rounded-full bg-sky-500 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm shadow-sky-500/40 active:scale-95">
            Leer mensaje
          </button>
        </form>
      </section>

      {items.length === 0 ? (
        <section className="card space-y-2 text-sm text-slate-600 dark:text-slate-300">
          <h2 className="text-lg font-extrabold">¿Cómo llegan aquí?</h2>
          <p>• Le dices a tu IA del celular «gasté 45.000 en el mercado» y ella lo deja aquí para que lo confirmes.</p>
          <p>• Una automatización del celular (Tasker, MacroDroid, Atajos de iOS…) puede mandar el texto del SMS o de la notificación del banco.</p>
          <p>• En los dos casos te llega un aviso y <strong>nada se anota hasta que confirmes</strong>.</p>
        </section>
      ) : (
        <ul className="space-y-4">
          {items.map((p) => (
            <li key={p.id} className="card">
              <form className="space-y-3">
                <input type="hidden" name="id" value={p.id} />
                <div className="flex items-start gap-3">
                  <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-2xl bg-sky-100 text-2xl dark:bg-sky-950">
                    {p.kind === "ingreso" ? "💵" : p.kind === "pago" ? "🧾" : iconFor(p.category, null)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                      {p.kind === "ingreso" ? "Te llegó" : p.kind === "pago" ? "Pagaste" : "Gastaste"} · {p.date} · {p.source === "mcp" ? "tu IA" : p.source === "pegado" ? "pegado" : "tu celular"}
                    </p>
                    <p className="break-words text-xl font-extrabold tabular-nums">{cop(p.amount)}</p>
                  </div>
                </div>
                {p.raw && <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-800/50">“{p.raw}”</p>}

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs font-bold text-slate-500">
                    Tipo
                    <select name="kind" defaultValue={p.kind} className={`${field} mt-0.5`}>
                      <option value="gasto">🛍️ Gasto</option>
                      <option value="pago">🧾 Pago de una cuenta</option>
                      <option value="ingreso">💵 Ingreso</option>
                    </select>
                  </label>
                  <label className="text-xs font-bold text-slate-500">
                    Monto
                    <input name="amount" inputMode="numeric" defaultValue={p.amount.toLocaleString("es-CO")} className={`${field} mt-0.5 text-right tabular-nums`} />
                  </label>
                  <label className="col-span-2 text-xs font-bold text-slate-500">
                    Concepto
                    <input name="concept" maxLength={120} defaultValue={p.concept} className={`${field} mt-0.5`} />
                  </label>
                  <label className="col-span-2 text-xs font-bold text-slate-500">
                    Categoría <span className="font-normal">(si es gasto)</span>
                    <select name="category" defaultValue={p.category ?? ""} className={`${field} mt-0.5`}>
                      <option value="">Sin categoría</option>
                      {categories.map((c) => <option key={c.id} value={c.name}>{iconFor(c.name, c.icon)} {c.name}</option>)}
                    </select>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="submit" formAction={dismissPendingAction} formNoValidate
                    className="rounded-full bg-slate-100 px-4 py-2.5 text-sm font-bold text-slate-600 active:scale-95 dark:bg-slate-800 dark:text-slate-300"
                  >
                    ✕ Descartar
                  </button>
                  <button
                    type="submit" formAction={confirmPendingAction}
                    className="flex-1 rounded-full bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm shadow-emerald-500/40 active:scale-95"
                  >
                    ✓ Confirmar y anotar
                  </button>
                </div>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
