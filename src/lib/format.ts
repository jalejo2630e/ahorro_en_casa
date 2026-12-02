const copFmt = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});
export const cop = (n: number) => copFmt.format(n);
export const pct = (n: number) => `${Math.round(n * 100)}%`;

export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const s = new Intl.DateTimeFormat("es-CO", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export const STATUS_LABEL = {
  pagado: "Pagado",
  pendiente: "Pendiente",
  urgente: "Urgente",
} as const;

export const MEDAL_LABEL = {
  oro: "🥇 Medalla de oro",
  plata: "🥈 Medalla de plata",
  bronce: "🥉 Medalla de bronce",
  ninguna: "Sin medalla todavía",
} as const;

// Emojis para elegir en una categoría
export const CATEGORY_ICONS = [
  "🛒", "🍔", "🍕", "☕", "🚌", "⛽", "🏠", "💡", "📱", "🌐", "💊", "🏥",
  "🎓", "👕", "🎉", "🎬", "📺", "🎮", "🐶", "🎁", "💳", "🏦", "✈️", "🧴",
  "🔧", "🚗", "👶", "💼", "🏋️", "🌱", "🧾", "🏷️",
];
const ICON_BY_WORD: [RegExp, string][] = [
  [/mercado|supermerc|aliment|comida|restaur/, "🛒"], [/transp|gasolina|bus|taxi|uber|moto/, "🚌"],
  [/arriend|vivienda|hipotec|casa|hogar/, "🏠"], [/luz|agua|gas|energ|servicio/, "💡"], [/internet|celular|plan|telef/, "📱"],
  [/salud|medic|farmac|eps/, "💊"], [/suscrip|netflix|spotify|stream/, "📺"], [/cr[eé]dit|deuda|tarjeta|cuota|pr[eé]stamo/, "💳"],
  [/educ|colegio|univers|curso/, "🎓"], [/ropa|vestid/, "👕"], [/ocio|salida|entreten|fiesta/, "🎉"],
  [/mascota|perro|gato/, "🐶"], [/regalo/, "🎁"], [/ahorro/, "🐷"],
];
/** Ícono de una categoría: el que elegiste o, si no hay, uno según su nombre. */
export function iconFor(name: string | null | undefined, icon?: string | null): string {
  if (icon) return icon;
  const n = (name ?? "").toLowerCase();
  return ICON_BY_WORD.find(([re]) => re.test(n))?.[1] ?? "🏷️";
}
