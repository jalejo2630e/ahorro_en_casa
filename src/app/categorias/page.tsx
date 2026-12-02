import { connection } from "next/server";
import { Suspense } from "react";
import { PageHero } from "@/components/page-hero";
import { CategoryRow, NewCategoryForm } from "@/components/category-forms";
import { requireUser } from "@/lib/auth";
import { listCategoriesWithUsage } from "@/lib/finance";

export const metadata = { title: "Categorías · Ahorro en casa" };

const card = "card";

export default function CategoriesPage() {
  return (
    <Suspense fallback={<p className="text-slate-500">Cargando categorías…</p>}>
      <Categories />
    </Suspense>
  );
}

async function Categories() {
  await connection();
  await requireUser();
  const list = listCategoriesWithUsage();

  return (
    <div className="space-y-6">
      <PageHero
        tone="pink" icon="🏷️" title="Tus categorías" big={`${list.length}`}
        sub="Elige ícono y color, y ponle un tope mensual para que la app te avise antes de pasarte."
      />

      <div className="grid gap-6 md:grid-cols-5">
        <section className={`${card} md:col-span-3`} aria-label="Tus categorías">
          <h2 className="mb-1 text-lg font-extrabold">Tus categorías</h2>
          {list.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Aún no tienes categorías. Crea la primera.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {list.map((c) => (
                <CategoryRow key={c.id} id={c.id} name={c.name} color={c.color} icon={c.icon} budget={c.budget} expenses={c.expenses} payments={c.payments} />
              ))}
            </ul>
          )}
        </section>

        <section className={`${card} md:col-span-2`} aria-label="Nueva categoría">
          <h2 className="mb-3 text-lg font-extrabold">Nueva categoría</h2>
          <NewCategoryForm />
        </section>
      </div>
    </div>
  );
}
