// Bandeja de "por confirmar": movimientos que propone la IA del celular o una automatización (p. ej. leer el SMS o la
// notificación del banco). NADA se aplica solo: llegan aquí, la app avisa al celular y se ejecutan cuando tú confirmas.
import { createHash } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { pendingItems } from "@/db/schema";
import { cop } from "./format";
import {
  addExpense, addExtraIncome, getIncomePlan, getPayments, markIncomeReceived, markPaid, monthOf, toISO,
} from "./finance";

export type PendingKind = "gasto" | "ingreso" | "pago";
export const PENDING_KINDS: PendingKind[] = ["gasto", "ingreso", "pago"];
const MAX_PENDING = 300;

// ---------- Leer un texto de banco/SMS ----------
/** "$45.000", "45.000,50", "COP 1.250.000", "$45,000.00" → pesos enteros. */
export function parseMoney(raw: string): number | null {
  let s = raw.replace(/[^\d.,]/g, "");
  if (!s) return null;
  const lastDot = s.lastIndexOf("."), lastComma = s.lastIndexOf(",");
  const sep = Math.max(lastDot, lastComma);
  if (sep >= 0) {
    const after = s.length - sep - 1;
    const bothKinds = lastDot >= 0 && lastComma >= 0;
    // Con un solo tipo de separador y 3 dígitos detrás es de miles ("45.000"); en otro caso son decimales
    if (bothKinds || after !== 3) s = s.slice(0, sep).replace(/[.,]/g, "") + "." + s.slice(sep + 1);
    else s = s.replace(/[.,]/g, "");
  }
  const n = Math.round(Number(s));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Saca monto, tipo y concepto de un texto como "Compra por $45.000 en EXITO CHAPINERO". */
export function parseNotification(text: string): { kind: PendingKind; amount: number; concept: string } | null {
  const t = text.trim();
  const m = t.match(/(?:\$|COP|cop)\s*([\d][\d.,]*)/) ?? t.match(/(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?)/) ?? t.match(/\b(\d{4,})\b/);
  const amount = m ? parseMoney(m[1]) : null;
  if (!amount) return null;
  const incoming = /recib|abono|consignaci|te (envi|transfir)|dep[oó]sito|n[oó]mina|pago recibido|te pagaron|ingres[oó]/i.test(t);
  const kind: PendingKind = incoming ? "ingreso" : "gasto";
  const where = t.match(/\ben\s+([A-Za-zÁÉÍÓÚÑáéíóúñ0-9][A-Za-zÁÉÍÓÚÑáéíóúñ0-9 .&'*-]{1,38})/i);
  const from = t.match(/\bde\s+([A-Za-zÁÉÍÓÚÑáéíóúñ][A-Za-zÁÉÍÓÚÑáéíóúñ0-9 .&'-]{1,38})/i);
  const concept = ((incoming ? from?.[1] : where?.[1]) ?? t).replace(/\s+/g, " ").trim().slice(0, 60);
  return { kind, amount, concept: concept || (incoming ? "Ingreso" : "Gasto") };
}

// ---------- Crear / listar ----------
export type PendingInput = {
  kind?: PendingKind; amount?: number; concept?: string; category?: string | null; date?: string; text?: string;
  source?: "webhook" | "mcp" | "pegado";
};

export function addPending(input: PendingInput, today: string = toISO(new Date())) {
  const parsed = input.text ? parseNotification(input.text) : null;
  const amount = input.amount ?? parsed?.amount;
  if (amount === undefined || !Number.isInteger(amount) || amount <= 0 || amount > 10_000_000_000) {
    throw new Error("No pude sacar el monto. Envía 'amount' o un texto con el valor (ej. $45.000).");
  }
  const kind = input.kind ?? parsed?.kind ?? "gasto";
  if (!PENDING_KINDS.includes(kind)) throw new Error("Tipo inválido (gasto, ingreso o pago).");
  const concept = (input.concept ?? parsed?.concept ?? (kind === "ingreso" ? "Ingreso" : "Gasto")).trim().slice(0, 120);
  if (!concept) throw new Error("Escribe un concepto.");
  const date = input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? (input.date > today ? today : input.date) : today;
  const raw = input.text?.slice(0, 500) ?? null;
  // El mismo aviso repetido (las apps de notificaciones a veces lo mandan dos veces) no se duplica
  const dedupeKey = createHash("sha1").update(raw ?? `${kind}|${amount}|${concept}|${date}`).digest("hex");
  const dup = db.select().from(pendingItems)
    .where(and(eq(pendingItems.dedupeKey, dedupeKey), eq(pendingItems.status, "pendiente"),
      sql`${pendingItems.createdAt} > datetime('now', '-30 minutes')`)).get();
  if (dup) return { item: dup, duplicate: true as const };
  if (countPending() >= MAX_PENDING) throw new Error("Hay demasiados movimientos por confirmar. Revisa la bandeja.");
  const item = db.insert(pendingItems).values({
    kind, amount, concept, category: input.category?.trim().slice(0, 60) || null, date, raw,
    source: input.source ?? "webhook", dedupeKey,
  }).returning().get();
  return { item, duplicate: false as const };
}

export const listPending = () =>
  db.select().from(pendingItems).where(eq(pendingItems.status, "pendiente")).orderBy(desc(pendingItems.id)).all();

export const countPending = () =>
  db.select({ n: sql<number>`count(*)` }).from(pendingItems).where(eq(pendingItems.status, "pendiente")).get()?.n ?? 0;

/** Texto del aviso al celular. */
export function pendingNotice(p: { kind: PendingKind; amount: number; concept: string }) {
  const what = p.kind === "ingreso" ? "Te llegaron" : p.kind === "pago" ? "Pagaste" : "Gastaste";
  return {
    title: `¿Registrar? ${what} ${cop(p.amount)}`,
    body: `${p.concept}\nToca para confirmar o descartar.`,
    url: "/pendientes",
    tag: "por-confirmar",
  };
}

// ---------- Confirmar / descartar ----------
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export type ConfirmEdits = { kind?: PendingKind; amount?: number; concept?: string; category?: string | null };

/** Ejecuta el movimiento (con lo que corrijas) y lo cierra. Devuelve qué se hizo, en palabras. */
export function confirmPending(id: number, edits: ConfirmEdits = {}, userId?: number, today: string = toISO(new Date())) {
  return db.transaction((tx) => {
    const p = tx.select().from(pendingItems).where(and(eq(pendingItems.id, id), eq(pendingItems.status, "pendiente"))).get();
    if (!p) throw new Error("Ese movimiento ya no está por confirmar.");
    const kind = edits.kind ?? p.kind;
    const amount = edits.amount ?? p.amount;
    const concept = (edits.concept ?? p.concept).trim() || p.concept;
    const category = edits.category !== undefined ? edits.category : p.category;
    if (!Number.isInteger(amount) || amount <= 0) throw new Error("Monto inválido");
    const date = p.date > today ? today : p.date;
    const month = monthOf(date);
    const haystack = norm(`${concept} ${p.raw ?? ""}`);
    let message: string;

    if (kind === "pago") {
      // Busca el pago programado: por nombre en el texto o, si no, por monto parecido (±25%)
      const open = getPayments(month, today).filter((x) => x.status !== "pagado");
      const hit = open.find((x) => haystack.includes(norm(x.name))) ??
        open.filter((x) => Math.abs(x.amount - amount) <= x.amount * 0.25).sort((a, b) => Math.abs(a.amount - amount) - Math.abs(b.amount - amount))[0];
      if (hit) {
        markPaid(hit.id, month, today, "web", amount, userId, date.startsWith(`${month}-`) ? date : undefined);
        message = `Pagado «${hit.name}» por ${cop(amount)}`;
      } else {
        addExpense({ concept, amount, category: category ?? undefined, date, userId }, "web");
        message = `No encontré un pago programado parecido: lo anoté como gasto de ${cop(amount)}`;
      }
    } else if (kind === "ingreso") {
      // ¿Es uno de los ingresos esperados? por nombre en el texto o por monto parecido (±35%)
      const open = getIncomePlan(month, today).filter((r) => r.status !== "recibido" && !r.skipped && (!r.date || r.date <= today));
      const hit = open.find((r) => haystack.includes(norm(r.name))) ??
        open.filter((r) => Math.abs(r.amount - amount) <= r.amount * 0.35).sort((a, b) => Math.abs(a.amount - amount) - Math.abs(b.amount - amount))[0];
      if (hit) {
        markIncomeReceived(hit.scheduleId, hit.key, today, "web", amount, userId);
        message = `Recibido «${hit.name}»: ${cop(amount)}`;
      } else {
        addExtraIncome({ concept, amount, date, userId }, "web");
        message = `Sumado como dinero extra: ${cop(amount)}`;
      }
    } else {
      addExpense({ concept, amount, category: category ?? undefined, date, userId }, "web");
      message = `Gasto anotado: ${cop(amount)} en ${concept}`;
    }
    tx.update(pendingItems).set({ status: "confirmado", kind, amount, concept }).where(eq(pendingItems.id, id)).run();
    return { message };
  });
}

export function dismissPending(id: number): boolean {
  return db.update(pendingItems).set({ status: "descartado" })
    .where(and(eq(pendingItems.id, id), eq(pendingItems.status, "pendiente"))).run().changes > 0;
}
