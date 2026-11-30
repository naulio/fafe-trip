// Calculs dérivés partagés par plusieurs vues (une seule source de vérité).
import { state, settings, dates, today, doc, me } from './store.js';
import { groupFinance, memberFinance, simulateBudget, daysUntil, savingsNeeds, savedInMonth, buildAlerts, ratePlan } from './finance.js';
import { spendingStats, computeBalances } from './ledger.js';
import { computeCar, computePlane, compareTransport, roundTripKm } from './transport.js';
import { sum, safeInt } from './money.js';

export function potStats() {
  const s = settings();
  const n = state.members.length;
  const by = (st) => sum(state.contributions.filter((c) => c.status === st).map((c) => c.amount_cents));
  const confirmed = by('confirmed');
  const paid = by('paid');
  const promised = by('promised');
  const target = Math.max(0, safeInt(s.potTargetPerPersonCents)) * n;
  return { target, confirmed, paid, promised, forecast: confirmed + paid + promised, toCollect: Math.max(0, target - confirmed) };
}

export function simFor(sc, transportDoc = doc('transport')) {
  const car = computeCar(transportDoc, state.members);
  const plane = computePlane(transportDoc, state.members.length);
  return simulateBudget(sc, { distanceKm: roundTripKm(transportDoc), car, plane });
}

export function derive() {
  const s = settings();
  const d = dates();
  const t = today();
  const group = groupFinance(state.members, state.funds, s.budgetPerPersonCents);
  const stats = spendingStats(state.expenses, state.members);
  const transportDoc = doc('transport');
  const car = computeCar(transportDoc, state.members);
  const plane = computePlane(transportDoc, state.members.length);
  const cmp = compareTransport(car, plane, s.budgetPerPersonCents);
  const budgetDoc = doc('budget');
  const scenario = budgetDoc.scenarios[budgetDoc.active] || Object.values(budgetDoc.scenarios)[0];
  const sim = simulateBudget(scenario, { distanceKm: roundTripKm(transportDoc), car, plane });
  const daysLeft = daysUntil(t, d.start);
  const m = me();
  const myFin = m ? memberFinance(m, state.funds) : null;
  const myNeeds = myFin ? savingsNeeds(myFin.remaining, t, d.start) : null;
  const myRate = m && m.savings_plan && m.savings_plan.amountCents ? ratePlan(m.savings_plan, myFin.remaining, t, d.start) : null;
  const savedThisMonth = myFin ? savedInMonth(myFin.entries, t) : 0;
  const balances = computeBalances(state.expenses, state.members);
  const myBalance = m ? (balances.find((b) => b.member.id === m.id) || { net: 0 }).net : 0;
  const myConsumption = m ? stats.consumption.get(m.id) || 0 : 0;
  const alerts = buildAlerts({
    group, sim, actualByCat: stats.byCategory, categories: state.defaults.expenseCategories, daysLeft,
    me: myFin ? { fin: myFin, monthlyNeeded: myNeeds ? myNeeds.perMonth : 0, savedThisMonth } : null,
  });
  return {
    s, d, t, group, stats, car, plane, cmp, scenario, scenarioId: budgetDoc.active, sim, daysLeft,
    myFin, myNeeds, myRate, savedThisMonth, balances, myBalance, myConsumption, alerts, pot: potStats(),
  };
}
