"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  addExpense, addExtraIncome, addIncome, addIncomePlan, addPayment, addSavingsDeposit, removePayment, updateIncomePlan, deactivateIncomePlan, deleteExpense,
  deleteSavingsDeposit, getBudget, getSavingsGoal, markIncomeReceived,
  markPaid, monthOf, toISO, updatePayment, deleteIncomeEntry, setStartMonth, unmarkIncomeReceived, unmarkPaid, updateIncomeReceived, skipIncomeOccurrence, updateDailyEntry, updatePaidPayment, updateIncomeEntry, updateSavingsDeposit, setSavingsGoal,
} from "@/lib/finance";
import { cop } from "@/lib/format";
import { FREQUENCY_LABEL, incomeOccurrences, type Frequency } from "@/lib/income";
import { requireUser } from "@/lib/auth";

// `undoId`: id del gasto recién guardado, para poder deshacerlo desde el aviso
export type FormState = { ok: boolean; message: string; undoId?: number } | null;

const monthSchema = z.string().regex(/^\d{4}-\d{2}$/);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
// Acepta "50.000", "$ 50,000" o "50000"
const amountSchema = z
  .string()
  .transform((s) => Number(s.replace(/\D/g, "")))
  .pipe(z.number().int().positive("El monto debe ser mayor a cero"));

// Monto opcional al marcar: vacío = el programado; si lo escribes, es lo realmente pagado/recibido
// Ingreso con el que se paga (id del ingreso programado); vacío = automático
const optSlot = z
  .string()
  .optional()
  .transform((s) => (s && s.trim() !== "" ? Number(s) : null))
  .pipe(z.number().int().positive().nullable());

// Monto opcional que puede quedar vacío (= sin valor)
const blankAmount = z
  .string()
  .optional()
  .transform((s) => (s && s.trim() !== "" ? Number(s.replace(/\D/g, "")) : null))
  .pipe(z.number().int().min(0).max(100_000_000_000).nullable());

const optAmount = z
  .string()
  .optional()
  .transform((s) => (s && s.trim() !== "" ? Number(s.replace(/\D/g, "")) : undefined))
  .pipe(z.number().int().positive().optional());

const refresh = () => revalidatePath("/", "layout");

export async function markPaidAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const parsed = z
    .object({
      scheduleId: z.coerce.number().int().positive(), month: monthSchema, amount: optAmount,
      paidDate: dateSchema.optional().or(z.literal("")), // vacío = hoy (o el día programado si es otro mes)
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Datos inválidos");
  markPaid(
    parsed.data.scheduleId, parsed.data.month, toISO(new Date()), "web", parsed.data.amount, user.id,
    parsed.data.paidDate || undefined,
  );
  refresh();
}

/** Edita una obligación: nombre, monto programado y día de pago (vale para todos los meses). */
export async function updatePaymentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const parsed = z
    .object({
      scheduleId: z.coerce.number().int().positive(),
      name: z.string().trim().min(1, "Escribe un nombre").max(120),
      amount: amountSchema,
      day: z.coerce.number().int().min(1, "El día va de 1 a 31").max(31, "El día va de 1 a 31"),
      slot: optSlot,
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  try {
    updatePayment(parsed.data.scheduleId, {
      name: parsed.data.name, amount: parsed.data.amount, dayOfMonth: parsed.data.day, incomeSlot: parsed.data.slot,
    });
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "No se pudo guardar" };
  }
  refresh();
  return { ok: true, message: "Pago actualizado" };
}

/** Crea una obligación nueva (aparece desde el mes que estás viendo). */
export async function addPaymentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const parsed = z
    .object({
      name: z.string().trim().min(1, "Escribe un nombre").max(120),
      amount: amountSchema,
      day: z.coerce.number().int().min(1, "El día va de 1 a 31").max(31, "El día va de 1 a 31"),
      category: z.string().max(60).optional(),
      month: monthSchema,
      slot: optSlot,
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  try {
    addPayment({
      name: parsed.data.name, amount: parsed.data.amount, dayOfMonth: parsed.data.day,
      category: parsed.data.category || undefined, fromMonth: parsed.data.month,
      incomeSlot: parsed.data.slot,
    });
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "No se pudo crear el pago" };
  }
  refresh();
  return { ok: true, message: `Pago creado desde ${parsed.data.month}` };
}

/** Quita una obligación desde el mes que estás viendo (los meses anteriores conservan su historial). */
export async function removePaymentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const parsed = z
    .object({ scheduleId: z.coerce.number().int().positive(), month: monthSchema })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: "Datos inválidos" };
  try {
    removePayment(parsed.data.scheduleId, parsed.data.month);
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "No se pudo quitar el pago" };
  }
  refresh();
  return { ok: true, message: "Pago quitado" };
}

