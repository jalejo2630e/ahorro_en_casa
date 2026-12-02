import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { BeforeStartNotice } from "@/components/before-start";
import { IncomeBuckets } from "@/components/income-buckets";
import { MonthTabs } from "@/components/month-tabs";
import { QuickPayRow } from "@/components/quick-pay";
import { WeeklyIncomes } from "@/components/weekly-incomes";
import { cop, iconFor, MEDAL_LABEL, monthLabel, pct } from "@/lib/format";
import { CategoryBudgets } from "@/components/category-budgets";
import { countPending } from "@/lib/inbox";
import { OpenQuick } from "@/components/quick-add";
import {
  getBudget, getCategoryBudgets, getExpensesByCategory, getIncomeBuckets, getWeeklyIncomes, getPayments, getSavingsGoal, getStartMonth, getSummary,
  monthOf, parseMonth, toISO, upcomingPayments,
} from "@/lib/finance";
import { requireUser } from "@/lib/auth";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <div className="space-y-6">
      <Suspense fallback={<p className="text-slate-500">Cargando tu resumen…</p>}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Dashboard({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const sp = await searchParams;
  await connection(); // datos del día: se calculan en cada visita
  await requireUser();
  const today = toISO(new Date());
  const month = parseMonth(sp.mes, today);
  const start = getStartMonth(today);
  if (month < start) {
    return (
      <>
        <header><h1 className="text-2xl font-extrabold">Resumen de {monthLabel(month)}</h1></header>
        <MonthTabs path="/" month={month} todayMonth={monthOf(today)} />
        <BeforeStartNotice month={month} start={start} />
      </>
    );
  }
  const isCurrent = month === monthOf(today);
  const s = getSummary(month, today);
  const goal = getSavingsGoal(month);
  const cats = getExpensesByCategory(month);
  const next = isCurrent
    ? upcomingPayments(7, today)
    : getPayments(month, today).filter((p) => p.status !== "pagado").slice(0, 8);
  const b = getBudget(month, today);
  const buckets = getIncomeBuckets(month, today);
  const neg = s.margin < 0;

  const chips = [
    { label: "Ingresos", value: cop(s.incomeBase), hint: s.income > 0 ? `ya llegó ${cop(s.income)}` : "aún no llega", icon: "💵", href: `/ingresos?mes=${month}` },
    { label: "Pagos", value: cop(s.obligationsTotal), hint: s.paidObligations > 0 ? `pagaste ${cop(s.paidObligations)}` : "nada pagado aún", icon: "🧾", href: `/pagos?mes=${month}` },
    { label: "Gastos", value: cop(s.dailyExpenses), hint: "del día a día", icon: "🛍️", href: `/gastos?mes=${month}` },
  ];
  const quick: { label: string; icon: string; color: string; href: string; sheet?: "gasto" | "ahorro" }[] = [
    { label: "Gasto", icon: "🛍️", color: "#f43f5e", href: `/gastos?mes=${month}#registrar`, sheet: "gasto" },
    { label: "Ingreso", icon: "💵", color: "#0ea5e9", href: `/ingresos?mes=${month}#registrar` },
    { label: "Pago fijo", icon: "🧾", color: "#f59e0b", href: `/pagos?mes=${month}&nuevo=1#nuevo` },
    { label: "Ahorro", icon: "🐷", color: "#8b5cf6", href: `/ahorro?mes=${month}#registrar`, sheet: "ahorro" },
  ];
  // En qué se va el ingreso del mes
  const flow = [
    { label: "Pagos fijos", value: s.obligationsTotal, color: "#f59e0b" },
    { label: "Gastos", value: s.dailyExpenses, color: "#f43f5e" },
    { label: "Ahorro", value: s.deposited, color: "#8b5cf6" },
    { label: "Libre", value: Math.max(s.margin, 0), color: "#10b981" },
  ];
  const flowTotal = flow.reduce((a, x) => a + x.value, 0);

  return (
    <>
      <header className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold">Hola 👋</h1>
          <p className="text-sm text-slate-500">{monthLabel(month)} · hoy es {today}</p>
        </div>
        <Link href="/cuenta" aria-label="Cuenta" className="grid size-11 place-items-center rounded-full bg-white text-xl shadow-sm dark:bg-[#151c33]">👤</Link>
      </header>

      <MonthTabs path="/" month={month} todayMonth={monthOf(today)} />

      {countPending() > 0 && (
        <Link href="/pendientes" className="flex items-center gap-3 rounded-2xl bg-orange-100 px-4 py-3 text-sm font-bold text-orange-800 shadow-sm dark:bg-orange-950 dark:text-orange-200">
          <span aria-hidden className="text-2xl">🔔</span>
          <span className="flex-1">Tienes {countPending()} movimiento(s) por confirmar</span>
          <span aria-hidden>→</span>
        </Link>
      )}

      <section aria-label="Total libre" className={`hero ${neg ? "hero-neg" : ""} p-5`}>
        <p className="text-sm font-bold opacity-90">Total libre del mes</p>
        <p className="mt-1 text-4xl font-extrabold tabular-nums md:text-5xl">{cop(s.margin)}</p>
        <p className="mt-1 text-xs font-semibold opacity-90">
          Lo que te queda después de pagos fijos, gastos y ahorro{neg ? " — te estás pasando" : ""}
        </p>
        {b.budget > 0 && isCurrent && (
          <Link href={`/gastos?mes=${month}#registrar`} className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/25 px-3.5 py-1.5 text-sm font-bold backdrop-blur">
            Hoy puedes gastar {cop(Math.max(b.availableToday, 0))} →
          </Link>
        )}
        <div className="mt-4 grid grid-cols-3 gap-1.5 sm:gap-2">
          {chips.map((c) => (
            <Link key={c.label} href={c.href} className="rounded-2xl bg-white/20 p-2.5 backdrop-blur">
              <p className="whitespace-nowrap text-[11px] font-bold opacity-90">{c.icon} {c.label}</p>
              <p className="whitespace-nowrap text-sm font-extrabold leading-tight tabular-nums min-[400px]:text-[15px] md:text-base">{c.value}</p>
              <p className="mt-0.5 hidden text-[10px] leading-tight opacity-80 min-[400px]:block">{c.hint}</p>
            </Link>
          ))}
        </div>
      </section>

      <section aria-label="Agregar" className="grid grid-cols-4 gap-3">
        {quick.map((q) => {
          const body = (
            <>
              <span aria-hidden className="grid size-14 place-items-center rounded-full text-2xl text-white shadow-md" style={{ background: q.color }}>{q.icon}</span>
              {q.label}
            </>
          );
          const cls = "flex flex-col items-center gap-1.5 text-xs font-bold";
          return q.sheet ? (
            <OpenQuick key={q.label} kind={q.sheet} className={cls}>{body}</OpenQuick>
          ) : (
            <Link key={q.label} href={q.href} className={cls}>{body}</Link>
          );
        })}
      </section>

      <IncomeBuckets buckets={buckets} month={month} />

      <WeeklyIncomes weeks={getWeeklyIncomes(month, today)} month={month} />

      {flowTotal > 0 && (
        <section className="card" aria-label="A dónde se va el dinero">
          <h2 className="mb-3 text-lg font-extrabold">¿A dónde se va el dinero?</h2>
          <div
            className="flex h-4 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
            role="img"
            aria-label={flow.map((x) => `${x.label} ${pct(x.value / flowTotal)}`).join(", ")}
          >
            {flow.map((x) => <div key={x.label} style={{ width: `${(x.value / flowTotal) * 100}%`, background: x.color }} />)}
          </div>
          <ul className="mt-3 grid grid-cols-1 gap-y-2 text-sm min-[420px]:grid-cols-2 min-[420px]:gap-x-4">
            {flow.map((x) => (
              <li key={x.label} className="flex items-center gap-2">
                <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: x.color }} />
                <span className="flex-1 whitespace-nowrap font-semibold">{x.label}</span>
                <span className="tabular-nums text-slate-500">{cop(x.value)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <CategoryBudgets budgets={getCategoryBudgets(month)} hint />

      <section className="card" aria-label="Reto de ahorro">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold">🐷 Reto de ahorro</h2>
          <Link href={`/ahorro?mes=${month}#registrar`} className="rounded-full bg-violet-100 px-3 py-1 text-sm font-bold text-violet-700 dark:bg-violet-950 dark:text-violet-300">+ Ahorrar</Link>
        </div>
        <p className="text-sm font-semibold text-slate-500">{MEDAL_LABEL[goal.medal]}</p>
        <Bar label="Meta mensual" value={goal.saved} target={goal.monthlyTarget} progress={goal.monthlyProgress} />
        <Bar label="Meta anual" value={goal.yearSaved} target={goal.yearlyTarget} progress={goal.yearlyProgress} />
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-2">
        <section className="card min-w-0" aria-label="Gastos por categoría">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-extrabold">Gastos por categoría</h2>
            <Link href={`/gastos?mes=${month}`} className="text-sm font-bold text-sky-600">Ver →</Link>
          </div>
          <Donut data={cats} />
        </section>

        <section className="card min-w-0" aria-label="Próximos pagos">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold">{isCurrent ? "Próximos 7 días" : "Pendientes del mes"}</h2>
            <Link href={`/pagos?mes=${month}`} className="text-sm font-bold text-sky-600">Ver pagos →</Link>
          </div>
          {next.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">{isCurrent ? "Nada pendiente esta semana 🎉" : "Nada pendiente este mes 🎉"}</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {next.map((p) => <QuickPayRow key={p.id} p={p} month={month} />)}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

function Bar({ label, value, target, progress }: { label: string; value: number; target: number; progress: number }) {
  return (
    <div className="mt-4">
      <div className="mb-1 flex justify-between text-sm">
        <span className="font-semibold">{label}</span>
        <span className="tabular-nums text-slate-500">{cop(value)} / {cop(target)}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        className="h-3 overflow-hidden rounded-full bg-violet-100 dark:bg-violet-950"
      >
        <div className="h-full rounded-full bg-violet-500" style={{ width: `${progress * 100}%` }} />
      </div>
    </div>
  );
}

function Donut({ data }: { data: { category: string; color: string; icon: string | null; total: number }[] }) {
  const total = data.reduce((a, d) => a + d.total, 0);
  if (total === 0) {
    return <p className="py-6 text-center text-sm text-slate-500">Aún no hay gastos este mes.</p>;
  }
  const stops = data.map((d, i) => {
    const before = data.slice(0, i).reduce((a, x) => a + x.total, 0);
    return `${d.color} ${(before / total) * 100}% ${((before + d.total) / total) * 100}%`;
  });
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div
        role="img"
        aria-label={`Distribución de gastos: ${data.map((d) => `${d.category} ${pct(d.total / total)}`).join(", ")}`}
        className="size-32 shrink-0 rounded-full"
        style={{ background: `conic-gradient(${stops.join(", ")})`, mask: "radial-gradient(circle, transparent 52%, #000 53%)" }}
      />
      <ul className="w-full space-y-1.5 text-sm">
        {data.map((d) => (
          <li key={d.category} className="flex items-center gap-2">
            <span aria-hidden className="grid size-7 place-items-center rounded-full text-sm" style={{ background: `${d.color}33` }}>{iconFor(d.category, d.icon)}</span>
            <span className="flex-1 font-semibold">{d.category}</span>
            <span className="tabular-nums text-slate-500">{cop(d.total)} · {pct(d.total / total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
