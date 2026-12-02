import { and, eq, gte, isNull, like, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  categories, incomeReceipts, incomeSchedule, paymentSchedule, paymentStatus, pockets, savingsDeposits, savingsGoals,
  settings, transactions, users,
} from "@/db/schema";
import { daysBetween, daysInMonth, dueDate, monthOf, toISO } from "./dates";
import { shiftMonth } from "./format";
import { incomeOccurrences, type IncomeRule } from "./income";

export type IncomePurpose = "sueldo" | "gastos";

export type IncomeStatus = "recibido" | "pendiente" | "atrasado";

export type Semaphore = "pagado" | "pendiente" | "urgente";
export type Medal = "oro" | "plata" | "bronce" | "ninguna";

const URGENT_DAYS = 3;

// Fechas puras: viven en ./dates (también las usa el cliente); se re-exportan por comodidad.
export { toISO, monthOf, daysInMonth, dueDate, daysBetween, weekdayOf } from "./dates";

// ---------- Reglas puras (fáciles de probar) ----------
export function semaphore(paid: boolean, due: string, today: string): Semaphore {
  if (paid) return "pagado";
  return daysBetween(today, due) <= URGENT_DAYS ? "urgente" : "pendiente"; // incluye vencidos
}
export function medalFor(saved: number, target: number): Medal {
  if (target <= 0) return "ninguna";
  const r = saved / target;
  if (r >= 1) return "oro";
  if (r >= 0.75) return "plata";
  if (r >= 0.5) return "bronce";
  return "ninguna";
}

// ---------- Fecha de inicio ----------
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Primer mes que llevas en la app. Los meses anteriores no tienen pagos ni ingresos esperados
 * (así no aparecen como vencidos). Sin configurar: el mes del primer movimiento, o el mes de hoy.
 */
export function getStartMonth(today: string): string {
  const set = db.select().from(settings).where(eq(settings.key, "start_month")).get();
  if (set && MONTH_RE.test(set.value)) return set.value;
  const first = db.select({ m: sql<string | null>`min(substr(${transactions.date}, 1, 7))` }).from(transactions).get()?.m;
  return first ?? monthOf(today);
}

export function setStartMonth(month: string) {
  if (!MONTH_RE.test(month)) throw new Error("Mes inválido (usa AAAA-MM)");
  db.insert(settings).values({ key: "start_month", value: month })
    .onConflictDoUpdate({ target: settings.key, set: { value: month } }).run();
}

export function isBeforeStart(month: string, today: string): boolean {
  return month < getStartMonth(today);
}

// ---------- Calendario de pagos ----------
export function getPayments(month: string, today: string) {
  const rows = db
    .select({
      id: paymentSchedule.id,
      name: paymentSchedule.name,
      amount: paymentSchedule.amount,
      dayOfMonth: paymentSchedule.dayOfMonth,
      priority: paymentSchedule.priority,
      fundingSource: paymentSchedule.fundingSource,
      incomeSlot: paymentSchedule.incomeSlot,
      incomeSlotName: incomeSchedule.name,
      category: categories.name,
      categoryIcon: categories.icon,
      paidAt: paymentStatus.paidAt,
      paidAmount: transactions.amount, // lo que realmente se pagó (puede diferir del programado)
    })
    .from(paymentSchedule)
    .leftJoin(categories, eq(categories.id, paymentSchedule.categoryId))
    .leftJoin(incomeSchedule, eq(incomeSchedule.id, paymentSchedule.incomeSlot))
    .leftJoin(
      paymentStatus,
      and(eq(paymentStatus.scheduleId, paymentSchedule.id), eq(paymentStatus.month, month)),
    )
    .leftJoin(transactions, eq(transactions.id, paymentStatus.transactionId))
    .where(and(
      eq(paymentSchedule.active, true),
      or(isNull(paymentSchedule.startMonth), lte(paymentSchedule.startMonth, month)),
      or(isNull(paymentSchedule.endMonth), gte(paymentSchedule.endMonth, month)),
    ))
    .all();

  const result = rows
    .map((r) => {
      const due = dueDate(month, r.dayOfMonth);
      return {
        ...r,
        // Pagado: lo realmente pagado; sin pagar: lo programado
        effectiveAmount: r.paidAt && r.paidAmount != null ? r.paidAmount : r.amount,
        due,
        status: semaphore(!!r.paidAt, due, today),
        daysLeft: daysBetween(today, due),
      };
    })
    .sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name));
  // Antes de la fecha de inicio no se llevan pagos (así no aparecen como vencidos)
  return isBeforeStart(month, today) ? result.slice(0, 0) : result;
}

export function upcomingPayments(days: number, today: string) {
  return getPayments(monthOf(today), today).filter(
    (p) => p.status !== "pagado" && p.daysLeft <= days,
  );
}

// ---------- Movimientos ----------
function pocketId(name: string): number | null {
  return db.select().from(pockets).where(eq(pockets.name, name)).get()?.id ?? null;
}
function adjustPocket(id: number | null, delta: number) {
  if (id == null) return;
  db.update(pockets).set({ balance: sql`${pockets.balance} + ${delta}` }).where(eq(pockets.id, id)).run();
}

/** Marca una obligación como pagada: crea el gasto y descuenta del bolsillo. Idempotente. */
export function markPaid(
  scheduleId: number, month: string, paidOn: string, source: "web" | "mcp" = "web",
  amount?: number, // monto realmente pagado; si falta, el programado
  userId?: number, // quién lo registra (null = asistente MCP)
  paidDate?: string, // día en que realmente se pagó (YYYY-MM-DD); debe caer dentro de `month` y no ser futuro
) {
  if (amount !== undefined && (!Number.isInteger(amount) || amount <= 0)) throw new Error("Monto inválido");
  if (paidDate !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidDate)) throw new Error("Fecha de pago inválida");
    if (!paidDate.startsWith(`${month}-`)) throw new Error("El día de pago debe caer dentro del mismo mes del pago.");
    if (paidDate > paidOn) throw new Error("El día de pago no puede ser futuro.");
  }
  return db.transaction((tx) => {
    const item = tx.select().from(paymentSchedule).where(eq(paymentSchedule.id, scheduleId)).get();
    if (!item) throw new Error("Obligación no encontrada");
    const existing = tx
      .select().from(paymentStatus)
      .where(and(eq(paymentStatus.scheduleId, scheduleId), eq(paymentStatus.month, month))).get();
    if (existing?.paidAt) return { alreadyPaid: true as const };

    // El pago pertenece al mes que se está marcando: se fecha dentro de ese mes, no con la fecha de hoy
    const date = paidDate ?? dateWithinMonth(month, dueDate(month, item.dayOfMonth), paidOn);
    const paid = amount ?? item.amount;
    const pid = pocketId("Gastos del mes");
    const t = tx.insert(transactions).values({
      type: "gasto", concept: item.name, amount: paid, categoryId: item.categoryId,
      pocketId: pid, date, scheduleId, source, userId: userId ?? null,
    }).returning().get();
    adjustPocket(pid, -paid);
    if (existing) {
      tx.update(paymentStatus).set({ paidAt: date, transactionId: t.id }).where(eq(paymentStatus.id, existing.id)).run();
    } else {
      tx.insert(paymentStatus).values({ scheduleId, month, paidAt: date, transactionId: t.id }).run();
    }
    return { alreadyPaid: false as const, transactionId: t.id };
  });
}

/**
 * Edita una obligación: nombre, monto programado y/o día de pago. Vale para TODOS los meses (los pagos ya
 * marcados conservan el monto y la fecha reales con que se pagaron). Solo cambia lo que se pasa.
 */