/** Edita un ingreso programado (nombre, monto, % al ahorro y, si es mensual, el día). */
export async function updateIncomePlanAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const parsed = z
    .object({
      id: z.coerce.number().int().positive(),
      name: z.string().trim().min(1, "Escribe un nombre").max(120),
      amount: amountSchema,
      savePercent: z.coerce.number().int().min(0, "El ahorro va de 0 a 100").max(100, "El ahorro va de 0 a 100"),
      day: z.string().optional(), // solo viene en los mensuales; vacío = sin día fijo
      purpose: z.enum(["sueldo", "gastos"]).optional(),
      reserve: blankAmount,
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const d = parsed.data;
  let dayOfMonth: number | null | undefined;
  if (d.day !== undefined) {
    dayOfMonth = d.day.trim() === "" ? null : Number(d.day);
    if (dayOfMonth !== null && (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31)) {
      return { ok: false, message: "El día va de 1 a 31" };
    }
  }
  try {
    updateIncomePlan(d.id, { name: d.name, amount: d.amount, savePercent: d.savePercent, dayOfMonth, purpose: d.purpose, reserve: d.reserve });
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "No se pudo guardar" };
  }
  refresh();
  return { ok: true, message: "Ingreso actualizado" };
}

/** Registra un ahorro guardado: monto (o "la meta que falta") y la fecha en que se guardó. */
export async function addSavingsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = z
    .object({
      amount: z.string().optional(),
      date: dateSchema,
      note: z.string().trim().max(120).optional(),
      full: z.string().optional(), // botón "Guardé la meta completa"
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: "Indica la fecha en que lo guardaste." };
  const d = parsed.data;
  const today = toISO(new Date());

  let amount: number;
  if (d.full) {
    const left = getSavingsGoal(monthOf(d.date)).remaining;
    if (left <= 0) return { ok: false, message: "Ese mes ya cumpliste la meta (o no hay meta definida)." };
    amount = left;
  } else {
    const n = Number((d.amount ?? "").replace(/\D/g, ""));
    if (!Number.isInteger(n) || n <= 0) return { ok: false, message: "Escribe cuánto ahorraste." };
    amount = n;
  }
  try {
    addSavingsDeposit({ amount, date: d.date, note: d.note, userId: user.id }, today);
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "No se pudo registrar el ahorro" };
  }
  refresh();
  return { ok: true, message: `Ahorro de ${cop(amount)} registrado el ${d.date}.` };
}

