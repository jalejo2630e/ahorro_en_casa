import Link from "next/link";
import { cop, iconFor, pct } from "@/lib/format";
import type { getCategoryBudgets } from "@/lib/finance";

type Budget = ReturnType<typeof getCategoryBudgets>[number];

/** Topes mensuales por categoría: una barra que se llena y cambia de color al acercarse (80%) o pasarse (100%). */
export function CategoryBudgets({ budgets, hint }: { budgets: Budget[]; hint?: boolean }) {
  if (budgets.length === 0) {
    return hint ? (
      <section className="card" aria-label="Topes por categoría">
        <h2 className="text-lg font-extrabold">🎯 Topes por categoría</h2>
        <p className="mt-1 text-sm text-slate-500">
          Ponle un tope mensual a una categoría (por ejemplo Comida) y verás cuánto llevas.{" "}
          <Link href="/categorias" className="font-bold text-sky-600">Poner topes →</Link>
        </p>
      </section>
    ) : null;
  }
  return (
    <section className="card" aria-label="Topes por categoría">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-extrabold">🎯 Topes por categoría</h2>
        <Link href="/categorias" className="text-sm font-bold text-sky-600">Editar →</Link>
      </div>
      <ul className="space-y-3">
        {budgets.map((b) => {
          const over = b.pct > 1;
          const warn = b.pct >= 0.8;
          const bar = over ? "#ef4444" : warn ? "#f59e0b" : b.color;
          return (
            <li key={b.id}>
              <div className="flex items-center gap-2 text-sm">
                <span aria-hidden className="text-lg">{iconFor(b.name, b.icon)}</span>
                <span className="flex-1 truncate font-bold">{b.name}</span>
                <span className={`tabular-nums text-xs font-bold ${over ? "text-red-600" : warn ? "text-amber-600" : "text-slate-500"}`}>
                  {cop(b.spent)} / {cop(b.budget)}
                </span>
              </div>
              <div
                role="progressbar" aria-label={`${b.name}: ${pct(b.pct)} del tope`} aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={Math.min(Math.round(b.pct * 100), 100)}
                className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
              >
                <div className="h-full rounded-full" style={{ width: `${Math.min(b.pct, 1) * 100}%`, background: bar }} />
              </div>
              {over && <p className="mt-0.5 text-xs font-bold text-red-600">Te pasaste por {cop(b.spent - b.budget)}</p>}
              {!over && warn && <p className="mt-0.5 text-xs font-bold text-amber-600">Ojo: llevas {pct(b.pct)} del tope</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
