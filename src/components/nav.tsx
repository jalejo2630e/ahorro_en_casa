"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { openQuick, QuickAdd, type QuickCategory, type QuickKind } from "./quick-add";

type Item = { href: string; label: string; icon: string; color: string };

// Todo lo que se puede abrir (menú lateral en pantalla grande)
const ALL: Item[] = [
  { href: "/", label: "Inicio", icon: "🏠", color: "#10b981" },
  { href: "/pagos", label: "Pagos", icon: "🧾", color: "#f59e0b" },
  { href: "/gastos", label: "Gastos", icon: "🛍️", color: "#f43f5e" },
  { href: "/ingresos", label: "Ingresos", icon: "💵", color: "#0ea5e9" },
  { href: "/ahorro", label: "Ahorro", icon: "🐷", color: "#8b5cf6" },
  { href: "/anual", label: "Año", icon: "📊", color: "#14b8a6" },
  { href: "/categorias", label: "Categorías", icon: "🏷️", color: "#ec4899" },
  { href: "/pendientes", label: "Por confirmar", icon: "🔔", color: "#f97316" },
  { href: "/cuenta", label: "Cuenta", icon: "👤", color: "#64748b" },
];
const by = (href: string) => ALL.find((i) => i.href === href)!;

// Barra de abajo en el celular: 2 + botón "+" + 2 (el resto va en "Más")
const LEFT = [by("/"), by("/gastos")];
const RIGHT = [by("/pagos")];
const MORE = [by("/pendientes"), by("/ingresos"), by("/ahorro"), by("/anual"), by("/categorias"), by("/cuenta")];

// Atajos del "+": cada uno lleva directo al formulario de ingreso
// `sheet`: se abre la hoja rápida sin salir de la pantalla; el resto lleva a su formulario
const QUICK: { href: string; label: string; hint: string; icon: string; color: string; sheet?: QuickKind }[] = [
  { href: "/gastos#registrar", label: "Gasto", hint: "Lo que gasté hoy", icon: "🛍️", color: "#f43f5e", sheet: "gasto" },
  { href: "/ingresos#registrar", label: "Ingreso", hint: "Me pagaron", icon: "💵", color: "#0ea5e9" },
  { href: "/pagos?nuevo=1#nuevo", label: "Pago fijo", hint: "Arriendo, servicios…", icon: "🧾", color: "#f59e0b" },
  { href: "/ahorro#registrar", label: "Ahorro", hint: "Guardé plata", icon: "🐷", color: "#8b5cf6", sheet: "ahorro" },
];

// Pantallas de acceso: sin menú
const NO_NAV = new Set(["/login", "/setup"]);

