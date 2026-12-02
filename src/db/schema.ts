import { sql } from "drizzle-orm";
import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

// Todos los montos se guardan como enteros en pesos (COP), sin decimales.

export const categories = sqliteTable("categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  // vivienda | creditos | servicios | alimentacion | suscripciones | otros
  kind: text("kind").notNull().default("otros"),
  color: text("color").notNull().default("#64748b"),
  // Emoji de la categoría y tope de gasto mensual (vacíos = sin ícono propio / sin tope). Van AL FINAL de la tabla.
  icon: text("icon"),
  budget: integer("budget"),
});

export const transactions = sqliteTable("transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  type: text("type", { enum: ["ingreso", "gasto"] }).notNull(),
  concept: text("concept").notNull(),
  amount: integer("amount").notNull(),
  // Parte del ingreso que se apartó al ahorro (solo ingresos); permite medir la meta por mes
  saved: integer("saved").notNull().default(0),
  categoryId: integer("category_id").references(() => categories.id),
  pocketId: integer("pocket_id").references(() => pockets.id),
  date: text("date").notNull(), // YYYY-MM-DD
  // Si nace de pagar una obligación del calendario
  scheduleId: integer("schedule_id"),
  source: text("source", { enum: ["web", "mcp"] }).notNull().default("web"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  // IMPORTANTE: las columnas nuevas SIEMPRE van al final. drizzle-kit reconstruye la tabla (y
  // puede perder filas) si el orden de columnas del esquema no coincide con el de la base.
  // Dinero extra (regalos, etc.) que suma al presupuesto de gastos diarios; NO es ingreso planeado.
  // 0 / 1 (entero simple, para que el DDL coincida con el ALTER TABLE).
  extra: integer("extra").notNull().default(0),
  // Quién registró el movimiento (null = asistente MCP, o anterior a los usuarios). Sin FK a propósito:
  // así el ALTER TABLE manual coincide con el esquema y drizzle-kit no reconstruye la tabla.
  userId: integer("user_id"),
});

// Bolsillos virtuales (ahorro intocable, arriendo blindado, etc.)
export const pockets = sqliteTable("pockets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  balance: integer("balance").notNull().default(0),
  locked: integer("locked", { mode: "boolean" }).notNull().default(false),
});

export const savingsGoals = sqliteTable("savings_goals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  monthlyTarget: integer("monthly_target").notNull(),
  yearlyTarget: integer("yearly_target").notNull(),
  year: integer("year").notNull(),
});

// Ahorros que la persona realmente guardó (fecha + monto). Suman a la meta del mes en que se guardaron.
// OJO: src/db/index.ts crea esta tabla con CREATE TABLE IF NOT EXISTS; mantén ese SQL igual a esta definición.
export const savingsDeposits = sqliteTable("savings_deposits", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(), // YYYY-MM-DD: cuándo se guardó
  amount: integer("amount").notNull(),
  note: text("note"),
  userId: integer("user_id"), // quién lo registró (null = asistente MCP)
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

// Obligaciones recurrentes: una fila por obligación, se repite cada mes
export const paymentSchedule = sqliteTable("payment_schedule", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  amount: integer("amount").notNull(),
  dayOfMonth: integer("day_of_month").notNull(), // 1..30
  categoryId: integer("category_id").references(() => categories.id),
  priority: text("priority", { enum: ["critica", "alta", "media", "baja"] }).notNull().default("media"),
  // Ingreso con el que se planea pagar, p. ej. "Sueldo Empresa 1 (Día 30)"
  fundingSource: text("funding_source"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  // Nombre original con el que `db:import` identifica esta obligación aunque la renombres en la app.
  importKey: text("import_key"), // va AL FINAL de la tabla
  // Primer y último mes (YYYY-MM) en que existe la obligación; vacío = sin límite. Quitar un pago "desde este mes"
  // pone endMonth, así los meses anteriores conservan su historial. Van AL FINAL de la tabla.
  startMonth: text("start_month"),
  endMonth: text("end_month"),
  // Con qué ingreso (id de income_schedule) se paga; vacío = se reparte solo por fecha. Va AL FINAL.
  incomeSlot: integer("income_slot"),
});

// Pagos efectivos por mes: aquí vive el estado del semáforo
export const paymentStatus = sqliteTable("payment_status", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  scheduleId: integer("schedule_id")
    .notNull()
    .references(() => paymentSchedule.id),
  month: text("month").notNull(), // YYYY-MM
  paidAt: text("paid_at"), // null = pendiente
  transactionId: integer("transaction_id"),
});

