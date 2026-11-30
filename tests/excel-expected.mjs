// Construit une sauvegarde de test et les résultats attendus calculés par les modules JS de l'application.
// Utilisé par excel/test_excel.py pour vérifier que le classeur Excel calcule exactement la même chose.
// Usage : node tests/excel-expected.mjs [AAAA-MM-JJ]
import { readFileSync } from 'node:fs';
import { buildShares, computeBalances, settle, makeSettlementExpense, spendingStats } from '../js/ledger.js';
import { groupFinance, savingsNeeds, tripDates, simulateBudget } from '../js/finance.js';
import { computeCar, computePlane, roundTripKm } from '../js/transport.js';
import { menuTotals } from '../js/menus.js';
import { buildSnapshot } from '../js/snapshot.js';

const defaults = JSON.parse(readFileSync(new URL('../data/defaults.json', import.meta.url), 'utf8'));
const today = process.argv[2] || new Date().toISOString().slice(0, 10);
const names = ['Ana', 'Bruno', 'Carla', 'Diogo', 'Eva', 'Filipe', 'Gabi', 'Hugo', 'Inês', 'João', 'Kiko', 'Lara', 'Miguel'];
const members = names.map((n, i) => ({ id: `m${i + 1}`, slot: i + 1, display_name: n, role: i ? 'member' : 'owner', goal_cents: i === 2 ? 50000 : 60000, savings_plan: {}, color: null }));
const ids = members.map((m) => m.id);

const funds = [
  { id: 'f1', member_id: 'm1', kind: 'saving', status: 'confirmed', amount_cents: 15000, entry_date: '2026-11-01' },
  { id: 'f2', member_id: 'm1', kind: 'available', status: 'confirmed', amount_cents: 10000, entry_date: '2026-11-02' },
  { id: 'f3', member_id: 'm1', kind: 'incoming', status: 'planned', amount_cents: 20000, entry_date: '2026-11-03' },
  { id: 'f4', member_id: 'm2', kind: 'saving', status: 'confirmed', amount_cents: 60000, entry_date: '2026-11-04' },
  { id: 'f5', member_id: 'm3', kind: 'reserved', status: 'confirmed', amount_cents: 70000, entry_date: '2026-11-05' },
  { id: 'f6', member_id: 'm4', kind: 'extra', status: 'hypothetical', amount_cents: 30000, entry_date: '2026-11-06' },
];

const exp = (id, title, cents, payer, category, scope, mode, who, custom) => {
  const shares = scope === 'personal' ? [{ member_id: payer, cents }] : buildShares(cents, mode, who, custom).shares;
  return { id, title, amount_cents: cents, spent_on: '2027-07-17', payer_id: payer, category, description: null, scope, split_mode: mode, shares, is_transfer: false, created_by: payer };
};
const expenses = [
  exp('e1', 'Courses Pingo Doce', 13000, 'm1', 'courses', 'collective', 'equal', ids),
  exp('e2', 'Resto Braga', 4550, 'm2', 'restaurants', 'collective', 'equal', ['m1', 'm2', 'm3', 'm4']),
  exp('e3', 'Plein Espagne', 9873, 'm5', 'essence', 'collective', 'custom', null, { m5: 3291, m6: 3291, m7: 3291 }),
  exp('e4', 'Souvenirs', 2500, 'm6', 'autres', 'personal'),
  exp('e5', 'Péage A1', 6540, 'm7', 'peages', 'collective', 'equal', ['m5', 'm6', 'm7', 'm8', 'm9']),
  { ...makeSettlementExpense('m3', 'm1', 1000, 'm3', '2027-07-18'), id: 'e6' },
];

const state = { group: { name: 'Groupe test' }, members, funds, contributions: [], expenses, checklist_items: [], checklist_checks: [], plan_items: [], docs: {} };
const snapshot = buildSnapshot(state, '2026-11-30T00:00:00Z');

const d = tripDates(defaults.trip);
const g = groupFinance(members, funds, defaults.trip.budgetPerPersonCents);
const needs = savingsNeeds(g.remaining, today, d.start);
const car = computeCar(defaults.transport, members);
const plane = computePlane(defaults.transport, members.length);
const balances = computeBalances(expenses, members);
const transfers = settle(balances);
const stats = spendingStats(expenses, members);
const sim = simulateBudget({ ...defaults.budgetScenarios[defaults.activeBudgetScenario], transportSource: 'car' }, { distanceKm: roundTripKm(defaults.transport), car, plane });
const menus = menuTotals(defaults.menus);
const e = (c) => Math.round(c) / 100;

console.log(JSON.stringify({
  today,
  fixture: snapshot,
  expected: {
    savings: { goal: e(g.goal), confirmed: e(g.confirmed), planned: e(g.planned), remaining: e(g.remaining), progress: g.progress, months: needs.months, days: needs.days },
    car: { fuel: e(car.fuelCents), tolls: e(car.tollsCents), total: e(car.totalCents), perPerson: car.totalCents / 100 / members.length, perMember: Object.fromEntries(members.map((m) => [m.display_name, e(car.perMember.get(m.id))])) },
    plane: { total: e(plane.totalCents), perPerson: plane.totalCents / 100 / members.length },
    balances: Object.fromEntries(balances.map((b) => [b.member.display_name, e(b.net)])),
    transfers: { count: transfers.length, sum: e(transfers.reduce((a, t) => a + t.cents, 0)) },
    spending: { total: e(stats.total), byCategory: Object.fromEntries(Object.entries(stats.byCategory).map(([k, v]) => [k, e(v)])) },
    planned: Object.fromEntries(Object.entries(sim.byCategory).map(([k, v]) => [k, e(v)])),
    menus: { total: e(menus.total), perPerson: menus.total / 100 / defaults.menus.people },
  },
}));