/** El ingreso con el que se paga debe existir (y estar activo); null = automático. */
function assertIncomePlan(id: number | null) {
  if (id === null) return;
  const plan = db.select().from(incomeSchedule).where(and(eq(incomeSchedule.id, id), eq(incomeSchedule.active, true))).get();
  if (!plan) throw new Error("Ese ingreso no existe.");
}

export function updatePayment(
  scheduleId: number,
  changes: { name?: string; amount?: number; dayOfMonth?: number; incomeSlot?: number | null },
) {
  const set: { name?: string; amount?: number; dayOfMonth?: number; incomeSlot?: number | null } = {};
  if (changes.incomeSlot !== undefined) {
    assertIncomePlan(changes.incomeSlot);
    set.incomeSlot = changes.incomeSlot;
  }
  if (changes.name !== undefined) {
    const name = changes.name.trim();
    if (!name || name.length > 120) throw new Error("Escribe un nombre (hasta 120 caracteres).");
    set.name = name;
  }
  if (changes.amount !== undefined) {
    if (!Number.isInteger(changes.amount) || changes.amount <= 0) throw new Error("El monto debe ser mayor a cero.");
    set.amount = changes.amount;
  }
  if (changes.dayOfMonth !== undefined) {
    if (!Number.isInteger(changes.dayOfMonth) || changes.dayOfMonth < 1 || changes.dayOfMonth > 31) {
      throw new Error("El día de pago debe estar entre 1 y 31.");
    }
    set.dayOfMonth = changes.dayOfMonth;
  }
  return db.transaction((tx) => {
    const item = tx.select().from(paymentSchedule).where(eq(paymentSchedule.id, scheduleId)).get();
    if (!item) throw new Error("Obligación no encontrada");
    if (set.name !== undefined) {
      const clash = tx.select().from(paymentSchedule)
        .where(and(eq(paymentSchedule.active, true), eq(paymentSchedule.name, set.name))).get();
      if (clash && clash.id !== scheduleId) throw new Error("Ya hay otro pago con ese nombre.");
      tx.update(transactions).set({ concept: set.name }).where(eq(transactions.scheduleId, scheduleId)).run();
    }
    if (Object.keys(set).length > 0) tx.update(paymentSchedule).set(set).where(eq(paymentSchedule.id, scheduleId)).run();
    return { ...item, ...set };
  });
}

/** Crea una obligación nueva. Existe desde `fromMonth` (así no aparece como vencida en meses anteriores). */
export function addPayment(input: {
  name: string; amount: number; dayOfMonth: number; category?: string; fromMonth: string; incomeSlot?: number | null;
}) {
  assertIncomePlan(input.incomeSlot ?? null);
  const name = input.name.trim();
  if (!name || name.length > 120) throw new Error("Escribe un nombre (hasta 120 caracteres).");
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error("El monto debe ser mayor a cero.");
  if (!Number.isInteger(input.dayOfMonth) || input.dayOfMonth < 1 || input.dayOfMonth > 31) {
    throw new Error("El día de pago debe estar entre 1 y 31.");
  }
  if (!MONTH_RE.test(input.fromMonth)) throw new Error("Mes inválido");
  return db.transaction((tx) => {
    const clash = tx.select().from(paymentSchedule)
      .where(and(eq(paymentSchedule.active, true), eq(paymentSchedule.name, name))).get();
    if (clash) throw new Error("Ya hay un pago con ese nombre.");
    const cat = input.category
      ? tx.select().from(categories).where(eq(categories.name, input.category)).get()
      : undefined;
    return tx.insert(paymentSchedule).values({
      name, amount: input.amount, dayOfMonth: input.dayOfMonth, categoryId: cat?.id ?? null,
      incomeSlot: input.incomeSlot ?? null,
      startMonth: input.fromMonth, // importKey queda vacío: `db:import` no lo toca
    }).returning().get();
  });
}

/**
 * Quita una obligación "desde `fromMonth`". Si nunca se pagó, se borra del todo; si tiene pagos, se le pone
 * un último mes (el anterior) para que los meses pasados conserven su historial.
 */
export function removePayment(scheduleId: number, fromMonth: string): "borrado" | "terminado" {
  if (!MONTH_RE.test(fromMonth)) throw new Error("Mes inválido");
  return db.transaction((tx) => {
    const item = tx.select().from(paymentSchedule).where(eq(paymentSchedule.id, scheduleId)).get();
    if (!item) throw new Error("Obligación no encontrada");
    const paid = tx.select().from(paymentStatus)
      .where(and(eq(paymentStatus.scheduleId, scheduleId), sql`${paymentStatus.paidAt} is not null`)).all();
    if (paid.length === 0) {
      tx.delete(paymentStatus).where(eq(paymentStatus.scheduleId, scheduleId)).run();
      tx.delete(paymentSchedule).where(eq(paymentSchedule.id, scheduleId)).run();
      return "borrado" as const;
    }
    const blocking = paid.find((p) => p.month >= fromMonth);
    if (blocking) {
      throw new Error(`Ya está pagado en ${blocking.month}. Pulsa "Deshacer" en ese mes antes de quitarlo.`);
    }
    tx.update(paymentSchedule).set({ endMonth: shiftMonth(fromMonth, -1) }).where(eq(paymentSchedule.id, scheduleId)).run();
    return "terminado" as const;
  });
}

/** Deshace "pagado": borra el gasto de ese pago y devuelve el monto al bolsillo. */
export function unmarkPaid(scheduleId: number, month: string): boolean {
  return db.transaction((tx) => {
    const st = tx.select().from(paymentStatus)
      .where(and(eq(paymentStatus.scheduleId, scheduleId), eq(paymentStatus.month, month))).get();
    if (!st?.paidAt) return false;
    const t = st.transactionId
      ? tx.select().from(transactions).where(eq(transactions.id, st.transactionId)).get()
      : undefined;
    if (t) {
      adjustPocket(t.pocketId, t.amount);
      tx.delete(transactions).where(eq(transactions.id, t.id)).run();
    }
    tx.update(paymentStatus).set({ paidAt: null, transactionId: null }).where(eq(paymentStatus.id, st.id)).run();
    return true;
  });
}

export function addExpense(
  input: { concept: string; amount: number; category?: string; date: string; userId?: number },
  source: "web" | "mcp" = "web",
) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error("Monto inválido");
  return db.transaction((tx) => {
    const cat = input.category
      ? tx.select().from(categories).where(eq(categories.name, input.category)).get()
      : undefined;
    const pid = pocketId("Gastos del mes");
    const t = tx.insert(transactions).values({
      type: "gasto", concept: input.concept, amount: input.amount,
      categoryId: cat?.id ?? null, pocketId: pid, date: input.date, source, userId: input.userId ?? null,
    }).returning().get();
    adjustPocket(pid, -input.amount);
    return t;
  });
}

/**
 * Fecha con la que se registra un movimiento que pertenece a `month`: hoy si es el mes actual;
 * si es de otro mes, la fecha propia del movimiento (o el último día del mes si no tiene).
 * Así lo que marcas en un mes nunca se cuenta en otro.
 */