// Ingresos recurrentes. `amount` es lo que se recibe en CADA pago.
export const incomeSchedule = sqliteTable("income_schedule", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  amount: integer("amount").notNull(),
  frequency: text("frequency", { enum: ["diario", "semanal", "quincenal", "mensual"] })
    .notNull()
    .default("mensual"),
  dayOfMonth: integer("day_of_month"), // mensual: día (vacío = sin día fijo); quincenal: primer día
  secondDayOfMonth: integer("second_day_of_month"), // quincenal: segundo día
  weekday: integer("weekday"), // semanal: 0 = domingo
  savePercent: integer("save_percent").notNull().default(0), // % que se aparta al recibir
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  // "gastos" = ingreso extra para los gastos de la semana (p. ej. el del domingo para el mercado): no es un sueldo.
  // Vacío = sueldo. Va AL FINAL de la tabla.
  purpose: text("purpose"),
  // Cuánto de cada pago se separa para el mercado / gastos de la semana (solo ingresos "para gastos"); vacío = nada
  reserve: integer("reserve"),
});

// Cada ocurrencia esperada que ya se marcó como recibida.
// `occurrence` es la fecha esperada (YYYY-MM-DD) o YYYY-MM-00 si el ingreso mensual no tiene día fijo.
export const incomeReceipts = sqliteTable(
  "income_receipts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    scheduleId: integer("schedule_id")
      .notNull()
      .references(() => incomeSchedule.id),
    occurrence: text("occurrence").notNull(),
    transactionId: integer("transaction_id"),
    // Si llegó más de lo programado, la diferencia se registra como dinero extra y queda enlazada aquí
    extraTransactionId: integer("extra_transaction_id"),
  },
  (t) => [uniqueIndex("income_receipts_unique").on(t.scheduleId, t.occurrence)],
);

// Configuración clave/valor. Hoy: "start_month" (YYYY-MM), el primer mes que llevas en la app.
// OJO: src/db/index.ts crea esta tabla con CREATE TABLE IF NOT EXISTS; si cambias esta definición,
// cambia también ese SQL (deben coincidir exactamente o drizzle-kit querrá reconstruir la tabla).
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

// ---------- Usuarios y sesiones ----------
// Los datos financieros son compartidos por todo el hogar; los usuarios solo controlan quién entra
// (y quién registró cada movimiento). OJO: src/db/index.ts crea estas tablas con CREATE TABLE IF NOT EXISTS;
// si cambias estas definiciones, regenera ese SQL (deben coincidir exactamente).
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(), // minúsculas, único
  name: text("name").notNull(), // nombre para mostrar
  pinHash: text("pin_hash").notNull(), // scrypt; nunca el PIN
  role: text("role", { enum: ["admin", "member"] }).notNull().default("member"),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: integer("locked_until"), // epoch ms; null = sin bloqueo
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  // Correo de Google autorizado por el administrador (minúsculas). Va AL FINAL de la tabla.
  email: text("email"),
}, (t) => [uniqueIndex("users_email_unique").on(t.email)]);

// Se guarda el hash (sha256) del token, no el token: si alguien lee la base no puede usar las sesiones.
export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  userId: integer("user_id").notNull(),
  expiresAt: integer("expires_at").notNull(), // epoch ms
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

// Celulares que aceptaron recibir avisos (Web Push). Un celular = una fila (el endpoint es único).
// OJO: src/db/index.ts crea esta tabla con CREATE TABLE IF NOT EXISTS; mantén ese SQL igual a esta definición.
export const pushSubscriptions = sqliteTable("push_subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userId: integer("user_id"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (t) => [uniqueIndex("push_subscriptions_endpoint_unique").on(t.endpoint)]);

// Movimientos propuestos por la IA del celular o por una automatización: esperan tu confirmación antes de aplicarse
export const pendingItems = sqliteTable("pending_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: ["gasto", "ingreso", "pago"] }).notNull(),
  amount: integer("amount").notNull(),
  concept: text("concept").notNull(),
  category: text("category"),
  date: text("date").notNull(), // YYYY-MM-DD
  raw: text("raw"), // texto original (SMS / notificación)
  source: text("source").notNull().default("webhook"), // webhook | mcp
  status: text("status", { enum: ["pendiente", "confirmado", "descartado"] }).notNull().default("pendiente"),
  dedupeKey: text("dedupe_key"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
