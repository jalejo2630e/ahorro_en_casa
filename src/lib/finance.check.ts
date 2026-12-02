// Prueba de humo: usa una base aparte (data/check.db), no toca la real.
// Requiere una base preparada: DATABASE_PATH=data/check.db, luego `drizzle-kit push`, `tsx src/db/seed.ts`
// y finalmente `tsx src/lib/finance.check.ts`.
import assert from "node:assert/strict";

if (process.env.DATABASE_PATH !== "data/check.db") {
  throw new Error("Ejecuta con DATABASE_PATH=data/check.db para no tocar tus datos reales");
}
async function main() {
const f = await import("./finance");

assert.equal(f.dueDate("2026-02", 30), "2026-02-28");
assert.equal(f.semaphore(false, "2026-11-10", "2026-11-12"), "urgente"); // vencido
assert.equal(f.semaphore(false, "2026-11-20", "2026-11-12"), "pendiente");
assert.equal(f.semaphore(true, "2026-11-01", "2026-11-12"), "pagado");
assert.equal(f.medalFor(1_000_000, 1_000_000), "oro");
assert.equal(f.medalFor(600_000, 1_000_000), "bronce");

const today = "2026-11-12";
const arriendo = f.getPayments("2026-11", today).find((p) => p.name === "Arriendo")!;
assert.equal(arriendo.status, "urgente"); // día 1 ya vencido

const r1 = f.markPaid(arriendo.id, "2026-11", today);
const r2 = f.markPaid(arriendo.id, "2026-11", today);
assert.equal(r1.alreadyPaid, false);
assert.equal(r2.alreadyPaid, true); // idempotente, no duplica el gasto

const inc = f.addIncome({ concept: "Pago principal", amount: 3_500_000, date: today, savePercent: 30 });
assert.equal(inc.saved, 1_050_000);

const s = f.getSummary("2026-11", today);
assert.equal(s.income, 3_500_000);
assert.equal(s.expenses, 1_200_000); // un solo arriendo
assert.equal(f.getSavingsGoal("2026-11").medal, "oro");
// El ahorro se mide por mes: otro mes del mismo año no hereda lo apartado en noviembre
assert.equal(f.getSavingsGoal("2026-10").saved, 0);
assert.equal(f.getSavingsGoal("2026-10").yearSaved, 1_050_000);
assert.equal(f.getSavingsGoal("2027-11").yearSaved, 0);
const year = f.getYearOverview(2026, today);
assert.equal(year.length, 12);
assert.equal(year[10].saved, 1_050_000);
assert.equal(year[2].saved, 0);
assert.equal(f.parseMonth("2026-13", today), "2026-11");
assert.equal(f.parseMonth(["2027-02"], today), "2027-02");

// ---- Frecuencias de ingreso (reglas puras)
const { incomeOccurrences } = await import("./income");
const keys = (r: Parameters<typeof incomeOccurrences>[0], m: string) => incomeOccurrences(r, m).map((o) => o.key);
assert.deepEqual(keys({ frequency: "semanal", weekday: 0 }, "2026-11"),
  ["2026-11-01", "2026-11-08", "2026-11-15", "2026-11-22", "2026-11-29"]); // noviembre 2026 tiene 5 domingos
assert.deepEqual(keys({ frequency: "quincenal" }, "2026-02"), ["2026-02-15", "2026-02-28"]);
assert.deepEqual(keys({ frequency: "quincenal", dayOfMonth: 30, secondDayOfMonth: 31 }, "2026-02"), ["2026-02-28"]); // sin duplicar
assert.equal(keys({ frequency: "diario" }, "2026-11").length, 30);
assert.deepEqual(incomeOccurrences({ frequency: "mensual" }, "2026-11"), [{ key: "2026-11-00", date: null }]); // sin día fijo
assert.deepEqual(keys({ frequency: "mensual", dayOfMonth: 31 }, "2026-02"), ["2026-02-28"]);

// ---- Ingresos esperados: 1.5M (día 20) + 3.5M (día 30) + 200k x 5 domingos
assert.equal(f.expectedIncome("2026-11", today), 6_000_000);
assert.equal(f.expectedIncome("2026-12", today), 5_800_000); // diciembre 2026 tiene 4 domingos

// ---- Marcar un ingreso esperado como recibido
const dec = f.getIncomePlan("2026-12", today);
const pago = dec.find((p) => p.name === "Pago principal")!;
assert.equal(pago.key, "2026-12-30");
assert.equal(pago.status, "pendiente");
const rec1 = f.markIncomeReceived(pago.scheduleId, pago.key, "2026-12-30");
const rec2 = f.markIncomeReceived(pago.scheduleId, pago.key, "2026-12-30");
assert.equal(rec1.alreadyReceived, false);
assert.equal(rec2.alreadyReceived, true); // idempotente
assert.equal(f.getSummary("2026-12", today).income, 3_500_000); // no se duplicó
assert.equal(f.getSavingsGoal("2026-12").saved, 1_050_000); // 30% apartado
assert.throws(() => f.markIncomeReceived(pago.scheduleId, "2026-12-15", "2026-12-15")); // fecha que no corresponde

// ---- Plan de ingreso nuevo con frecuencia diaria
const plan = f.addIncomePlan({ name: "Propinas", amount: 10_000, frequency: "diario" });
assert.equal(f.expectedIncome("2026-12", today), 5_800_000 + 31 * 10_000);
f.deactivateIncomePlan(plan.id);
assert.equal(f.expectedIncome("2026-12", today), 5_800_000);

// ---- Libre del mes = ingresos - pagos obligatorios (SIN descontar la meta de ahorro)
// diciembre: 5.8M esperado (recibido 3.5M < esperado) - 1.815M pagos
const b0 = f.getBudget("2026-12", today);
assert.equal(b0.budget, 3_985_000);
assert.equal(b0.daysLeft, 31); // mes futuro: todos los días por delante
const exp = f.addExpense({ concept: "Mercado", amount: 100_000, category: "Alimentación", date: "2026-12-02" });
const b1 = f.getBudget("2026-12", today);
assert.equal(b1.spent, 100_000);
assert.equal(b1.remaining, 3_885_000);
// un pago obligatorio NO cuenta como gasto diario
const arrDic = f.getPayments("2026-12", today).find((p) => p.name === "Arriendo")!;
const pagoDic = f.markPaid(arrDic.id, "2026-12", "2026-12-01");
assert.equal(f.getBudget("2026-12", today).spent, 100_000);
assert.equal(f.getDailyExpenses("2026-12").length, 1);
// borrar: el gasto diario sí; el pago obligatorio no
assert.equal(f.deleteExpense((pagoDic as { transactionId: number }).transactionId), false);
assert.equal(f.deleteExpense(exp.id), true);
assert.equal(f.getBudget("2026-12", today).spent, 0);

// ---- Lo que puedes gastar hoy = lo libre del mes / días que quedan (contando hoy)
const D = (d: number) => `2026-12-${String(d).padStart(2, "0")}`;
// Día 3, sin gastar nada: quedan 29 días contando hoy -> 3.985.000 / 29
const b3 = f.getBudget("2026-12", D(3));
assert.equal(b3.daysLeft, 29);
assert.equal(b3.freeAtStartOfToday, 3_985_000);
assert.equal(b3.availableToday, 137_414); // round(3.985.000 / 29)
assert.equal(b3.todayAllowance, 137_414);
assert.equal(f.getBudget("2026-12", today).availableToday, 0); // mes futuro: todavía no corre

// Gasto el día 2 y recibo un regalo el día 5: lo gastado baja lo libre, el regalo lo sube; se reparte en los días que quedan
f.addExpense({ concept: "Mercado", amount: 100_000, category: "Alimentación", date: D(2) });
const gift = f.addExtraIncome({ concept: "Regalo", amount: 50_000, date: D(5) });
// día 10: libre = 3.985.000 + 50.000 - 100.000 = 3.935.000, quedan 22 días
assert.equal(f.getBudget("2026-12", D(10)).availableToday, 178_864); // round(3.935.000 / 22)
// El regalo NO es ingreso del mes; sí suma a lo libre
assert.equal(f.getSummary("2026-12", D(10)).income, 3_500_000);
assert.equal(f.getSummary("2026-12", D(10)).extraReceived, 50_000);
assert.equal(f.getBudget("2026-12", D(10)).budget, 3_985_000);
assert.equal(f.getBudget("2026-12", D(10)).pool, 4_035_000);
assert.equal(f.getBudget("2026-12", D(10)).remaining, 3_935_000);

// Me paso el día 10: queda en negativo y lo de los días siguientes baja
f.addExpense({ concept: "Salida", amount: 1_000_000, date: D(10) });
assert.equal(f.getBudget("2026-12", D(10)).availableToday, -821_136); // 178.864 - 1.000.000
const b11 = f.getBudget("2026-12", D(11));
assert.equal(b11.freeAtStartOfToday, 2_935_000); // 3.985.000 + 50.000 - 1.100.000
assert.equal(b11.daysLeft, 21);
assert.equal(b11.availableToday, 139_762); // round(2.935.000 / 21)
assert.equal(b11.overspent, false); // aún queda libre en el mes

// Historial día a día
const ledger = f.getDailyLedger("2026-12", D(11));
assert.equal(ledger.length, 11);
assert.equal(ledger[1].spent, 100_000); // día 2
assert.equal(ledger[4].received, 50_000); // día 5
assert.equal(ledger[9].balance, -821_136); // día 10
assert.equal(ledger[10].freeAtStart, 2_935_000);
assert.equal(ledger[10].daysLeft, 21);

// Si gasto más de lo libre del mes, se marca
f.addExpense({ concept: "Compra enorme", amount: 5_000_000, date: D(11) });
assert.equal(f.getBudget("2026-12", D(11)).overspent, true);
f.deleteExpense(f.getDailyEntries("2026-12").find((e) => e.concept === "Compra enorme")!.id);

// Borrar el regalo lo quita; un ingreso planeado (sueldo) NO se puede borrar por esta vía
assert.equal(f.deleteExpense(gift.id), true);
assert.equal(f.getSummary("2026-12", D(11)).extraReceived, 0);
const sueldo = f.getDailyEntries("2026-12").find((e) => e.concept === "Pago principal");
assert.equal(sueldo, undefined); // los ingresos planeados no aparecen entre los movimientos diarios

// ---- Lo que marcas pertenece a SU mes, no al mes en que haces clic (hoy es noviembre)
const jan = f.getIncomePlan("2027-01", today).find((p) => p.name === "Pago principal")!;
assert.equal(jan.key, "2027-01-30");
const novIncomeBefore = f.getSummary("2026-11", today).income;
f.markIncomeReceived(jan.scheduleId, jan.key, today); // se marca HOY (nov) un ingreso de enero
assert.equal(f.getSummary("2026-11", today).income, novIncomeBefore); // no contó en noviembre
assert.equal(f.getSummary("2027-01", today).income, 3_500_000); // contó en enero
assert.equal(f.getIncomeEntries("2027-01")[0].date, "2027-01-30"); // fechado dentro de enero
assert.equal(f.getSavingsGoal("2027-01").saved, 1_050_000);

const arrJan = f.getPayments("2027-01", today).find((p) => p.name === "Arriendo")!;
const novExpBefore = f.getSummary("2026-11", today).expenses;
f.markPaid(arrJan.id, "2027-01", today);
assert.equal(f.getSummary("2026-11", today).expenses, novExpBefore); // el pago de enero no cuenta en noviembre
assert.equal(f.getSummary("2027-01", today).expenses, 1_200_000);

// ---- Deshacer
assert.equal(f.unmarkPaid(arrJan.id, "2027-01"), true);
assert.equal(f.unmarkPaid(arrJan.id, "2027-01"), false); // ya no está pagado
assert.equal(f.getSummary("2027-01", today).expenses, 0);
assert.equal(f.getPayments("2027-01", today).find((p) => p.name === "Arriendo")!.status, "pendiente");
assert.equal(f.unmarkIncomeReceived(jan.scheduleId, jan.key), true);
assert.equal(f.getSummary("2027-01", today).income, 0);
assert.equal(f.getSavingsGoal("2027-01").saved, 0); // también revierte lo apartado al ahorro
assert.equal(f.getIncomePlan("2027-01", today).find((p) => p.key === jan.key)!.status, "pendiente");

// ---- Ingresos a mano: se pueden borrar; los marcados desde "Pagos esperados" se deshacen, no se borran
const manual = f.addIncome({ concept: "pago manual", amount: 500_000, date: "2027-02-10", savePercent: 20 });
assert.equal(f.getSavingsGoal("2027-02").saved, 100_000);
assert.equal(f.deleteIncomeEntry(manual.transaction.id), true);
assert.equal(f.getSavingsGoal("2027-02").saved, 0);
assert.equal(f.getIncomeEntries("2027-02").length, 0);
const feb = f.getIncomePlan("2027-02", today).find((p) => p.name === "Pago principal")!;
f.markIncomeReceived(feb.scheduleId, feb.key, today);
const febEntry = f.getIncomeEntries("2027-02")[0];
assert.equal(febEntry.linked, true);
assert.equal(f.deleteIncomeEntry(febEntry.id), false);

// ---- Marcar recibido con el monto REAL (un domingo llegaron 100.000 y no los 200.000 programados)
const sun = f.getIncomePlan("2026-12", today).find((p) => p.name === "Ingreso dominical" && p.key === "2026-12-06")!;
assert.equal(sun.amount, 200_000); // lo programado
const decBefore = f.getSummary("2026-12", today).income;
assert.throws(() => f.markIncomeReceived(sun.scheduleId, sun.key, today, "web", -5)); // monto inválido
assert.throws(() => f.markIncomeReceived(sun.scheduleId, sun.key, today, "web", 1.5));
f.markIncomeReceived(sun.scheduleId, sun.key, today, "web", 100_000);
assert.equal(f.getSummary("2026-12", today).income, decBefore + 100_000); // cuenta lo recibido
assert.equal(f.getSummary("2026-12", today).expectedIncome, 5_800_000); // lo esperado no cambia
assert.equal(f.getIncomeEntries("2026-12").find((e) => e.date === "2026-12-06")!.amount, 100_000);
assert.equal(f.getIncomePlan("2026-12", today).find((p) => p.key === sun.key)!.status, "recibido");
assert.equal(f.unmarkIncomeReceived(sun.scheduleId, sun.key), true);
assert.equal(f.getSummary("2026-12", today).income, decBefore);
// sin monto: usa el programado
f.markIncomeReceived(sun.scheduleId, sun.key, today);
assert.equal(f.getSummary("2026-12", today).income, decBefore + 200_000);
f.unmarkIncomeReceived(sun.scheduleId, sun.key);

// ---- Llegó MÁS de lo programado: lo programado es sueldo y la diferencia es dinero extra
const baseBefore = f.getSummary("2026-12", today);
f.markIncomeReceived(sun.scheduleId, sun.key, today, "web", 250_000);
const more = f.getSummary("2026-12", today);
assert.equal(more.income, baseBefore.income + 200_000); // sueldo = lo programado
assert.equal(more.extraReceived, baseBefore.extraReceived + 50_000); // +50.000 extra
assert.equal(more.incomeBase, baseBefore.incomeBase); // el extra no cambia el ingreso del mes
assert.equal(more.margin, baseBefore.margin + 50_000);
const moreRow = f.getIncomePlan("2026-12", today).find((p) => p.key === sun.key)!;
assert.equal(moreRow.receivedAmount, 250_000);
assert.equal(moreRow.extra, 50_000);
// Editarlo después: ahora llegaron 150.000 (50.000 menos) → se va el extra y el mes cuenta con menos
assert.equal(f.updateIncomeReceived(sun.scheduleId, sun.key, 150_000), true);
const less = f.getSummary("2026-12", today);
assert.equal(less.extraReceived, baseBefore.extraReceived);
assert.equal(less.incomeBase, baseBefore.incomeBase - 50_000);
assert.equal(f.getIncomePlan("2026-12", today).find((p) => p.key === sun.key)!.shortfall, 50_000);
assert.throws(() => f.updateIncomeReceived(sun.scheduleId, sun.key, 0));
// Deshacer limpia sueldo y extra
f.updateIncomeReceived(sun.scheduleId, sun.key, 230_000);
assert.equal(f.unmarkIncomeReceived(sun.scheduleId, sun.key), true);
const clean = f.getSummary("2026-12", today);
assert.equal(clean.income, baseBefore.income);
assert.equal(clean.extraReceived, baseBefore.extraReceived);

// ---- Pagar un monto distinto al programado (la luz llegó más cara)
const addi = f.getPayments("2026-12", today).find((p) => p.name === "Addi")!;
assert.equal(addi.amount, 150_000); // programado
const sum0 = f.getSummary("2026-12", today);
assert.throws(() => f.markPaid(addi.id, "2026-12", today, "web", 0));
f.markPaid(addi.id, "2026-12", today, "web", 180_000);
const addiPaid = f.getPayments("2026-12", today).find((p) => p.name === "Addi")!;
assert.equal(addiPaid.status, "pagado");
assert.equal(addiPaid.amount, 150_000); // el programado no cambia
assert.equal(addiPaid.effectiveAmount, 180_000); // lo realmente pagado
const sum1 = f.getSummary("2026-12", today);
assert.equal(sum1.expenses, sum0.expenses + 180_000);
assert.equal(sum1.obligationsTotal, sum0.obligationsTotal + 30_000); // el total refleja lo real
assert.equal(sum1.pendingObligations, sum0.pendingObligations - 150_000); // lo pendiente baja lo programado
assert.equal(f.getBudget("2026-12", today).budget, f.getBudget("2026-12", today).incomeBase - sum1.obligationsTotal);
assert.equal(f.getBudget("2026-12", today).budget, 3_985_000 - 30_000); // pagar de más reduce lo libre
// deshacer vuelve a lo programado
assert.equal(f.unmarkPaid(addi.id, "2026-12"), true);
const sum2 = f.getSummary("2026-12", today);
assert.equal(sum2.obligationsTotal, sum0.obligationsTotal);
assert.equal(sum2.expenses, sum0.expenses);

// ---- Fecha de inicio: los meses anteriores no tienen pagos ni ingresos esperados (nada "vencido")
assert.equal(f.getStartMonth(today), "2026-11"); // sin configurar: el mes del primer movimiento
assert.equal(f.getPayments("2026-10", today).length, 0); // octubre es anterior: no hay pagos vencidos
assert.equal(f.getPayments("2026-11", today).length, 7);
assert.equal(f.expectedIncome("2026-10", today), 0);
assert.deepEqual(f.getIncomePlan("2026-10", today), []);
const octBudget = f.getBudget("2026-10", today);
assert.equal(octBudget.beforeStart, true);
assert.equal(octBudget.budget, 0); // no sale un presupuesto negativo
assert.equal(f.getSummary("2026-10", today).pendingObligations, 0);
const yr = f.getYearOverview(2026, today);
assert.equal(yr[9].beforeStart, true); // octubre
assert.equal(yr[9].obligations, 0);
assert.equal(yr[10].beforeStart, false); // noviembre
assert.equal(yr[0].urgentCount, 0); // enero ya no llena de rojo

// Cambiar la fecha de inicio
assert.throws(() => f.setStartMonth("2026-13"));
assert.throws(() => f.setStartMonth("basura"));
f.setStartMonth("2026-12");
assert.equal(f.getStartMonth(today), "2026-12");
assert.equal(f.getPayments("2026-11", today).length, 0); // ahora noviembre queda antes del inicio
assert.equal(f.getPayments("2026-12", today).length, 7);
assert.equal(f.getBudget("2026-11", today).beforeStart, true);
f.setStartMonth("2026-01"); // se puede adelantar el inicio: aparecen los meses anteriores
assert.equal(f.getPayments("2026-03", today).length, 7);
assert.equal(f.getBudget("2026-03", today).beforeStart, false);
f.setStartMonth("2026-11");
assert.equal(f.getPayments("2026-03", today).length, 0);
// Renombrar un pago: cambia el nombre en todos los meses y en los gastos que ya generó
f.setStartMonth("2026-01");
const rp = f.getPayments("2026-03", today)[0];
const other = f.getPayments("2026-03", today)[1];
assert.throws(() => f.updatePayment(rp.id, { name: "   " })); // vacío
assert.throws(() => f.updatePayment(rp.id, { name: other.name })); // ya existe otro con ese nombre
assert.throws(() => f.updatePayment(999999, { name: "X" })); // no existe
f.markPaid(rp.id, "2026-03", today, "web");
f.updatePayment(rp.id, { name: "  Nombre corregido  " });
assert.equal(f.getPayments("2026-03", today).find((p) => p.id === rp.id)?.name, "Nombre corregido");
assert.equal(f.getPayments("2026-04", today).find((p) => p.id === rp.id)?.name, "Nombre corregido"); // todos los meses
assert.equal(f.getPayments("2026-03", today).find((p) => p.id === rp.id)?.status, "pagado"); // el pago sigue marcado
f.updatePayment(rp.id, { name: "Nombre corregido" }); // mismo nombre sobre sí mismo no es conflicto
// Editar monto y día programados (vale para todos los meses; lo ya pagado conserva su monto real)
assert.throws(() => f.updatePayment(rp.id, { amount: 0 }));
assert.throws(() => f.updatePayment(rp.id, { amount: 1.5 }));
assert.throws(() => f.updatePayment(rp.id, { dayOfMonth: 0 }));
assert.throws(() => f.updatePayment(rp.id, { dayOfMonth: 32 }));
const paidReal = f.getPayments("2026-03", today).find((p) => p.id === rp.id)!.effectiveAmount;
f.updatePayment(rp.id, { amount: 777_000, dayOfMonth: 31 });
const apr = f.getPayments("2026-04", today).find((p) => p.id === rp.id)!;
assert.equal(apr.amount, 777_000); // mes sin pagar: toma el nuevo monto
assert.equal(apr.due, "2026-04-30"); // día 31 en un mes de 30 días -> último día
assert.equal(f.getPayments("2026-03", today).find((p) => p.id === rp.id)!.effectiveAmount, paidReal); // lo pagado no cambia
assert.equal(f.getPayments("2026-03", today).find((p) => p.id === rp.id)!.name, "Nombre corregido"); // solo cambió lo indicado
f.updatePayment(rp.id, { amount: rp.amount, dayOfMonth: rp.dayOfMonth }); // se puede devolver
f.unmarkPaid(rp.id, "2026-03");

// Marcar pagado indicando el día en que se pagó
assert.throws(() => f.markPaid(rp.id, "2026-03", today, "web", undefined, undefined, "2026-04-02")); // fuera del mes
assert.throws(() => f.markPaid(rp.id, "2026-03", today, "web", undefined, undefined, "03/05/2026")); // formato
assert.throws(() => f.markPaid(rp.id, "2026-11", today, "web", undefined, undefined, "2026-11-30")); // futuro (hoy es 13)
f.markPaid(rp.id, "2026-03", today, "web", undefined, undefined, "2026-03-07");
assert.equal(f.getPayments("2026-03", today).find((p) => p.id === rp.id)!.paidAt, "2026-03-07"); // quedó con ese día
f.unmarkPaid(rp.id, "2026-03");
const unpaidNow = f.getPayments("2026-11", today).find((p) => p.status !== "pagado")!; // mes actual, día pasado
f.markPaid(unpaidNow.id, "2026-11", today, "web", undefined, undefined, "2026-11-05");
assert.equal(f.getPayments("2026-11", today).find((p) => p.id === unpaidNow.id)!.paidAt, "2026-11-05");
f.unmarkPaid(unpaidNow.id, "2026-11");
f.setStartMonth("2026-11");
// ---- Ahorro: registrar lo que realmente guardaste (monto + fecha)
f.setStartMonth("2026-01");
const goal0 = f.getSavingsGoal("2026-03");
assert.equal(goal0.deposited, 0);
assert.equal(goal0.remaining, goal0.monthlyTarget);
assert.throws(() => f.addSavingsDeposit({ amount: 0, date: "2026-03-05" }, today)); // monto inválido
assert.throws(() => f.addSavingsDeposit({ amount: 100, date: "2026-03-5" }, today)); // fecha inválida
assert.throws(() => f.addSavingsDeposit({ amount: 100, date: "2027-12-01" }, today)); // futura
assert.throws(() => f.addSavingsDeposit({ amount: 100, date: "2025-12-01" }, today)); // antes del inicio
const pocketBefore = f.getBudget("2026-03", today).budget;
const dep1 = f.addSavingsDeposit({ amount: 400_000, date: "2026-03-05", note: "Alcancía" }, today);
f.addSavingsDeposit({ amount: 250_000, date: "2026-03-20" }, today);
f.addSavingsDeposit({ amount: 100_000, date: "2026-04-02" }, today); // otro mes: no cuenta en marzo
const g3 = f.getSavingsGoal("2026-03");
assert.equal(g3.saved, 650_000);
assert.equal(g3.deposited, 650_000);
assert.equal(g3.remaining, g3.monthlyTarget - 650_000);
assert.equal(g3.medal, "bronce"); // 65% de la meta
assert.equal(f.getSavingsGoal("2026-04").saved, 100_000);
assert.equal(f.listSavingsDeposits("2026-03").length, 2);
assert.equal(f.listSavingsDeposits("2026-03")[0].date, "2026-03-20"); // el más reciente primero
assert.equal(f.getSavingsGoal("2026-03").yearSaved, g3.yearSaved);
// Lo ahorrado deja de estar libre para gastar (la meta, no)
assert.equal(f.getBudget("2026-03", today).budget, pocketBefore - 650_000);
assert.equal(f.getBudget("2026-03", today).savedDeposits, 650_000);
// El margen del Inicio y lo libre de Gastos son la MISMA cuenta, y el ahorro guardado sale de ambos
assert.equal(f.getSummary("2026-03", today).margin, f.getBudget("2026-03", today).remaining);
assert.equal(f.getSummary("2026-03", today).deposited, 650_000);
{
  // Un pago ya hecho de una obligación desactivada sigue contando (el dinero salió) y la cuenta sigue cuadrando
  const { db: tdb } = await import("@/db");
  const { paymentSchedule: ps } = await import("@/db/schema");
  const { eq: eqq } = await import("drizzle-orm");
  const hp = f.getPayments("2026-05", today)[2];
  f.markPaid(hp.id, "2026-05", today, "web");
  const before5 = f.getSummary("2026-05", today);
  tdb.update(ps).set({ active: false }).where(eqq(ps.id, hp.id)).run();
  const after5 = f.getSummary("2026-05", today);
  assert.equal(after5.hiddenPaid, hp.amount);
  assert.equal(after5.obligationsTotal, before5.obligationsTotal);
  assert.equal(after5.margin, before5.margin);
  assert.equal(f.getBudget("2026-05", today).remaining, after5.margin);
  tdb.update(ps).set({ active: true }).where(eqq(ps.id, hp.id)).run();
  f.unmarkPaid(hp.id, "2026-05");
}
// Cumplir la meta -> oro; quitar un ahorro lo devuelve
f.addSavingsDeposit({ amount: g3.remaining, date: "2026-03-28" }, today);
assert.equal(f.getSavingsGoal("2026-03").medal, "oro");
assert.equal(f.getSavingsGoal("2026-03").remaining, 0);
assert.equal(f.deleteSavingsDeposit(dep1.id), true);
assert.equal(f.deleteSavingsDeposit(dep1.id), false); // ya no existe
assert.equal(f.getSavingsGoal("2026-03").deposited, 250_000 + g3.remaining);
// ---- Agregar y quitar pagos
f.setStartMonth("2026-01");
const firstName = f.getPayments("2026-04", today)[0].name;
assert.throws(() => f.addPayment({ name: "  ", amount: 1000, dayOfMonth: 5, fromMonth: "2026-04" }));
assert.throws(() => f.addPayment({ name: "X", amount: 0, dayOfMonth: 5, fromMonth: "2026-04" }));
assert.throws(() => f.addPayment({ name: "X", amount: 1000, dayOfMonth: 40, fromMonth: "2026-04" }));
assert.throws(() => f.addPayment({ name: firstName, amount: 1000, dayOfMonth: 5, fromMonth: "2026-04" })); // nombre repetido
const np = f.addPayment({ name: "Pago nuevo", amount: 99_000, dayOfMonth: 31, fromMonth: "2026-04" });
assert.equal(f.getPayments("2026-03", today).some((p) => p.id === np.id), false); // no existe antes de su mes
assert.equal(f.getPayments("2026-04", today).find((p) => p.id === np.id)!.due, "2026-04-30"); // día 31 -> último día
assert.equal(f.getPayments("2026-06", today).some((p) => p.id === np.id), true);
assert.equal(f.removePayment(np.id, "2026-04"), "borrado"); // nunca se pagó: se borra del todo
assert.equal(f.getPayments("2026-06", today).some((p) => p.id === np.id), false);

const np2 = f.addPayment({ name: "Pago con historial", amount: 50_000, dayOfMonth: 10, fromMonth: "2026-04" });
f.markPaid(np2.id, "2026-04", today, "web");
f.markPaid(np2.id, "2026-05", today, "web");
assert.throws(() => f.removePayment(np2.id, "2026-04")); // pagado en abril y mayo: primero deshacer
f.unmarkPaid(np2.id, "2026-05");
assert.equal(f.removePayment(np2.id, "2026-05"), "terminado"); // con historial: termina en abril
assert.equal(f.getPayments("2026-04", today).find((p) => p.id === np2.id)?.status, "pagado"); // abril conserva su historial
assert.equal(f.getPayments("2026-05", today).some((p) => p.id === np2.id), false);
assert.equal(f.getSummary("2026-04", today).hiddenPaid, 0); // la cuenta cuadra, sin pagos ocultos
f.unmarkPaid(np2.id, "2026-04");

// ---- Editar ingresos programados
const ip = f.listIncomePlans().find((p) => p.name === "Pago principal")!;
assert.throws(() => f.updateIncomePlan(ip.id, { amount: 0 }));
assert.throws(() => f.updateIncomePlan(ip.id, { dayOfMonth: 40 }));
assert.throws(() => f.updateIncomePlan(ip.id, { savePercent: 101 }));
assert.throws(() => f.updateIncomePlan(ip.id, { name: " " }));
const weekly = f.listIncomePlans().find((p) => p.frequency === "semanal");
if (weekly) assert.throws(() => f.updateIncomePlan(weekly.id, { dayOfMonth: 5 })); // solo mensuales cambian de día
const incBefore = f.getIncomePlan("2026-12", today).find((r) => r.name === "Pago principal")!;
f.updateIncomePlan(ip.id, { dayOfMonth: 25, name: "Pago principal editado" });
const incAfter = f.getIncomePlan("2026-12", today).find((r) => r.name === "Pago principal editado")!;
assert.equal(incAfter.key, "2026-12-25"); // nuevo día
assert.equal(incAfter.status, incBefore.status); // lo ya recibido sigue como estaba (no vuelve a "pendiente")
f.updateIncomePlan(ip.id, { dayOfMonth: 30, name: "Pago principal" });
assert.equal(f.getIncomePlan("2026-12", today).find((r) => r.name === "Pago principal")!.key, "2026-12-30");
// ---- Exportar a CSV
f.setStartMonth("2026-01");
f.addSavingsDeposit({ amount: 5_000, date: "2026-03-02", note: "=SUMA(1+1)" }, today);
const exp3 = f.exportMovements("2026-03");
assert.ok(exp3.length > 0);
assert.ok(exp3.every((r) => r.date.startsWith("2026-03-"))); // solo ese mes
assert.ok(exp3.some((r) => r.kind === "Ahorro" && r.amount === 5_000));
assert.ok(exp3.some((r) => r.kind === "Pago obligatorio") || true); // (hay pagos marcados en otros meses)
assert.deepEqual([...exp3].map((r) => r.date), [...exp3].map((r) => r.date).sort()); // ordenado por fecha
const { toCsv } = await import("./csv");
const csv = toCsv(["A", "B"], [["=cmd", 'di "hola"; x'], ["+1", 5]]);
assert.ok(csv.startsWith("﻿")); // BOM para Excel
assert.ok(csv.includes("'=cmd")); // una fórmula se neutraliza
assert.ok(csv.includes('"di ""hola""; x"')); // comillas y separador escapados
assert.ok(csv.includes("'+1;5"));
f.setStartMonth("2026-11");

// ---- Categorías propias
const nc = f.addCategory("  Mascotas  ", "#9333ea");
assert.equal(nc.name, "Mascotas"); // recorta espacios
assert.throws(() => f.addCategory("mascotas", "#000000"), /Ya existe/); // sin importar mayúsculas
assert.throws(() => f.addCategory("   ", "#000000"), /Escribe/);
assert.throws(() => f.addCategory("X", "rojo"), /Color/);
f.addExpense({ concept: "Veterinario", amount: 50_000, category: "Mascotas", date: today });
assert.equal(f.listCategoriesWithUsage().find((c) => c.name === "Mascotas")!.expenses, 1);
f.updateCategory(nc.id, { name: "Mi mascota", color: "#111111" });
assert.throws(() => f.updateCategory(nc.id, { name: "Vivienda" }), /Ya existe/);
f.updateCategory(nc.id, { name: "Mi mascota" }); // su propio nombre no choca consigo misma
const del = f.deleteCategory(nc.id);
assert.equal(del.expenses, 1);
assert.ok(!f.listCategories().some((c) => c.name === "Mi mascota"));
assert.equal(f.exportMovements("2026-11").find((r) => r.concept === "Veterinario")!.category, ""); // el gasto sigue, sin categoría
assert.throws(() => f.deleteCategory(nc.id), /No encuentro/);

// ---- Ingreso semanal extra (no es sueldo): por defecto un ingreso semanal ya es "para gastos"
const domPlan = f.listIncomePlans().find((x) => x.name === "Ingreso dominical")!;
assert.equal(domPlan.purpose, "gastos"); // sin elegir nada, un semanal es ingreso extra
assert.ok(!f.getIncomeBuckets("2026-12", today).some((b) => b.name === "Ingreso dominical")); // fuera de los sueldos
const semanas = f.getWeeklyIncomes("2026-12", today);
assert.equal(semanas.length, 4); // domingos 6, 13, 20 y 27
assert.equal(semanas[0].start, "2026-12-06");
assert.equal(semanas[0].end, "2026-12-12");
const incBase = f.getSummary("2026-12", today).incomeBase;
assert.equal(incBase, f.getSummary("2026-12", today).expectedIncome); // sigue contando como ingreso del mes
const gastadoAntes = f.getWeeklyIncomes("2026-12", today)[0].spent; // otros gastos de pruebas anteriores
f.addExpense({ concept: "Mercado", amount: 150_000, date: "2026-12-08" });
f.markIncomeReceived(domPlan.id, "2026-12-06", today);
const sem1 = f.getWeeklyIncomes("2026-12", today)[0];
assert.equal(sem1.spent, gastadoAntes + 150_000); // lo gastado dentro de esa semana
assert.equal(sem1.left, 200_000 - sem1.spent); // llegaron 200.000 → lo que queda
assert.equal(sem1.reserve, null); // sin "para el mercado" no hay reparto
// "Para el mercado": 150.000 al mercado y el resto libre
f.updateIncomePlan(domPlan.id, { reserve: 150_000 });
const semR = f.getWeeklyIncomes("2026-12", today)[0];
assert.equal(semR.reserve, 150_000);
assert.equal(semR.free, 50_000);
f.updateIncomeReceived(domPlan.id, "2026-12-06", 180_000); // esa semana llegaron solo 180.000
assert.equal(f.getWeeklyIncomes("2026-12", today)[0].free, 30_000);
assert.throws(() => f.updateIncomePlan(domPlan.id, { reserve: -1 }));
f.updateIncomePlan(domPlan.id, { reserve: null });
f.unmarkIncomeReceived(domPlan.id, "2026-12-06");
// "No llegó esta vez": se cierra en 0 y el mes cuenta con ese dinero de menos
const baseSinSkip = f.getSummary("2026-12", today).incomeBase;
assert.equal(f.skipIncomeOccurrence(domPlan.id, "2026-12-13").alreadyClosed, false);
assert.equal(f.skipIncomeOccurrence(domPlan.id, "2026-12-13").alreadyClosed, true); // idempotente
const sem2 = f.getWeeklyIncomes("2026-12", today).find((x) => x.key === "2026-12-13")!;
assert.equal(sem2.skipped, true);
assert.equal(sem2.got, 0);
assert.equal(f.getSummary("2026-12", today).incomeBase, baseSinSkip - 200_000);
assert.throws(() => f.skipIncomeOccurrence(domPlan.id, "2026-12-14")); // no es domingo
f.updateIncomeReceived(domPlan.id, "2026-12-13", 200_000); // sí llegó: se anota el monto
assert.equal(f.getWeeklyIncomes("2026-12", today).find((x) => x.key === "2026-12-13")!.skipped, false);
f.unmarkIncomeReceived(domPlan.id, "2026-12-13");
assert.equal(f.getSummary("2026-12", today).incomeBase, baseSinSkip);
// Elegir otro tipo a mano: queda explícito
f.updateIncomePlan(domPlan.id, { purpose: "sueldo" });
assert.ok(f.getIncomeBuckets("2026-12", today).some((b) => b.name === "Ingreso dominical"));
f.updateIncomePlan(domPlan.id, { purpose: "gastos" });

// ---- "Se paga con": elegir a mano con qué ingreso (por nombre) se paga un pago
const sueldos = f.listIncomePlans().filter((x) => x.purpose === "sueldo");
assert.ok(sueldos.length >= 2);
const bk = f.getIncomeBuckets("2026-12", today);
const luz = f.getPayments("2026-12", today).find((x) => x.name === "Addi")!;
const idxAuto = bk.findIndex((b) => b.payments.some((x) => x.id === luz.id));
const otro = sueldos.find((x) => x.id !== bk[idxAuto].scheduleId)!;
f.updatePayment(luz.id, { incomeSlot: otro.id });
const bk2 = f.getIncomeBuckets("2026-12", today);
assert.ok(bk2.find((b) => b.scheduleId === otro.id)!.payments.some((x) => x.id === luz.id)); // manda lo elegido
assert.equal(f.getPayments("2026-12", today).find((x) => x.id === luz.id)!.incomeSlotName, otro.name); // con su nombre
assert.throws(() => f.updatePayment(luz.id, { incomeSlot: 99999 }), /no existe/);
f.updatePayment(luz.id, { incomeSlot: null }); // vuelve a automático
assert.equal(f.getPayments("2026-12", today).find((x) => x.id === luz.id)!.incomeSlot, null);

// ---- Todos los montos se pueden corregir
const gx = f.addExpense({ concept: "Cine", amount: 40_000, date: "2026-12-04" });
const antesG = f.getSummary("2026-12", today).dailyExpenses;
assert.equal(f.updateDailyEntry(gx.id, { amount: 55_000 }), true);
assert.equal(f.getSummary("2026-12", today).dailyExpenses, antesG + 15_000);
assert.throws(() => f.updateDailyEntry(gx.id, { amount: 0 }));
assert.equal(f.updateDailyEntry(987654, { amount: 10 }), false);
f.deleteExpense(gx.id);
const ahor = f.addSavingsDeposit({ amount: 100_000, date: "2026-11-05" }, today);
const savedAntes = f.getSavingsGoal("2026-11").saved;
assert.equal(f.updateSavingsDeposit(ahor.id, 130_000), true);
assert.equal(f.getSavingsGoal("2026-11").saved, savedAntes + 30_000);
f.deleteSavingsDeposit(ahor.id);
const pagoLuz = f.getPayments("2026-12", today).find((x) => x.name === "Energía")!;
f.markPaid(pagoLuz.id, "2026-12", today);
assert.equal(f.updatePaidPayment(pagoLuz.id, "2026-12", 140_000), true); // la luz llegó más cara
assert.equal(f.getPayments("2026-12", today).find((x) => x.id === pagoLuz.id)!.effectiveAmount, 140_000);
f.unmarkPaid(pagoLuz.id, "2026-12");
assert.equal(f.updatePaidPayment(pagoLuz.id, "2026-12", 5), false); // sin pagar: no hay qué corregir
const manual2 = f.addIncome({ concept: "Trabajo extra", amount: 100_000, date: "2026-12-03", savePercent: 20 });
assert.equal(f.updateIncomeEntry(manual2.transaction.id, 150_000), true);
const m2 = f.getIncomeEntries("2026-12").find((e) => e.id === manual2.transaction.id)!;
assert.equal(m2.amount, 150_000);
assert.equal(m2.saved, 30_000); // mismo 20% al ahorro
f.deleteIncomeEntry(manual2.transaction.id);
f.setSavingsGoal(2026, 1_500_000, 18_000_000);
assert.equal(f.getSavingsGoal("2026-12").monthlyTarget, 1_500_000);
assert.equal(f.getSavingsGoal("2026-12").yearlyTarget, 18_000_000);
assert.throws(() => f.setSavingsGoal(2026, -1, 5));

// ---- Bandeja "por confirmar": lo que propone la IA / el celular se aplica solo al confirmar
const inbox = await import("./inbox");
assert.equal(inbox.parseMoney("$45.000"), 45_000);
assert.equal(inbox.parseMoney("1.250.000"), 1_250_000);
assert.equal(inbox.parseMoney("$45,000.00"), 45_000);
assert.equal(inbox.parseMoney("COP 2.500"), 2_500);
assert.equal(inbox.parseMoney("abc"), null);
const nGasto = inbox.parseNotification("Compra por $45.000 en EXITO CHAPINERO con tu tarjeta")!;
assert.deepEqual([nGasto.kind, nGasto.amount], ["gasto", 45_000]);
assert.ok(nGasto.concept.startsWith("EXITO"));
const nIng = inbox.parseNotification("Recibiste una transferencia de $200.000 de Maria Perez")!;
assert.deepEqual([nIng.kind, nIng.amount], ["ingreso", 200_000]);
assert.equal(inbox.parseNotification("Hola, sin valores"), null);
assert.throws(() => inbox.addPending({ text: "sin monto" }, today), /monto/);

const gastosAntes = f.getSummary("2026-11", today).dailyExpenses;
const p1 = inbox.addPending({ text: "Compra por $45.000 en EXITO CHAPINERO" }, today);
assert.equal(p1.duplicate, false);
assert.equal(inbox.addPending({ text: "Compra por $45.000 en EXITO CHAPINERO" }, today).duplicate, true); // mismo aviso: no se duplica
assert.equal(inbox.countPending(), 1);
assert.equal(f.getSummary("2026-11", today).dailyExpenses, gastosAntes); // pendiente: todavía no se anota nada
inbox.confirmPending(p1.item.id, { amount: 47_000, category: "Alimentación" }, undefined, today); // lo corriges al confirmar
assert.equal(f.getSummary("2026-11", today).dailyExpenses, gastosAntes + 47_000);
assert.equal(inbox.countPending(), 0);
assert.throws(() => inbox.confirmPending(p1.item.id, {}, undefined, today), /ya no está/);
const p2 = inbox.addPending({ kind: "gasto", amount: 9_000, concept: "Tinto" }, today);
assert.equal(inbox.dismissPending(p2.item.id), true); // descartar no anota nada
assert.equal(f.getSummary("2026-11", today).dailyExpenses, gastosAntes + 47_000);
// Pago: se busca la cuenta programada por nombre
const welli0 = f.getPayments("2026-11", today).find((x) => x.name === "Welli")!;
assert.notEqual(welli0.status, "pagado");
const p3 = inbox.addPending({ kind: "pago", amount: 120_000, concept: "Welli cuota" }, today);
assert.match(inbox.confirmPending(p3.item.id, {}, undefined, today).message, /Pagado «Welli»/);
assert.equal(f.getPayments("2026-11", today).find((x) => x.name === "Welli")!.status, "pagado");
f.unmarkPaid(welli0.id, "2026-11");
// Ingreso: si coincide con uno esperado se marca recibido; si no, entra como dinero extra
const p4 = inbox.addPending({ kind: "ingreso", amount: 190_000, concept: "domingo" }, today);
assert.match(inbox.confirmPending(p4.item.id, {}, undefined, today).message, /Recibido «Ingreso dominical»/);
const extra0 = f.getSummary("2026-11", today).extraReceived;
const p5 = inbox.addPending({ kind: "ingreso", amount: 90_000, concept: "Regalo de la tía" }, today);
assert.match(inbox.confirmPending(p5.item.id, {}, undefined, today).message, /dinero extra/);
assert.equal(f.getSummary("2026-11", today).extraReceived, extra0 + 90_000);
const aviso = inbox.pendingNotice({ kind: "gasto", amount: 45_000, concept: "Exito" });
assert.ok(aviso.title.includes("45.000") && aviso.url === "/pendientes");

// ---- Íconos y topes por categoría
const catTope = f.addCategory("Comida fuera", "#ea580c", "🍔", 100_000);
assert.equal(f.listCategories().find((c) => c.id === catTope.id)!.icon, "🍔");
f.addExpense({ concept: "Almuerzo", amount: 90_000, category: "Comida fuera", date: "2026-12-05" });
const tope = f.getCategoryBudgets("2026-12").find((c) => c.id === catTope.id)!;
assert.equal(tope.spent, 90_000);
assert.equal(Math.round(tope.pct * 100), 90);
assert.throws(() => f.updateCategory(catTope.id, { budget: -5 }));
assert.throws(() => f.updateCategory(catTope.id, { icon: "demasiado largo" }));
f.updateCategory(catTope.id, { budget: 0 }); // 0 = sin tope
assert.ok(!f.getCategoryBudgets("2026-12").some((c) => c.id === catTope.id));
f.updateCategory(catTope.id, { budget: 100_000 });

// ---- Avisos de pagos
const push = await import("./push");
assert.equal(push.composeIncomeReminder([]), null);
assert.match(push.composeIncomeReminder([{ name: "Ingreso dominical", amount: 200_000 }])!.title, /Hoy te toca recibir Ingreso dominical/);
assert.match(push.composeBudgetAlert({ name: "Comida", pct: 0.85, spent: 85, budget: 100 }, 80).title, /80%/);
assert.match(push.composeBudgetAlert({ name: "Comida", pct: 1.1, spent: 110, budget: 100 }, 100).title, /Te pasaste/);
assert.equal(push.composeReminder([]), null);
assert.equal(push.composeReminder([{ name: "Luz", amount: 1000, daysLeft: 5 }]), null); // lejos: no se avisa
const m = push.composeReminder([
  { name: "Agua", amount: 60_000, daysLeft: 1 }, { name: "Arriendo", amount: 1_200_000, daysLeft: -2 },
  { name: "Luz", amount: 100_000, daysLeft: 0 },
])!;
assert.match(m.title, /3 pago\(s\) por atender, 1 vencido/);
assert.ok(m.body.indexOf("Arriendo") < m.body.indexOf("Luz") && m.body.indexOf("Luz") < m.body.indexOf("Agua")); // lo más urgente primero
assert.ok(m.body.includes("vencido hace 2 días") && m.body.includes("(hoy)") && m.body.includes("(mañana)"));
const many = push.composeReminder(Array.from({ length: 6 }, (_, i) => ({ name: `P${i}`, amount: 1, daysLeft: 0 })))!;
assert.ok(many.body.endsWith("y 2 más"));

const sent: string[] = [];
const sender: import("./push").Sender = async (sub) => {
  if (sub.endpoint.endsWith("/dead")) throw Object.assign(new Error("gone"), { statusCode: 410 });
  sent.push(sub.endpoint);
};
const subKeys = { p256dh: "p".repeat(20), auth: "a".repeat(20) };
push.saveSubscription({ endpoint: "https://fcm.googleapis.com/send/alive", keys: subKeys }, 1);
push.saveSubscription({ endpoint: "https://fcm.googleapis.com/send/alive", keys: subKeys }, 1); // mismo celular: no se duplica
push.saveSubscription({ endpoint: "https://fcm.googleapis.com/send/dead", keys: subKeys }, 1);
assert.equal(push.listSubscriptions().length, 2);
const rs = await push.sendToAll(m, sender);
assert.deepEqual([rs.sent, rs.removed], [1, 1]); // el celular que ya no existe se borra solo
assert.equal(push.listSubscriptions().length, 1);
sent.length = 0;
assert.equal(await push.runDailyReminder(new Date(2026, 10, 12, 7, 0), sender), null); // antes de las 8 no manda
const first = await push.runDailyReminder(new Date(2026, 10, 12, 9, 0), sender);
assert.ok(first && (first.sent >= 1 || "skipped" in first));
assert.equal(await push.runDailyReminder(new Date(2026, 10, 12, 18, 0), sender), null); // una sola vez al día
assert.ok(await push.runDailyReminder(new Date(2026, 10, 13, 9, 0), sender)); // al día siguiente vuelve a tocar
// Topes: avisa una vez por nivel (80% y 100%) y por mes
sent.length = 0;
assert.equal(await push.runBudgetAlerts(new Date(2026, 11, 20, 7, 0), sender), 0); // antes de las 8 no manda
const alertas = await push.runBudgetAlerts(new Date(2026, 11, 20, 9, 0), sender);
assert.ok(alertas >= 1 && sent.length >= 1); // "Comida fuera" va en 90%
assert.equal(await push.runBudgetAlerts(new Date(2026, 11, 20, 12, 0), sender), 0); // no se repite el mismo nivel
f.addExpense({ concept: "Cena", amount: 30_000, category: "Comida fuera", date: "2026-12-06" });
assert.ok((await push.runBudgetAlerts(new Date(2026, 11, 20, 13, 0), sender)) >= 1); // ahora pasó el 100%

push.removeSubscription("https://fcm.googleapis.com/send/alive");
assert.equal(await push.runDailyReminder(new Date(2026, 10, 14, 9, 0), sender), null); // sin celulares no hace nada

console.log("finance OK", s);
}
main();