function dateWithinMonth(month: string, own: string | null, today: string): string {
  if (monthOf(today) === month) return today;
  return own ?? `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function applyIncome(
  tx: Tx,
  input: { concept: string; amount: number; date: string; savePercent?: number; extra?: boolean; userId?: number },
  source: "web" | "mcp",
) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error("Monto inválido");
  // El dinero extra (regalos) va completo al presupuesto diario: nunca se aparta para ahorro
  const pct = input.extra ? 0 : Math.min(Math.max(input.savePercent ?? 0, 0), 100);
  const saved = Math.round((input.amount * pct) / 100);
  const spendable = input.amount - saved;
  const t = tx.insert(transactions).values({
    type: "ingreso", concept: input.concept, amount: input.amount, saved, extra: input.extra ? 1 : 0,
    userId: input.userId ?? null,
    pocketId: pocketId("Gastos del mes"), date: input.date, source,
  }).returning().get();
  adjustPocket(pocketId("Gastos del mes"), spendable);
  adjustPocket(pocketId("Ahorro intocable"), saved);
  return { transaction: t, saved, spendable };
}

/** Registra un ingreso recibido y aparta automáticamente savePercent % al ahorro intocable. */
export function addIncome(
  input: { concept: string; amount: number; date: string; savePercent?: number; userId?: number },
  source: "web" | "mcp" = "web",
) {
  return db.transaction((tx) => applyIncome(tx, input, source));
}

/** Dinero extra (regalo, devolución…): suma al presupuesto de gastos diarios, no cuenta como ingreso del mes. */
export function addExtraIncome(
  input: { concept: string; amount: number; date: string; userId?: number },
  source: "web" | "mcp" = "web",
) {
  return db.transaction((tx) => applyIncome(tx, { ...input, extra: true }, source).transaction);
}

// ---------- Ingresos programados (diario / semanal / quincenal / mensual) ----------
const ruleOf = (p: typeof incomeSchedule.$inferSelect): IncomeRule => ({
  frequency: p.frequency,
  dayOfMonth: p.dayOfMonth,
  secondDayOfMonth: p.secondDayOfMonth,
  weekday: p.weekday,
});

/** Tipo de ingreso: lo que elegiste; si nunca elegiste, uno semanal o diario es "para gastos" y el resto sueldo. */
function purposeOf(p: typeof incomeSchedule.$inferSelect): IncomePurpose {
  if (p.purpose === "sueldo" || p.purpose === "gastos") return p.purpose;
  return p.frequency === "semanal" || p.frequency === "diario" ? "gastos" : "sueldo";
}

export function listIncomePlans() {
  return db.select().from(incomeSchedule).where(eq(incomeSchedule.active, true)).all()
    .map((p) => ({ ...p, rule: ruleOf(p), purpose: purposeOf(p) }));
}

export function addIncomePlan(input: {
  name: string; amount: number; frequency: IncomeRule["frequency"];
  dayOfMonth?: number; secondDayOfMonth?: number; weekday?: number; savePercent?: number; purpose?: IncomePurpose;
  reserve?: number | null;
}) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error("Monto inválido");
  return db.insert(incomeSchedule).values({
    name: input.name, amount: input.amount, frequency: input.frequency,
    dayOfMonth: input.dayOfMonth ?? null, secondDayOfMonth: input.secondDayOfMonth ?? null,
    weekday: input.frequency === "semanal" ? (input.weekday ?? 0) : null,
    savePercent: Math.min(Math.max(input.savePercent ?? 0, 0), 100),
    purpose: input.purpose ?? (input.frequency === "semanal" || input.frequency === "diario" ? "gastos" : "sueldo"),
    reserve: input.reserve && input.reserve > 0 ? input.reserve : null,
  }).returning().get();
}

/**
 * Edita un ingreso programado: nombre, monto, % al ahorro y (solo en los mensuales) el día de cobro.
 * Al cambiar el día se reubican los cobros ya marcados, para que no queden como "pendientes" otra vez.
 */
export function updateIncomePlan(
  id: number,
  changes: {
    name?: string; amount?: number; savePercent?: number; dayOfMonth?: number | null; purpose?: IncomePurpose;
    reserve?: number | null;
  },
) {
  const set: Partial<typeof incomeSchedule.$inferInsert> = {};
  if (changes.purpose !== undefined) set.purpose = changes.purpose === "gastos" ? "gastos" : "sueldo";
  if (changes.reserve !== undefined) {
    if (changes.reserve !== null && (!Number.isInteger(changes.reserve) || changes.reserve < 0)) throw new Error("El monto para el mercado no es válido.");
    set.reserve = changes.reserve ? changes.reserve : null;
  }
  if (changes.name !== undefined) {
    const name = changes.name.trim();
    if (!name || name.length > 120) throw new Error("Escribe un nombre (hasta 120 caracteres).");
    set.name = name;
  }
  if (changes.amount !== undefined) {
    if (!Number.isInteger(changes.amount) || changes.amount <= 0) throw new Error("El monto debe ser mayor a cero.");
    set.amount = changes.amount;
  }
  if (changes.savePercent !== undefined) {
    if (!Number.isInteger(changes.savePercent) || changes.savePercent < 0 || changes.savePercent > 100) {
      throw new Error("El porcentaje de ahorro va de 0 a 100.");
    }
    set.savePercent = changes.savePercent;
  }
  return db.transaction((tx) => {
    const plan = tx.select().from(incomeSchedule).where(eq(incomeSchedule.id, id)).get();
    if (!plan) throw new Error("Ingreso no encontrado");
    if (changes.dayOfMonth !== undefined) {
      if (plan.frequency !== "mensual") throw new Error("Solo se puede cambiar el día en los ingresos mensuales.");
      const day = changes.dayOfMonth;
      if (day !== null && (!Number.isInteger(day) || day < 1 || day > 31)) throw new Error("El día debe estar entre 1 y 31.");
      set.dayOfMonth = day;
      for (const r of tx.select().from(incomeReceipts).where(eq(incomeReceipts.scheduleId, id)).all()) {
        const m = r.occurrence.slice(0, 7);
        const key = day ? dueDate(m, day) : `${m}-00`;
        if (key !== r.occurrence) tx.update(incomeReceipts).set({ occurrence: key }).where(eq(incomeReceipts.id, r.id)).run();
      }
    }
    if (Object.keys(set).length > 0) tx.update(incomeSchedule).set(set).where(eq(incomeSchedule.id, id)).run();
    return { ...plan, ...set };
  });
}

/** Se desactiva en vez de borrar: conserva el historial de lo ya recibido. */
export function deactivateIncomePlan(id: number) {
  db.update(incomeSchedule).set({ active: false }).where(eq(incomeSchedule.id, id)).run();
}

/** Total esperado del mes: monto por pago × cantidad de pagos que caen en ese mes. */
export function expectedIncome(month: string, today: string): number {
  if (isBeforeStart(month, today)) return 0; // antes de la fecha de inicio no se espera nada
  return listIncomePlans().reduce((a, p) => a + p.amount * incomeOccurrences(p.rule, month).length, 0);
}

export function getIncomePlan(month: string, today: string) {
  const plans = isBeforeStart(month, today) ? [] : listIncomePlans();
  const got = new Set(
    db.select().from(incomeReceipts).where(like(incomeReceipts.occurrence, `${month}-%`)).all()
      .map((r) => `${r.scheduleId}|${r.occurrence}`),
  );
  const real = new Map(
    db.select({ sid: incomeReceipts.scheduleId, occ: incomeReceipts.occurrence, tid: incomeReceipts.transactionId, xid: incomeReceipts.extraTransactionId })
      .from(incomeReceipts).where(like(incomeReceipts.occurrence, `${month}-%`)).all()
      .map((r) => {
        const amt = (id: number | null) => (id == null ? 0 : db.select().from(transactions).where(eq(transactions.id, id)).get()?.amount ?? 0);
        return [`${r.sid}|${r.occ}`, { income: amt(r.tid), extra: amt(r.xid), skipped: r.tid == null }] as const;
      }),
  );
  return plans
    .flatMap((p) =>
      incomeOccurrences(p.rule, month).map((o) => {
        const received = got.has(`${p.id}|${o.key}`);
        const actual = real.get(`${p.id}|${o.key}`);
        const late = !received && (o.date ? o.date < today : month < monthOf(today));
        const status: IncomeStatus = received ? "recibido" : late ? "atrasado" : "pendiente";
        // amount = lo programado; receivedAmount = lo que realmente llegó (sueldo + extra) una vez recibido
        return {
          scheduleId: p.id, name: p.name, amount: p.amount, savePercent: p.savePercent, key: o.key, date: o.date, status,
          purpose: p.purpose as IncomePurpose, reserve: p.reserve ?? null,
          receivedAmount: actual ? actual.income + actual.extra : null,
          skipped: actual?.skipped ?? false, // "No llegó esta vez": cuenta como 0 y el mes descuenta lo esperado
          extra: actual?.extra ?? 0,
          shortfall: actual && actual.income < p.amount ? p.amount - actual.income : 0,
        };
      }),
    )
    .sort((a, b) => (a.date ?? `${month}-99`).localeCompare(b.date ?? `${month}-99`) || a.name.localeCompare(b.name));
}

/**
 * Reparte los pagos obligatorios entre los sueldos del mes: cada pago se paga con el último sueldo que
 * llega en su fecha o antes (si vence antes del primer sueldo, con el primero). Así se ve, por sueldo,
 * qué paga y cuánto queda libre. Con más de 8 ingresos en el mes (p. ej. diarios) no se separa.
 */
export function getIncomeBuckets(month: string, today: string) {
  // Solo sueldos: el ingreso extra para gastos de la semana tiene su propia tarjeta (getWeeklyIncomes)
  const rows = getIncomePlan(month, today).filter((r) => r.purpose === "sueldo");
  if (rows.length === 0 || rows.length > 8) return [];
  const payments = getPayments(month, today);
  const at = (r: { date: string | null }) => r.date ?? `${month}-01`;
  const buckets = rows.map((r) => ({
    ...r,
    planned: r.amount, // lo programado; `amount` pasa a ser lo que de verdad cuenta como sueldo
    amount: r.receivedAmount != null ? r.receivedAmount - r.extra : r.amount,
    payments: [] as typeof payments,
    obligations: 0,
    paidObligations: 0,
    free: 0,
  }));
  for (const p of payments) {
    // Si elegiste con qué sueldo se paga y ese sueldo existe este mes, manda tu elección; si no, la fecha
    let idx = 0;
    const mine = p.incomeSlot != null ? buckets.map((b, i) => ({ b, i })).filter((x) => x.b.scheduleId === p.incomeSlot) : [];
    if (mine.length > 0) {
      // De ese ingreso, el último cobro de la fecha del pago o antes (si no hay, el primero)
      idx = (mine.filter((x) => at(x.b) <= p.due).at(-1) ?? mine[0]).i;
    } else {
      buckets.forEach((b, i) => { if (at(b) <= p.due) idx = i; });
    }
    buckets[idx].payments.push(p);
  }
  for (const b of buckets) {
    b.obligations = b.payments.reduce((a, p) => a + p.effectiveAmount, 0);
    b.paidObligations = b.payments.filter((p) => p.status === "pagado").reduce((a, p) => a + p.effectiveAmount, 0);
    b.free = b.amount - b.obligations;
  }
  return buckets;
}

const addDaysISO = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Ingresos extra para los gastos de la semana (p. ej. los 200.000 de cada domingo para el mercado). No son sueldo:
 * cada uno cubre los 7 días desde que llega, y se ve cuánto de eso ya se gastó y cuánto queda.
 */
export function getWeeklyIncomes(month: string, today: string) {
  return getIncomePlan(month, today)
    .filter((r) => r.purpose === "gastos" && r.date)
    .map((r) => {
      const start = r.date as string;
      const end = addDaysISO(start, 6);
      const spent = db.select({ t: sql<number>`coalesce(sum(${transactions.amount}),0)` }).from(transactions)
        .where(and(eq(transactions.type, "gasto"), isNull(transactions.scheduleId), gte(transactions.date, start), lte(transactions.date, end)))
        .get()?.t ?? 0;
      const got = r.receivedAmount ?? r.amount;
      // Con "para el mercado" definido: separado = lo del mercado y libre = lo que llegó menos eso
      const reserve = r.reserve != null ? Math.min(r.reserve, Math.max(got, 0)) : null;
      return {
        ...r, start, end, spent, got, left: got - spent, reserve, free: reserve != null ? got - reserve : null,
        active: today >= start && today <= end, future: start > today,
      };
    });
}

/** Marca una ocurrencia esperada como recibida: crea el ingreso y aparta el % de ahorro. Idempotente. */
export function markIncomeReceived(
  scheduleId: number, key: string, receivedOn: string, source: "web" | "mcp" = "web",
  amount?: number, // monto realmente recibido; si falta, el programado
  userId?: number, // quién lo registra (null = asistente MCP)
) {
  if (amount !== undefined && (!Number.isInteger(amount) || amount <= 0)) throw new Error("Monto inválido");
  return db.transaction((tx) => {
    const plan = tx.select().from(incomeSchedule).where(eq(incomeSchedule.id, scheduleId)).get();
    if (!plan) throw new Error("Ingreso no encontrado");
    if (!incomeOccurrences(ruleOf(plan), key.slice(0, 7)).some((o) => o.key === key)) {
      throw new Error("Esa fecha no corresponde a este ingreso");
    }
    const existing = tx.select().from(incomeReceipts)
      .where(and(eq(incomeReceipts.scheduleId, scheduleId), eq(incomeReceipts.occurrence, key))).get();
    if (existing) return { alreadyReceived: true as const };

    // El ingreso pertenece al mes de la ocurrencia que se marca, aunque se marque en otro momento
    const date = dateWithinMonth(key.slice(0, 7), key.endsWith("-00") ? null : key, receivedOn);
    // Llegó más de lo programado: lo programado es el sueldo y el resto es dinero extra (suma a lo libre,
    // sin apartar ahorro). Llegó menos: se registra lo recibido y el mes cuenta con esa diferencia de menos.
    const got = amount ?? plan.amount;
    const r = applyIncome(tx, { concept: plan.name, amount: Math.min(got, plan.amount), date, savePercent: plan.savePercent, userId }, source);
    const extra = got > plan.amount
      ? applyIncome(tx, { concept: `${plan.name} (extra)`, amount: got - plan.amount, date, extra: true, userId }, source)
      : null;
    tx.insert(incomeReceipts).values({
      scheduleId, occurrence: key, transactionId: r.transaction.id, extraTransactionId: extra?.transaction.id ?? null,
    }).run();
    return { alreadyReceived: false as const, saved: r.saved, extra: extra?.transaction.amount ?? 0 };
  });
}

/** Revierte un ingreso: quita del bolsillo lo gastable y lo apartado al ahorro. */
function reverseIncome(t: typeof transactions.$inferSelect) {
  adjustPocket(pocketId("Gastos del mes"), -(t.amount - t.saved));
  adjustPocket(pocketId("Ahorro intocable"), -t.saved);
}

/** Deshace "recibido": borra el ingreso de esa ocurrencia y revierte bolsillos y ahorro. */
export function unmarkIncomeReceived(scheduleId: number, key: string): boolean {
  return db.transaction((tx) => {
    const r = tx.select().from(incomeReceipts)
      .where(and(eq(incomeReceipts.scheduleId, scheduleId), eq(incomeReceipts.occurrence, key))).get();
    if (!r) return false;
    const t = r.transactionId
      ? tx.select().from(transactions).where(eq(transactions.id, r.transactionId)).get()
      : undefined;
    if (t) {
      reverseIncome(t);
      tx.delete(transactions).where(eq(transactions.id, t.id)).run();
    }
    const x = r.extraTransactionId
      ? tx.select().from(transactions).where(eq(transactions.id, r.extraTransactionId)).get()
      : undefined;
    if (x) {
      reverseIncome(x);
      tx.delete(transactions).where(eq(transactions.id, x.id)).run();
    }
    tx.delete(incomeReceipts).where(eq(incomeReceipts.id, r.id)).run();
    return true;
  });
}

/** Corrige el monto realmente recibido de una ocurrencia ya marcada (conserva su fecha y quién la registró). */
export function updateIncomeReceived(scheduleId: number, key: string, amount: number, source: "web" | "mcp" = "web"): boolean {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error("Monto inválido");
  return db.transaction(() => {
    const r = db.select().from(incomeReceipts)
      .where(and(eq(incomeReceipts.scheduleId, scheduleId), eq(incomeReceipts.occurrence, key))).get();
    if (!r) return false;
    const t = r.transactionId ? db.select().from(transactions).where(eq(transactions.id, r.transactionId)).get() : undefined;
    // Si estaba marcado "no llegó" no hay movimiento: se usa la fecha esperada (o hoy si no tiene día fijo)
    const date = t?.date ?? (key.endsWith("-00") ? toISO(new Date()) : key);
    unmarkIncomeReceived(scheduleId, key);
    markIncomeReceived(scheduleId, key, date, source, amount, t?.userId ?? undefined);
    return true;
  });
}

/** "No llegó esta vez": la ocurrencia queda cerrada en 0 (no cuenta como pendiente ni como atrasada). Idempotente. */
export function skipIncomeOccurrence(scheduleId: number, key: string) {
  return db.transaction((tx) => {
    const plan = tx.select().from(incomeSchedule).where(eq(incomeSchedule.id, scheduleId)).get();
    if (!plan) throw new Error("Ingreso no encontrado");
    if (!incomeOccurrences(ruleOf(plan), key.slice(0, 7)).some((o) => o.key === key)) {
      throw new Error("Esa fecha no corresponde a este ingreso");
    }
    const existing = tx.select().from(incomeReceipts)
      .where(and(eq(incomeReceipts.scheduleId, scheduleId), eq(incomeReceipts.occurrence, key))).get();
    if (existing) return { alreadyClosed: true as const };
    tx.insert(incomeReceipts).values({ scheduleId, occurrence: key, transactionId: null }).run();
    return { alreadyClosed: false as const };
  });
}

/** Ingresos recibidos del mes (sin dinero extra). `linked` = vienen de marcar un pago esperado. */
export function getIncomeEntries(month: string) {
  return db
    .select({
      id: transactions.id, concept: transactions.concept, amount: transactions.amount,
      saved: transactions.saved, date: transactions.date, receiptId: incomeReceipts.id,
      userName: users.name, source: transactions.source,
    })
    .from(transactions)
    .leftJoin(incomeReceipts, eq(incomeReceipts.transactionId, transactions.id))
    .leftJoin(users, eq(users.id, transactions.userId))
    .where(and(eq(transactions.type, "ingreso"), eq(transactions.extra, 0), like(transactions.date, `${month}-%`)))
    .orderBy(sql`${transactions.date} asc`, sql`${transactions.id} asc`)
    .all()
    .map(({ receiptId, userName, source, ...r }) => ({ ...r, linked: receiptId != null, by: whoLabel(userName, source) }));
}

/** Borra un ingreso registrado a mano (nunca uno marcado desde Pagos esperados: ese se deshace). */
export function deleteIncomeEntry(id: number): boolean {
  return db.transaction((tx) => {
    const t = tx.select().from(transactions)
      .where(and(eq(transactions.id, id), eq(transactions.type, "ingreso"), eq(transactions.extra, 0))).get();
    if (!t) return false;
    if (tx.select().from(incomeReceipts).where(eq(incomeReceipts.transactionId, id)).get()) return false;
    reverseIncome(t);
    tx.delete(transactions).where(eq(transactions.id, id)).run();
    return true;
  });
}

// ---------- Gastos diarios (los que NO son pagos obligatorios) ----------
export function getDailyExpenses(month: string) {
  return db
    .select({
      id: transactions.id, concept: transactions.concept, amount: transactions.amount,
      date: transactions.date, category: categories.name, color: categories.color, source: transactions.source,
    })
    .from(transactions)
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(and(eq(transactions.type, "gasto"), isNull(transactions.scheduleId), like(transactions.date, `${month}-%`)))
    .orderBy(sql`${transactions.date} desc`, sql`${transactions.id} desc`)
    .all();
}

export type DailyEntry = {
  id: number; kind: "gasto" | "extra"; concept: string; amount: number; date: string;
  category: string | null; color: string | null; icon: string | null;
  /** Quién lo registró: nombre del usuario; "Asistente" si vino del MCP; null si es anterior a los usuarios. */
  by: string | null;
};

/** Texto de "quién" para un movimiento: el usuario, o el asistente si vino por MCP. */
export const whoLabel = (userName: string | null, source: string): string | null =>
  userName ?? (source === "mcp" ? "Asistente" : null);

/** Movimientos del día a día: gastos diarios y dinero extra recibido (más recientes primero). */
export function getDailyEntries(month: string): DailyEntry[] {
  return db
    .select({
      id: transactions.id, type: transactions.type, concept: transactions.concept, amount: transactions.amount,
      date: transactions.date, category: categories.name, color: categories.color, icon: categories.icon,
      userName: users.name, source: transactions.source,
    })
    .from(transactions)
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .leftJoin(users, eq(users.id, transactions.userId))
    .where(and(
      like(transactions.date, `${month}-%`),
      or(
        and(eq(transactions.type, "gasto"), isNull(transactions.scheduleId)),
        and(eq(transactions.type, "ingreso"), eq(transactions.extra, 1)),
      ),
    ))
    .orderBy(sql`${transactions.date} desc`, sql`${transactions.id} desc`)
    .all()
    .map(({ type, userName, source, ...r }) => ({
      ...r, by: whoLabel(userName, source), kind: type === "gasto" ? ("gasto" as const) : ("extra" as const),
    }));
}

/** Corrige el monto (y opcionalmente el concepto) de un gasto diario o de un dinero extra ya registrado. */
export function updateDailyEntry(id: number, changes: { amount?: number; concept?: string }): boolean {
  if (changes.amount !== undefined && (!Number.isInteger(changes.amount) || changes.amount <= 0)) throw new Error("Monto inválido");
  const concept = changes.concept?.trim();
  if (concept !== undefined && (!concept || concept.length > 120)) throw new Error("Escribe un concepto (hasta 120 caracteres).");
  return db.transaction((tx) => {
    const t = tx.select().from(transactions)
      .where(and(
        eq(transactions.id, id),
        or(and(eq(transactions.type, "gasto"), isNull(transactions.scheduleId)), and(eq(transactions.type, "ingreso"), eq(transactions.extra, 1))),
      )).get();
    if (!t) return false;
    const amount = changes.amount ?? t.amount;
    // Gasto: más monto = menos en el bolsillo. Dinero extra: más monto = más en el bolsillo.
    adjustPocket(t.pocketId, (t.type === "gasto" ? -1 : 1) * (amount - t.amount));
    tx.update(transactions).set({ amount, ...(concept !== undefined ? { concept } : {}) }).where(eq(transactions.id, id)).run();
    return true;
  });
}

/** Corrige cuánto se pagó realmente de un pago ya marcado como pagado. */
export function updatePaidPayment(scheduleId: number, month: string, amount: number): boolean {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error("Monto inválido");
  return db.transaction((tx) => {
    const st = tx.select().from(paymentStatus)
      .where(and(eq(paymentStatus.scheduleId, scheduleId), eq(paymentStatus.month, month))).get();
    const t = st?.paidAt && st.transactionId
      ? tx.select().from(transactions).where(eq(transactions.id, st.transactionId)).get()
      : undefined;
    if (!t) return false;
    adjustPocket(t.pocketId, -(amount - t.amount));
    tx.update(transactions).set({ amount }).where(eq(transactions.id, t.id)).run();
    return true;
  });
}

/** Corrige el monto de un ingreso anotado a mano (los de "Pagos esperados" se corrigen con updateIncomeReceived). */
export function updateIncomeEntry(id: number, amount: number): boolean {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error("Monto inválido");
  return db.transaction((tx) => {
    const t = tx.select().from(transactions)
      .where(and(eq(transactions.id, id), eq(transactions.type, "ingreso"), eq(transactions.extra, 0))).get();
    if (!t) return false;
    if (tx.select().from(incomeReceipts).where(eq(incomeReceipts.transactionId, id)).get()) return false;
    // Se conserva el mismo % que se había apartado al ahorro
    const saved = t.amount > 0 ? Math.round((amount * t.saved) / t.amount) : 0;
    reverseIncome(t);
    adjustPocket(pocketId("Gastos del mes"), amount - saved);
    adjustPocket(pocketId("Ahorro intocable"), saved);
    tx.update(transactions).set({ amount, saved }).where(eq(transactions.id, id)).run();
    return true;
  });
}

/** Corrige el monto de un ahorro ya guardado. */
export function updateSavingsDeposit(id: number, amount: number): boolean {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error("Monto inválido");
  return db.transaction((tx) => {
    const row = tx.select().from(savingsDeposits).where(eq(savingsDeposits.id, id)).get();
    if (!row) return false;
    adjustPocket(pocketId("Gastos del mes"), -(amount - row.amount));
    adjustPocket(pocketId("Ahorro intocable"), amount - row.amount);
    tx.update(savingsDeposits).set({ amount }).where(eq(savingsDeposits.id, id)).run();
    return true;
  });
}

/** Cambia la meta de ahorro del año (mensual y anual). */
export function setSavingsGoal(year: number, monthlyTarget: number, yearlyTarget: number) {
  if (!Number.isInteger(year) || year < 2000 || year > 2200) throw new Error("Año inválido");
  for (const v of [monthlyTarget, yearlyTarget]) {
    if (!Number.isInteger(v) || v < 0 || v > 100_000_000_000) throw new Error("La meta debe ser un monto válido.");
  }
  const cur = db.select().from(savingsGoals).where(eq(savingsGoals.year, year)).get();
  if (cur) db.update(savingsGoals).set({ monthlyTarget, yearlyTarget }).where(eq(savingsGoals.id, cur.id)).run();
  else db.insert(savingsGoals).values({ name: "Reto de ahorro", monthlyTarget, yearlyTarget, year }).run();
}

/** Borra un gasto diario o un dinero extra (nunca un pago obligatorio ni un ingreso planeado) y ajusta el bolsillo. */
export function deleteExpense(id: number): boolean {
  return db.transaction((tx) => {
    const t = tx.select().from(transactions)
      .where(and(
        eq(transactions.id, id),
        or(
          and(eq(transactions.type, "gasto"), isNull(transactions.scheduleId)),
          and(eq(transactions.type, "ingreso"), eq(transactions.extra, 1)),
        ),
      )).get();
    if (!t) return false;
    adjustPocket(t.pocketId, t.type === "gasto" ? t.amount : -t.amount);
    tx.delete(transactions).where(eq(transactions.id, id)).run();
    return true;
  });
}

export type LedgerDay = {
  date: string;
  freeAtStart: number; // lo libre del mes al empezar este día (ingresos − pagos − lo ya gastado + dinero extra)
  daysLeft: number; // días que quedaban, contando este
  allowance: number; // lo que te tocaba gastar este día = freeAtStart / daysLeft
  spent: number;
  received: number; // dinero extra recibido (ya está dentro de freeAtStart)
  balance: number; // lo que podías gastar al cierre del día = allowance − spent
  entries: DailyEntry[];
};

/**
 * Libro diario: cada día se reparte lo LIBRE del mes entre los días que quedan (contando ese día).
 * Libre = ingresos − pagos obligatorios (sin descontar el ahorro) − gastos ya hechos + dinero extra.
 * Lo que no gastas hoy queda libre y se reparte entre los días restantes (sube el de mañana); lo que te
 * pasas lo baja. Solo hay filas hasta hoy (mes actual), todos los días (mes pasado) o ninguna (mes futuro).
 */
function buildLedger(month: string, today: string, budget: number): LedgerDay[] {
  const dim = daysInMonth(month);
  const cur = monthOf(today);
  const lastDay = month < cur ? dim : month === cur ? Number(today.slice(8)) : 0;
  const entries = getDailyEntries(month);

  const days: LedgerDay[] = [];
  let spentBefore = 0;
  let extraThrough = 0;
  for (let d = 1; d <= lastDay; d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    const dayEntries = entries.filter((e) => e.date === date);
    const spent = dayEntries.filter((e) => e.kind === "gasto").reduce((a, e) => a + e.amount, 0);
    const received = dayEntries.filter((e) => e.kind === "extra").reduce((a, e) => a + e.amount, 0);
    extraThrough += received;
    const freeAtStart = budget + extraThrough - spentBefore;
    const daysLeft = dim - d + 1;
    const allowance = Math.round(freeAtStart / daysLeft);
    days.push({ date, freeAtStart, daysLeft, allowance, spent, received, balance: allowance - spent, entries: dayEntries });
    spentBefore += spent;
  }
  return days;
}

export function getDailyLedger(month: string, today: string): LedgerDay[] {
  const s = getSummary(month, today);
  return buildLedger(month, today, s.incomeBase - s.obligationsTotal - depositedIn(month));
}

/**
 * Lo libre del mes = ingresos − pagos obligatorios (SIN descontar la meta de ahorro) + dinero extra − gastos diarios.
 * `availableToday` = lo libre dividido entre los días que quedan (contando hoy), menos lo ya gastado hoy.
 * Se recalcula solo al pagar, recibir dinero, registrar gastos o dinero extra.
 */
export function getBudget(month: string, today: string) {
  const s = getSummary(month, today);
  const goal = getSavingsGoal(month);
  const beforeStart = isBeforeStart(month, today);
  // Lo que ya guardaste como ahorro deja de estar libre (la META de ahorro, en cambio, no se descuenta)
  const deposited = depositedIn(month);
  const budget = beforeStart ? 0 : s.incomeBase - s.obligationsTotal - deposited;
  const ledger = buildLedger(month, today, budget);
  const last = ledger.at(-1);

  const cur = monthOf(today);
  const dim = daysInMonth(month);
  const elapsed = ledger.length;
  const daysLeft = month < cur ? 0 : month === cur ? dim - elapsed + 1 : dim; // hoy cuenta
  const spent = s.dailyExpenses;
  const extra = s.extraReceived;
  const pool = budget + extra; // lo libre del mes antes de gastar
  const remaining = pool - spent; // lo libre que queda

  return {
    month, beforeStart, budget, extra, pool, spent, remaining,
    usedPct: pool > 0 ? spent / pool : spent > 0 ? 1 : 0,
    elapsedPct: elapsed / dim,
    daysLeft,
    // Promedio por día de lo que queda libre (mes actual) o del mes entero (futuro/pasado)
    dailyAllowance: month === cur && daysLeft > 0 ? Math.round(remaining / daysLeft) : budget > 0 ? Math.round(budget / dim) : 0,
    availableToday: last?.balance ?? 0,
    todayAllowance: last?.allowance ?? 0,
    freeAtStartOfToday: last?.freeAtStart ?? 0,
    averagePerDay: elapsed > 0 ? Math.round(spent / elapsed) : 0,
    overspent: remaining < 0, // ya gastaste más de lo libre del mes
    // Insumos del cálculo, para mostrarlos (la meta de ahorro NO se resta)
    incomeBase: s.incomeBase, obligationsTotal: s.obligationsTotal, savingsTarget: goal.monthlyTarget,
    savedDeposits: beforeStart ? 0 : deposited,
  };
}

// ---------- Resumen y meta ----------
export function getSummary(month: string, today: string) {
  const sums = db
    .select({ type: transactions.type, total: sql<number>`coalesce(sum(${transactions.amount}),0)` })
    // El dinero extra (regalos) queda fuera: no es ingreso del mes, solo suma al presupuesto diario
    .from(transactions).where(and(like(transactions.date, `${month}-%`), eq(transactions.extra, 0)))
    .groupBy(transactions.type).all();
  const extraReceived =
    db.select({ t: sql<number>`coalesce(sum(${transactions.amount}),0)` }).from(transactions)
      .where(and(eq(transactions.type, "ingreso"), eq(transactions.extra, 1), like(transactions.date, `${month}-%`)))
      .get()?.t ?? 0;
  const income = sums.find((s) => s.type === "ingreso")?.total ?? 0; // recibido
  const expenses = sums.find((s) => s.type === "gasto")?.total ?? 0; // pagos + gastos diarios
  const dailyExpenses =
    db.select({ t: sql<number>`coalesce(sum(${transactions.amount}),0)` }).from(transactions)
      .where(and(eq(transactions.type, "gasto"), isNull(transactions.scheduleId), like(transactions.date, `${month}-%`)))
      .get()?.t ?? 0;
  const payments = getPayments(month, today);
  const pendingObligations = payments.filter((p) => p.status !== "pagado").reduce((a, p) => a + p.amount, 0);
  // Pagos de obligaciones hechos este mes que ya no están en la lista (p. ej. de una obligación desactivada):
  // el dinero igual salió, así que cuenta como pagado.
  const listedPaid = payments.filter((p) => p.status === "pagado").reduce((a, p) => a + p.effectiveAmount, 0);
  const hiddenPaid = Math.max(0, expenses - dailyExpenses - listedPaid);
  const obligationsTotal = payments.reduce((a, p) => a + p.effectiveAmount, 0) + hiddenPaid; // pagado real + pendiente programado
  const deposited = depositedIn(month); // lo que ya guardaste como ahorro deja de estar libre

  // Si hay ingresos programados se usa lo esperado; si lo recibido es mayor, manda lo recibido.
  // Un ingreso que llegó por debajo de lo programado (p. ej. 150.000 en vez de 200.000) resta esa diferencia.
  const expected = expectedIncome(month, today);
  const shortfall = isBeforeStart(month, today) ? 0 : getIncomePlan(month, today).reduce((a, r) => a + r.shortfall, 0);
  const incomeBase = Math.max(income, expected - shortfall);
  // Lo realmente libre: sin lo ya gastado, sin lo que falta pagar y sin lo que ya guardaste como ahorro
  const margin = incomeBase + extraReceived - expenses - pendingObligations - deposited;

  return {
    month, income, extraReceived, expectedIncome: expected, incomeBase,
    expenses, dailyExpenses, paidObligations: expenses - dailyExpenses,
    obligationsTotal, pendingObligations, hiddenPaid, deposited,
    // Parte del ingreso que no se gastó (libre + ahorrado)
    savingsRate: incomeBase > 0 ? (margin + deposited) / incomeBase : 0,
    margin,
  };
}

export function getExpensesByCategory(month: string) {
  return db
    .select({
      category: sql<string>`coalesce(${categories.name}, 'Sin categoría')`,
      color: sql<string>`coalesce(${categories.color}, '#94a3b8')`,
      icon: categories.icon,
      budget: categories.budget,
      total: sql<number>`sum(${transactions.amount})`,
    })
    .from(transactions)
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(and(eq(transactions.type, "gasto"), like(transactions.date, `${month}-%`)))
    .groupBy(categories.id).all();
}

/** Apartado automáticamente de ingresos con "% al ahorro" (prefijo = "YYYY" o "YYYY-MM"). */
function savedFromIncomeIn(prefix: string): number {
  return (
    db.select({ t: sql<number>`coalesce(sum(${transactions.saved}),0)` })
      .from(transactions).where(like(transactions.date, `${prefix}-%`)).get()?.t ?? 0
  );
}

/** Ahorros que registraste a mano (fecha + monto) en el mes o año. */
export function depositedIn(prefix: string): number {
  return (
    db.select({ t: sql<number>`coalesce(sum(${savingsDeposits.amount}),0)` })
      .from(savingsDeposits).where(like(savingsDeposits.date, `${prefix}-%`)).get()?.t ?? 0
  );
}

export type SavingsDeposit = {
  id: number; date: string; amount: number; note: string | null; by: string | null;
};

/** Ahorros guardados en un mes, el más reciente primero. */
export function listSavingsDeposits(month: string): SavingsDeposit[] {
  return db
    .select({
      id: savingsDeposits.id, date: savingsDeposits.date, amount: savingsDeposits.amount,
      note: savingsDeposits.note, userName: users.name,
    })
    .from(savingsDeposits)
    .leftJoin(users, eq(users.id, savingsDeposits.userId))
    .where(like(savingsDeposits.date, `${month}-%`))
    .orderBy(sql`${savingsDeposits.date} desc`, sql`${savingsDeposits.id} desc`)
    .all()
    .map(({ userName, ...r }) => ({ ...r, by: userName ?? "Asistente" }));
}

/**
 * Registra que guardaste un ahorro: cuándo (`date`) y cuánto. Cuenta para la meta del mes de esa fecha.
 * Mueve el dinero del bolsillo "Gastos del mes" al "Ahorro intocable".
 */
export function addSavingsDeposit(
  input: { amount: number; date: string; note?: string; userId?: number },
  today: string,
) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error("Monto inválido");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error("Fecha inválida");
  if (input.date > today) throw new Error("La fecha no puede ser futura: registra lo que ya guardaste.");
  if (isBeforeStart(monthOf(input.date), today)) {
    throw new Error("Esa fecha es anterior a tu fecha de inicio: no se llevan ahorros en ese mes.");
  }
  return db.transaction((tx) => {
    const row = tx.insert(savingsDeposits).values({
      date: input.date, amount: input.amount, note: input.note?.trim() || null, userId: input.userId ?? null,
    }).returning().get();
    adjustPocket(pocketId("Gastos del mes"), -input.amount);
    adjustPocket(pocketId("Ahorro intocable"), input.amount);
    return row;
  });
}

export function deleteSavingsDeposit(id: number): boolean {
  return db.transaction((tx) => {
    const row = tx.select().from(savingsDeposits).where(eq(savingsDeposits.id, id)).get();
    if (!row) return false;
    adjustPocket(pocketId("Gastos del mes"), row.amount);
    adjustPocket(pocketId("Ahorro intocable"), -row.amount);
    tx.delete(savingsDeposits).where(eq(savingsDeposits.id, id)).run();
    return true;
  });
}

/**
 * Meta de ahorro. `saved` = lo ahorrado en el mes (lo que registras a mano + lo apartado de ingresos con %);
 * `yearSaved` lo del año. `remaining` es lo que falta para la meta del mes.
 */
export function getSavingsGoal(month: string) {
  const year = Number(month.slice(0, 4));
  const goal = db.select().from(savingsGoals).where(eq(savingsGoals.year, year)).get();
  const deposited = depositedIn(month);
  const fromIncome = savedFromIncomeIn(month);
  const saved = deposited + fromIncome;
  const yearSaved = depositedIn(String(year)) + savedFromIncomeIn(String(year));
  const monthly = goal?.monthlyTarget ?? 0;
  const yearly = goal?.yearlyTarget ?? 0;
  return {
    saved, deposited, fromIncome, yearSaved, monthlyTarget: monthly, yearlyTarget: yearly,
    remaining: Math.max(monthly - saved, 0),
    monthlyProgress: monthly ? Math.min(saved / monthly, 1) : 0,
    yearlyProgress: yearly ? Math.min(yearSaved / yearly, 1) : 0,
    medal: medalFor(saved, monthly),
  };
}

export type ExportRow = {
  date: string; kind: "Ingreso" | "Gasto" | "Pago obligatorio" | "Dinero extra" | "Ahorro";
  concept: string; category: string; amount: number; by: string;
};

/** Todos los movimientos (y ahorros guardados) de un año ("YYYY") o un mes ("YYYY-MM"), por fecha. */
export function exportMovements(prefix: string): ExportRow[] {
  const tx = db
    .select({
      date: transactions.date, type: transactions.type, extra: transactions.extra, concept: transactions.concept,
      amount: transactions.amount, scheduleId: transactions.scheduleId, category: categories.name,
      userName: users.name, source: transactions.source,
    })
    .from(transactions)
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .leftJoin(users, eq(users.id, transactions.userId))
    .where(like(transactions.date, `${prefix}-%`))
    .all()
    .map((r): ExportRow => ({
      date: r.date,
      kind: r.type === "ingreso" ? (r.extra ? "Dinero extra" : "Ingreso") : r.scheduleId != null ? "Pago obligatorio" : "Gasto",
      concept: r.concept, category: r.category ?? "", amount: r.amount, by: whoLabel(r.userName, r.source) ?? "",
    }));
  const savings = listSavingsDepositsByPrefix(prefix).map((d): ExportRow => ({
    date: d.date, kind: "Ahorro", concept: d.note || "Ahorro", category: "", amount: d.amount, by: d.by ?? "",
  }));
  return [...tx, ...savings].sort((a, b) => a.date.localeCompare(b.date));
}

function listSavingsDepositsByPrefix(prefix: string): SavingsDeposit[] {
  return db
    .select({
      id: savingsDeposits.id, date: savingsDeposits.date, amount: savingsDeposits.amount,
      note: savingsDeposits.note, userName: users.name,
    })
    .from(savingsDeposits)
    .leftJoin(users, eq(users.id, savingsDeposits.userId))
    .where(like(savingsDeposits.date, `${prefix}-%`))
    .all()
    .map(({ userName, ...r }) => ({ ...r, by: userName ?? "Asistente" }));
}

/** Acepta "YYYY-MM"; cualquier otra cosa cae en el mes de hoy. */
export function parseMonth(raw: string | string[] | undefined, today: string): string {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : monthOf(today);
}

/** Resumen de los 12 meses de un año. */
export function getYearOverview(year: number, today: string) {
  const start = getStartMonth(today);
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, "0")}`;
    const payments = getPayments(month, today);
    const sum = (f: (p: (typeof payments)[number]) => boolean) =>
      payments.filter(f).reduce((a, p) => a + p.effectiveAmount, 0);
    const s = getSummary(month, today);
    const g = getSavingsGoal(month);
    return {
      month,
      beforeStart: month < start,
      obligations: sum(() => true),
      paid: sum((p) => p.status === "pagado"),
      urgentCount: payments.filter((p) => p.status === "urgente").length,
      income: s.income, expenses: s.expenses,
      saved: g.saved, target: g.monthlyTarget, medal: g.medal,
    };
  });
}