export function Nav({ categories = [], pending = 0 }: { categories?: QuickCategory[]; pending?: number }) {
  const pathname = usePathname();
  // La hoja abierta se asocia a la ruta: al navegar a otra pantalla se cierra sola
  const [open, setOpen] = useState<{ kind: "add" | "more"; path: string } | null>(null);
  const sheet = open && open.path === pathname ? open.kind : null;
  const setSheet = (kind: "add" | "more" | null) => setOpen(kind ? { kind, path: pathname } : null);
  if (NO_NAV.has(pathname)) return null;

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  const moreActive = MORE.some((i) => isActive(i.href));

  const tab = (it: Item) => (
    <Link
      key={it.href}
      href={it.href}
      aria-current={isActive(it.href) ? "page" : undefined}
      className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-bold ${
        isActive(it.href) ? "text-emerald-600" : "text-slate-400"
      }`}
    >
      <span aria-hidden className={`grid size-9 place-items-center rounded-2xl text-xl ${isActive(it.href) ? "bg-emerald-100 dark:bg-emerald-950" : ""}`}>
        {it.icon}
      </span>
      {it.label}
    </Link>
  );

  return (
    <>
      {/* Celular: barra inferior con botón "+" al centro */}
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-30 flex items-end rounded-t-3xl bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_30px_-12px_rgb(30_42_74/0.25)] backdrop-blur dark:bg-[#151c33]/95 md:hidden"
      >
        {LEFT.map(tab)}
        <div className="flex flex-1 justify-center">
          <button
            type="button"
            aria-label="Agregar"
            aria-expanded={sheet === "add"}
            onClick={() => setSheet(sheet === "add" ? null : "add")}
            className={`-mt-6 grid size-16 place-items-center rounded-full bg-gradient-to-br from-emerald-400 to-sky-500 text-4xl font-light leading-none text-white shadow-lg shadow-sky-500/40 transition-transform ${sheet === "add" ? "rotate-45" : ""}`}
          >
            +
          </button>
        </div>
        {RIGHT.map(tab)}
        <button
          type="button"
          aria-expanded={sheet === "more"}
          onClick={() => setSheet(sheet === "more" ? null : "more")}
          className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-bold ${moreActive || sheet === "more" ? "text-emerald-600" : "text-slate-400"}`}
        >
          <span aria-hidden className={`relative grid size-9 place-items-center rounded-2xl text-xl ${moreActive ? "bg-emerald-100 dark:bg-emerald-950" : ""}`}>
            ⋯
            {pending > 0 && <span className="absolute -right-1 -top-0.5 grid min-w-4 place-items-center rounded-full bg-orange-500 px-1 text-[10px] font-extrabold leading-4 text-white">{pending}</span>}
          </span>
          Más
        </button>
      </nav>

      {/* Escritorio: menú lateral con colores */}
      <nav aria-label="Principal" className="hidden shrink-0 flex-col gap-1 p-4 md:flex md:w-60">
        <p className="px-3 pb-4 text-xl font-extrabold text-emerald-600">🌱 Ahorro en casa</p>
        {ALL.map((it) => (
          <Link
            key={it.href}
            href={it.href}
            aria-current={isActive(it.href) ? "page" : undefined}
            className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-bold ${
              isActive(it.href) ? "bg-white shadow-sm dark:bg-[#151c33]" : "text-slate-500 hover:bg-white/60 dark:hover:bg-[#151c33]/60"
            }`}
          >
            <span aria-hidden className="grid size-9 place-items-center rounded-xl text-lg" style={{ background: `${it.color}22` }}>{it.icon}</span>
            {it.label}
            {it.href === "/pendientes" && pending > 0 && <span className="ml-auto rounded-full bg-orange-500 px-2 text-xs font-extrabold text-white">{pending}</span>}
          </Link>
        ))}
        <button
          type="button"
          onClick={() => openQuick("gasto")}
          className="mt-3 rounded-2xl bg-gradient-to-br from-emerald-400 to-sky-500 px-4 py-3 text-center text-sm font-extrabold text-white shadow-lg shadow-sky-500/30"
        >
          + Agregar gasto
        </button>
      </nav>

      <QuickAdd categories={categories} />

      {sheet && (
        <div className="fixed inset-0 z-20 md:hidden" onClick={() => setSheet(null)}>
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" />
          <div
            className="pop absolute inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] rounded-3xl bg-white p-4 shadow-2xl dark:bg-[#151c33]"
            onClick={(e) => e.stopPropagation()}
          >
            {sheet === "add" ? (
              <>
                <p className="mb-3 px-1 text-sm font-extrabold">¿Qué quieres agregar?</p>
                <div className="grid grid-cols-2 gap-3">
                  {QUICK.map((q) => {
                    const body = (
                      <>
                        <span aria-hidden className="text-3xl">{q.icon}</span>
                        <span>
                          <span className="block font-extrabold">{q.label}</span>
                          <span className="block text-xs opacity-90">{q.hint}</span>
                        </span>
                      </>
                    );
                    const cls = "flex flex-col items-start gap-2 rounded-2xl p-4 text-left text-white shadow-md";
                    return q.sheet ? (
                      <button key={q.href} type="button" className={cls} style={{ background: q.color }} onClick={() => { setSheet(null); openQuick(q.sheet as QuickKind); }}>
                        {body}
                      </button>
                    ) : (
                      <Link key={q.href} href={q.href} onClick={() => setSheet(null)} className={cls} style={{ background: q.color }}>{body}</Link>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                {MORE.map((m) => (
                  <Link key={m.href} href={m.href} onClick={() => setSheet(null)} className="flex flex-col items-center gap-1.5 rounded-2xl p-3 text-xs font-bold">
                    <span aria-hidden className="relative grid size-12 place-items-center rounded-2xl text-2xl" style={{ background: `${m.color}22` }}>
                      {m.icon}
                      {m.href === "/pendientes" && pending > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-orange-500 px-1.5 text-[10px] font-extrabold text-white">{pending}</span>}
                    </span>
                    {m.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