export async function deleteSavingsAction(formData: FormData): Promise<void> {
  await requireUser();
  const parsed = z.object({ id: z.coerce.number().int().positive() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Datos inválidos");
  deleteSavingsDeposit(parsed.data.id);
  refresh();
}

export async function addExpenseAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = z
    .object({
      concept: z.string().trim().max(120).optional(), // vacío = el nombre de la categoría
      amount: amountSchema,
      category: z.string().max(60).optional(),
      date: dateSchema.optional().or(z.literal("")),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const d = parsed.data;
  const today = toISO(new Date());
  const date = d.date || today;
  const t = addExpense({
    concept: d.concept || d.category || "Gasto",
    amount: d.amount,
    category: d.category || undefined,
    date,
    userId: user.id,
  });
  refresh();
  const b = getBudget(monthOf(date), today);
  const left = b.budget > 0 ? ` · te quedan ${cop(Math.max(b.remaining, 0))} libres del mes` : "";
  return { ok: true, message: `Gasto guardado ✓${left}`, undoId: t.id };
}

/** Dinero extra (regalo, devolución…): suma al presupuesto de gastos diarios. */
export async function addExtraAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = z
    .object({
      concept: z.string().trim().min(1, "Escribe de dónde viene").max(120),
      amount: amountSchema,
      date: dateSchema.optional().or(z.literal("")),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const d = parsed.data;
  addExtraIncome({ concept: d.concept, amount: d.amount, date: d.date || toISO(new Date()), userId: user.id });
  refresh();
  return { ok: true, message: `Sumaste ${cop(d.amount)} a tu disponible` };
}

export async function deleteExpenseAction(formData: FormData): Promise<void> {
  await requireUser();
  const parsed = z.object({ id: z.coerce.number().int().positive() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Datos inválidos");
  deleteExpense(parsed.data.id); // solo gastos diarios y dinero extra; nunca pagos obligatorios ni sueldos
  refresh();
}

// Campo opcional: vacío = sin valor; si viene, debe ser un entero en el rango
const optInt = (min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((s) => (s && s.trim() !== "" ? Number(s) : undefined))
    .pipe(z.number().int().min(min).max(max).optional());

export async function addIncomeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = z
    .object({
      concept: z.string().trim().min(1, "Escribe un concepto").max(120),
      amount: amountSchema,
      frequency: z.enum(["unica", "diario", "semanal", "quincenal", "mensual"]),
      savePercent: z.coerce.number().min(0, "El % de ahorro va de 0 a 100").max(100, "El % de ahorro va de 0 a 100").default(0),
      purpose: z.enum(["sueldo", "gastos"]).default("sueldo"),
      reserve: blankAmount,
      date: dateSchema.optional().or(z.literal("")),
      weekday: optInt(0, 6),
      day1: optInt(1, 31),
      day2: optInt(1, 31),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const d = parsed.data;
  const today = toISO(new Date());

  // Una sola vez: es plata ya recibida
  if (d.frequency === "unica") {
    const r = addIncome({ concept: d.concept, amount: d.amount, savePercent: d.savePercent, date: d.date || today, userId: user.id });
    refresh();
    return {
      ok: true,
      message: r.saved > 0 ? `Ingreso registrado. Se apartaron ${cop(r.saved)} al ahorro.` : "Ingreso registrado",
    };
  }

  // Recurrente: se programa; cada pago se marca como recibido cuando llega
  const plan = addIncomePlan({
    name: d.concept, amount: d.amount, frequency: d.frequency, savePercent: d.savePercent,
    dayOfMonth: d.frequency === "mensual" || d.frequency === "quincenal" ? d.day1 : undefined,
    secondDayOfMonth: d.frequency === "quincenal" ? d.day2 : undefined,
    weekday: d.weekday,
    purpose: d.purpose,
    reserve: d.purpose === "gastos" ? d.reserve : null,
  });
  const n = incomeOccurrences(
    { frequency: plan.frequency as Frequency, dayOfMonth: plan.dayOfMonth, secondDayOfMonth: plan.secondDayOfMonth, weekday: plan.weekday },
    monthOf(today),
  ).length;
  refresh();
  return {
    ok: true,
    message: `Ingreso ${FREQUENCY_LABEL[d.frequency].toLowerCase()} programado: ${n} pago(s) este mes, ${cop(plan.amount * n)} en total.`,
  };
}

export async function markIncomeReceivedAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const parsed = z
    .object({
      scheduleId: z.coerce.number().int().positive(),
      key: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      amount: optAmount,
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Datos inválidos");
  markIncomeReceived(parsed.data.scheduleId, parsed.data.key, toISO(new Date()), "web", parsed.data.amount, user.id);
  refresh();
}

/** Primer mes que llevas en la app; los anteriores no cuentan pagos ni ingresos. */
export async function setStartMonthAction(formData: FormData): Promise<void> {
  await requireUser();
  const parsed = z.object({ month: monthSchema }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Mes inválido (usa AAAA-MM)");
  setStartMonth(parsed.data.month);
  refresh();
}

export async function unmarkPaidAction(formData: FormData): Promise<void> {
  await requireUser();
  const parsed = z
    .object({ scheduleId: z.coerce.number().int().positive(), month: monthSchema })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Datos inválidos");
  unmarkPaid(parsed.data.scheduleId, parsed.data.month);
  refresh();
}

/** Corrige cuánto llegó realmente de un ingreso ya recibido: lo que pase de lo programado cuenta como extra. */
export async function updateIncomeReceivedAction(formData: FormData): Promise<void> {
  await requireUser();
  const parsed = z
    .object({
      scheduleId: z.coerce.number().int().positive(),
      key: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      amount: amountSchema,
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Datos inválidos");
  updateIncomeReceived(parsed.data.scheduleId, parsed.data.key, parsed.data.amount);
  refresh();
}

/** "No llegó esta vez": cierra ese cobro en 0 (el mes cuenta con ese dinero de menos). */
export async function skipIncomeAction(formData: FormData): Promise<void> {
  await requireUser();
  const parsed = z
    .object({ scheduleId: z.coerce.number().int().positive(), key: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Datos inválidos");
  skipIncomeOccurrence(parsed.data.scheduleId, parsed.data.key);
  refresh();
}

export async function unmarkIncomeReceivedAction(formData: FormData): Promise<void> {
  await requireUser();
  const parsed = z
    .object({ scheduleId: z.coerce.number().int().positive(), key: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Datos inválidos");
  unmarkIncomeReceived(parsed.data.scheduleId, parsed.data.key);
  refresh();
}

/** Quita un ingreso registrado a mano. Los marcados desde "Pagos esperados" se deshacen con su propio botón. */
export async function deleteIncomeEntryAction(formData: FormData): Promise<void> {
  await requireUser();
  const parsed = z.object({ id: z.coerce.number().int().positive() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Datos inválidos");
  deleteIncomeEntry(parsed.data.id);
  refresh();
}

export async function deactivateIncomeAction(formData: FormData): Promise<void> {
  await requireUser();
  const parsed = z.object({ id: z.coerce.number().int().positive() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Datos inválidos");
  deactivateIncomePlan(parsed.data.id);
  refresh();
}



// ---------- Corregir montos ya guardados (los ingresos y gastos no siempre son fijos) ----------
const idSchema = z.coerce.number().int().positive();

async function editAmount(formData: FormData, run: (amount: number, raw: Record<string, FormDataEntryValue>) => boolean | void, okMessage: string): Promise<FormState> {
  await requireUser();
  const raw = Object.fromEntries(formData);
  const amount = amountSchema.safeParse(String(raw.amount ?? ""));
  if (!amount.success) return { ok: false, message: amount.error.issues[0].message };
  try {
    if (run(amount.data, raw) === false) return { ok: false, message: "No encontré ese registro (¿ya lo quitaste?)." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "No se pudo guardar" };
  }
  refresh();
  return { ok: true, message: okMessage };
}

/** Corrige el monto de un gasto diario o de un dinero extra. */
export async function updateEntryAmountAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return editAmount(formData, (amount, raw) => updateDailyEntry(idSchema.parse(raw.id), { amount }), "Monto corregido");
}
/** Corrige cuánto se pagó de un pago ya pagado. */
export async function updatePaidAmountAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return editAmount(formData, (amount, raw) => updatePaidPayment(idSchema.parse(raw.scheduleId), monthSchema.parse(raw.month), amount), "Monto corregido");
}
/** Corrige un ingreso anotado a mano. */
export async function updateIncomeEntryAmountAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return editAmount(formData, (amount, raw) => updateIncomeEntry(idSchema.parse(raw.id), amount), "Monto corregido");
}
/** Corrige un ahorro ya guardado. */
export async function updateSavingsAmountAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return editAmount(formData, (amount, raw) => updateSavingsDeposit(idSchema.parse(raw.id), amount), "Monto corregido");
}

/** Cambia la meta de ahorro del año. */
export async function setSavingsGoalAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const parsed = z
    .object({ year: z.coerce.number().int(), monthly: blankAmount, yearly: blankAmount })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: "Revisa los montos de la meta." };
  try {
    setSavingsGoal(parsed.data.year, parsed.data.monthly ?? 0, parsed.data.yearly ?? 0);
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "No se pudo guardar la meta" };
  }
  refresh();
  return { ok: true, message: "Meta guardada" };
}