/** Categorías con tope mensual: cuánto llevas gastado en el mes y qué parte del tope es. */
export function getCategoryBudgets(month: string) {
  const spentBy = new Map(getExpensesByCategory(month).map((x) => [x.category, x.total]));
  return listCategories()
    .filter((c) => c.budget && c.budget > 0)
    .map((c) => {
      const spent = spentBy.get(c.name) ?? 0;
      const budget = c.budget as number;
      return { id: c.id, name: c.name, color: c.color, icon: c.icon, budget, spent, pct: spent / budget };
    })
    .sort((a, b) => b.pct - a.pct);
}
export function listCategories() {
  return db.select().from(categories).all();
}

// ---------- Categorías propias ----------
const COLOR_RE = /^#[0-9a-f]{6}$/i;

function cleanCategoryName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("Escribe un nombre para la categoría");
  if (name.length > 40) throw new Error("El nombre es muy largo (máximo 40 letras)");
  return name;
}
function assertFreeName(name: string, exceptId?: number) {
  const clash = db.select().from(categories).all()
    .find((c) => c.id !== exceptId && c.name.toLocaleLowerCase("es") === name.toLocaleLowerCase("es"));
  if (clash) throw new Error(`Ya existe una categoría llamada "${clash.name}"`);
}

/** Categorías con cuántos gastos y cuántos pagos programados las usan. */
export function listCategoriesWithUsage() {
  const spent = new Map(
    db.select({ id: transactions.categoryId, n: sql<number>`count(*)` }).from(transactions)
      .where(sql`${transactions.categoryId} is not null`).groupBy(transactions.categoryId).all()
      .map((r) => [r.id, r.n]),
  );
  const planned = new Map(
    db.select({ id: paymentSchedule.categoryId, n: sql<number>`count(*)` }).from(paymentSchedule)
      .where(sql`${paymentSchedule.categoryId} is not null`).groupBy(paymentSchedule.categoryId).all()
      .map((r) => [r.id, r.n]),
  );
  return db.select().from(categories).all()
    .map((c) => ({ ...c, expenses: spent.get(c.id) ?? 0, payments: planned.get(c.id) ?? 0 }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

function cleanIcon(raw: string | null | undefined): string | null {
  const icon = (raw ?? "").trim();
  if (!icon) return null;
  if ([...icon].length > 4) throw new Error("El ícono debe ser un solo emoji");
  return icon;
}
function cleanBudget(raw: number | null | undefined): number | null {
  if (raw == null) return null;
  if (!Number.isInteger(raw) || raw < 0 || raw > 1_000_000_000) throw new Error("El tope debe ser un monto válido");
  return raw === 0 ? null : raw;
}

export function addCategory(nameRaw: string, color: string, icon?: string | null, budget?: number | null) {
  const name = cleanCategoryName(nameRaw);
  if (!COLOR_RE.test(color)) throw new Error("Color inválido");
  assertFreeName(name);
  return db.insert(categories).values({ name, color, kind: "otros", icon: cleanIcon(icon), budget: cleanBudget(budget) }).returning().get();
}

export function updateCategory(id: number, input: { name?: string; color?: string; icon?: string | null; budget?: number | null }) {
  const cur = db.select().from(categories).where(eq(categories.id, id)).get();
  if (!cur) throw new Error("No encuentro esa categoría");
  const name = input.name !== undefined ? cleanCategoryName(input.name) : cur.name;
  const color = input.color ?? cur.color;
  if (!COLOR_RE.test(color)) throw new Error("Color inválido");
  assertFreeName(name, id);
  const icon = input.icon !== undefined ? cleanIcon(input.icon) : cur.icon;
  const budget = input.budget !== undefined ? cleanBudget(input.budget) : cur.budget;
  db.update(categories).set({ name, color, icon, budget }).where(eq(categories.id, id)).run();
}

/** Borra la categoría; sus gastos y pagos quedan "Sin categoría". Devuelve cuántos quedaron sueltos. */
export function deleteCategory(id: number) {
  return db.transaction((tx) => {
    const cur = tx.select().from(categories).where(eq(categories.id, id)).get();
    if (!cur) throw new Error("No encuentro esa categoría");
    const a = tx.update(transactions).set({ categoryId: null }).where(eq(transactions.categoryId, id)).run().changes;
    const b = tx.update(paymentSchedule).set({ categoryId: null }).where(eq(paymentSchedule.categoryId, id)).run().changes;
    tx.delete(categories).where(eq(categories.id, id)).run();
    return { expenses: a, payments: b };
  });
}
