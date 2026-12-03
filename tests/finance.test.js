// Tests des fonctions financières critiques — exécuter : node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toCents, splitEqual, allocate, mulRate, ceilDiv, fmt, sum } from '../js/money.js';
import {
  monthBreakdown, savingsNeeds, memberFinance, groupFinance, ratePlan, savingsScenarios,
  simulateBudget, tripDates, daysUntil, addMonthsISO, buildAlerts, savedInMonth,
} from '../js/finance.js';
import { computeCar, computePlane, compareTransport, litersPlan, roundTripKm } from '../js/transport.js';
import { buildShares, computeBalances, settle, validateExpense, spendingStats, makeSettlementExpense } from '../js/ledger.js';
import { menuTotals, shoppingList, recipeCost } from '../js/menus.js';
import { buildSnapshot, validateSnapshot, remapSnapshot, expensesCSV } from '../js/snapshot.js';

const defaults = JSON.parse(readFileSync(new URL('../data/defaults.json', import.meta.url), 'utf8'));
const members13 = Array.from({ length: 13 }, (_, i) => ({ id: `m${i + 1}`, slot: i + 1, display_name: `P${i + 1}`, goal_cents: 60000 }));

// ---------- money ----------
test('toCents parse les saisies françaises', () => {
  assert.equal(toCents('12,50'), 1250);
  assert.equal(toCents('1 200 €'), 120000);
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(toCents('19.99'), 1999);
  assert.equal(toCents(''), null);
  assert.equal(toCents('abc'), null);
  assert.equal(toCents(null), null);
  assert.equal(toCents('-5'), -500);
});

test('splitEqual conserve la somme exacte', () => {
  const parts = splitEqual(10000, 3);
  assert.deepEqual(parts, [3334, 3333, 3333]);
  assert.equal(sum(splitEqual(780000, 13)), 780000);
  assert.equal(sum(splitEqual(1, 13)), 1);
  assert.deepEqual(splitEqual(100, 0), []);
});

test('allocate (plus fort reste) conserve la somme', () => {
  const a = allocate(45000, [1 / 30, 1, 1, 1, 1, 1, 1, 1, 15 / 31]);
  assert.equal(sum(a), 45000);
  assert.deepEqual(allocate(100, [0, 0]), [50, 50]);
});

test('mulRate et ceilDiv', () => {
  assert.equal(mulRate(240.66, 1.72), 41394);
  assert.equal(mulRate(3, 0.1), 30);
  assert.equal(ceilDiv(1000, 3), 334);
  assert.equal(ceilDiv(900, 3), 300);
  assert.equal(ceilDiv(100, 0), 0);
});

test('fmt affiche en euros', () => {
  assert.match(fmt(123450), /1\s?234,50\s?€/);
  assert.match(fmt(60000), /600\s?€/);
});

// ---------- dates & épargne ----------
test('tripDates utilise l\'année configurable', () => {
  const d = tripDates({ year: 2027, startMonthDay: '07-16', endMonthDay: '07-30' });
  assert.equal(d.start, '2027-07-16');
  assert.equal(d.end, '2027-07-30');
  assert.equal(d.nights, 14);
  assert.equal(d.days, 15);
  assert.equal(tripDates({ year: 2030, startMonthDay: '07-16', endMonthDay: '07-30' }).start, '2030-07-16');
});

test('daysUntil compte les jours réels (pas de négatif)', () => {
  assert.equal(daysUntil('2026-11-30', '2027-07-16'), 228);
  assert.equal(daysUntil('2027-08-01', '2027-07-16'), 0);
});

test('monthBreakdown suit les mois calendaires', () => {
  const b = monthBreakdown('2026-11-30', '2027-07-16');
  assert.equal(b.length, 9);
  assert.equal(b[0].days, 1); // 30 novembre
  assert.equal(b[0].daysInMonth, 30);
  assert.equal(b[1].days, 31); // décembre
  assert.equal(b[3].days, 28); // février 2027
  assert.equal(b[8].days, 15); // 1–15 juillet
  assert.equal(b.reduce((a, x) => a + x.days, 0), 228);
});

test('savingsNeeds : exemple 600 € − 150 € = 450 €', () => {
  const n = savingsNeeds(45000, '2026-11-30', '2027-07-16');
  assert.equal(n.remaining, 45000);
  assert.equal(n.days, 228);
  assert.equal(n.perDay, Math.ceil(45000 / 228));
  const months = 1 / 30 + 7 + 15 / 31;
  assert.ok(Math.abs(n.months - months) < 1e-9);
  assert.equal(n.perMonth, Math.ceil(45000 / months));
  assert.equal(sum(n.schedule.map((s) => s.cents)), 45000);
  // jamais de sous-estimation
  assert.ok(n.perMonth * n.months >= 45000);
  assert.ok(n.perWeek * n.weeks >= 45000);
});

test('savingsNeeds : départ passé ou rien à épargner', () => {
  const n = savingsNeeds(10000, '2027-07-20', '2027-07-16');
  assert.equal(n.days, 0);
  assert.equal(n.feasible, false);
  assert.equal(savingsNeeds(0, '2027-07-20', '2027-07-16').feasible, true);
});

test('memberFinance : seul le confirmé compte, pas de double comptage', () => {
  const m = { id: 'a', goal_cents: 60000 };
  const funds = [
    { member_id: 'a', status: 'confirmed', kind: 'saving', amount_cents: 10000 },
    { member_id: 'a', status: 'confirmed', kind: 'reserved', amount_cents: 5000 },
    { member_id: 'a', status: 'planned', kind: 'incoming', amount_cents: 20000 },
    { member_id: 'a', status: 'hypothetical', kind: 'extra', amount_cents: 99900 },
    { member_id: 'b', status: 'confirmed', kind: 'saving', amount_cents: 70000 },
  ];
  const f = memberFinance(m, funds);
  assert.equal(f.confirmed, 15000);
  assert.equal(f.planned, 20000);
  assert.equal(f.hypothetical, 99900);
  assert.equal(f.remaining, 45000);
  assert.equal(f.remainingAfterPlanned, 25000);
  assert.equal(f.reached, false);
});

test('groupFinance : progression plafonnée par participant', () => {
  const members = [{ id: 'a', goal_cents: 60000 }, { id: 'b', goal_cents: 60000 }];
  const funds = [
    { member_id: 'a', status: 'confirmed', amount_cents: 90000 },
    { member_id: 'b', status: 'confirmed', amount_cents: 0 },
  ];
  const g = groupFinance(members, funds, 60000);
  assert.equal(g.budgetMax, 120000);
  assert.equal(g.confirmed, 90000);
  assert.equal(g.remaining, 60000); // le surplus de A ne comble pas B
  assert.equal(g.progress, 0.5);
  assert.equal(g.reachedCount, 1);
});

test('ratePlan : rythme hebdo / mensuel', () => {
  const w = ratePlan({ amountCents: 2000, period: 'week' }, 45000, '2026-11-30', '2027-07-16');
  assert.equal(w.occurrences, 32);
  assert.equal(w.projected, 64000);
  assert.equal(w.reaches, true);
  assert.equal(w.reachDate, '2027-05-10'); // 23 semaines
  const m = ratePlan({ amountCents: 5000, period: 'month' }, 45000, '2026-11-30', '2027-07-16');
  assert.equal(m.occurrences, 7); // 30/12 … 30/06
  assert.equal(m.projected, 35000);
  assert.equal(m.reaches, false);
  assert.equal(m.shortfall, 10000);
  assert.equal(ratePlan({ amountCents: 0, period: 'month' }, 100, '2026-11-30', '2027-07-16').reachDate, null);
});

test('addMonthsISO gère les fins de mois', () => {
  assert.equal(addMonthsISO('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonthsISO('2027-07-16', -2), '2027-05-16');
  assert.equal(addMonthsISO('2026-12-15', 1), '2027-01-15');
});

test('savingsScenarios : confortable/maximal exigent plus par mois', () => {
  const s = savingsScenarios(45000, '2026-11-30', '2027-07-16', defaults.savingsScenarios);
  assert.equal(s.length, 3);
  assert.ok(s[1].needs.perMonth > s[0].needs.perMonth);
  assert.ok(s[2].needs.perMonth > s[1].needs.perMonth);
  const late = savingsScenarios(45000, '2027-06-01', '2027-07-16', defaults.savingsScenarios);
  assert.equal(late[2].feasible, false);
});

// ---------- simulateur ----------
test('simulateBudget : scénario équilibré cohérent', () => {
  const sc = defaults.budgetScenarios.balanced;
  const r = simulateBudget(sc, { distanceKm: 3038 });
  assert.equal(r.participants, 13);
  assert.equal(r.budget, 1170000);
  assert.equal(r.lines.find((l) => l.id === 'lodging').cents, sc.lodgingCents);
  const fuel = mulRate((3 * 3038 * 8) / 100, 1.75);
  assert.equal(r.lines.find((l) => l.id === 'fuel').cents, fuel);
  assert.equal(r.estimated, sum(r.lines.map((l) => l.cents)));
  assert.equal(r.margin, r.budget - r.estimated);
  assert.ok(['ok', 'tight', 'over'].includes(r.status));
});

test('simulateBudget : dépassement → montant supplémentaire par personne', () => {
  const sc = { ...defaults.budgetScenarios.comfort, budgetPerPersonCents: 20000 };
  const r = simulateBudget(sc, { distanceKm: 3038 });
  assert.equal(r.status, 'over');
  assert.equal(r.extraPerPersonNeeded, Math.ceil(-r.margin / 13));
});

test('simulateBudget : options décochées et source avion', () => {
  const sc = { ...defaults.budgetScenarios.eco, include: { restaurants: false, cafes: false, activities: false, outings: false, parking: false }, transportSource: 'plane' };
  const r = simulateBudget(sc, { plane: { totalCents: 500000 } });
  assert.equal(r.lines.find((l) => l.id === 'restaurants').cents, 0);
  assert.equal(r.lines.find((l) => l.id === 'flight').cents, 500000);
  assert.equal(r.lines.find((l) => l.id === 'fuel'), undefined);
});

test('simulateBudget : valeurs vides ou négatives neutralisées', () => {
  const r = simulateBudget({ participants: 0, budgetPerPersonCents: null, groceriesPerPersonCents: -500, vehicles: 'x' }, { distanceKm: null });
  assert.equal(r.participants, 1);
  assert.equal(r.estimated, 0);
  assert.equal(r.budget, 0);
});

test('simulateBudget : source comparateur voitures inclut parkings et frais', () => {
  const car = computeCar({ ...defaults.transport, extraCents: 1500 }, members13);
  const r = simulateBudget({ ...defaults.budgetScenarios.balanced, transportSource: 'car' }, { car, distanceKm: 3038 });
  assert.equal(r.lines.find((l) => l.id === 'parking').cents, car.sharedCents);
  assert.equal(r.lines.find((l) => l.id === 'fuel').cents, car.fuelCents);
  assert.equal(r.lines.find((l) => l.id === 'tolls').cents, car.tollsCents);
});

// ---------- transport ----------
test('transport : distance totale 3 038 km', () => {
  assert.equal(roundTripKm(defaults.transport), 3038);
});

test('transport : coûts voiture dans la fourchette initiale', () => {
  const car = computeCar(defaults.transport, members13);
  assert.equal(car.tollsCents, 48000);
  assert.ok(car.fuelCents >= 121200 && car.fuelCents <= 156000, `carburant ${car.fuelCents}`);
  assert.equal(car.totalCents, car.fuelCents + car.tollsCents + car.sharedCents);
  assert.equal(sum([...car.perMember.values()]), car.totalCents);
  assert.equal(car.unassigned.length, 0);
  assert.deepEqual(car.vehicles.map((v) => v.passengers.length), [5, 4, 4]);
  assert.equal(car.complete, true);
});

test('transport : optimisation Espagne réduit le coût et conserve les litres', () => {
  const base = computeCar(defaults.transport, members13);
  const t = { ...defaults.transport, fuelStrategy: 'spain' };
  const opt = computeCar(t, members13);
  assert.ok(opt.fuelCents < base.fuelCents);
  for (const v of defaults.transport.vehicles) {
    const p = litersPlan(t, v);
    const total = p.bought.fr + p.bought.es + p.bought.pt;
    assert.ok(Math.abs(total - p.needed) < 1e-9);
    assert.ok(p.bought.fr >= 0 && p.bought.pt >= 0);
  }
});

test('transport : saisie manuelle des litres et manque signalé', () => {
  const t = { ...defaults.transport, fuelStrategy: 'manual', vehicles: defaults.transport.vehicles.map((v) => ({ ...v, manualLiters: { fr: 50, es: 100, pt: 20 } })) };
  const car = computeCar(t, members13);
  assert.ok(car.vehicles.every((v) => v.shortfallLiters > 0));
  assert.ok(car.warnings.some((w) => w.includes('manquants')));
});

test('transport : mode mutualisé et participants non placés', () => {
  const t = { ...defaults.transport, splitMode: 'pooled', seatAssignmentBySlot: { 1: 'v1' } };
  const car = computeCar(t, members13);
  assert.equal(car.unassigned.length, 12);
  assert.equal(car.complete, false);
  assert.equal(sum([...car.perMember.values()]), car.totalCents);
});

test('transport : avion et comparaison', () => {
  const plane = computePlane(defaults.transport, 13);
  assert.equal(plane.items.find((i) => i.id === 'tickets').cents, 24000 * 13);
  assert.equal(plane.items.find((i) => i.id === 'bags').cents, 7 * 6000);
  assert.equal(plane.totalCents, sum(plane.items.map((i) => i.cents)));
  const car = computeCar(defaults.transport, members13);
  const cmp = compareTransport(car, plane, 60000);
  assert.equal(cmp.cheaper, 'car');
  assert.equal(cmp.provisional, false);
  const incomplete = compareTransport(car, computePlane({ ...defaults.transport, plane: { ...defaults.transport.plane, ticketCents: 0 } }, 13), 60000);
  assert.equal(incomplete.provisional, true);
});

// ---------- dépenses ----------
test('buildShares : équitable, personnalisée, erreurs', () => {
  const eq = buildShares(1000, 'equal', ['a', 'b', 'c']);
  assert.deepEqual(eq.shares.map((s) => s.cents), [334, 333, 333]);
  assert.ok(buildShares(1000, 'custom', null, { a: 600, b: 300 }).error);
  assert.equal(buildShares(1000, 'custom', null, { a: 600, b: 400 }).shares.length, 2);
  assert.ok(buildShares(0, 'equal', ['a']).error);
  assert.ok(buildShares(100, 'equal', []).error);
  assert.ok(buildShares(100, 'custom', null, { a: 150, b: -50 }).error);
});

test('soldes et équilibrage des dettes', () => {
  const members = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const expenses = [
    { scope: 'collective', amount_cents: 4000, payer_id: 'a', shares: buildShares(4000, 'equal', ['a', 'b', 'c', 'd']).shares },
    { scope: 'collective', amount_cents: 2000, payer_id: 'b', shares: buildShares(2000, 'equal', ['a', 'b']).shares },
    { scope: 'personal', amount_cents: 999, payer_id: 'c', shares: [{ member_id: 'c', cents: 999 }] },
  ];
  const bal = computeBalances(expenses, members);
  const net = Object.fromEntries(bal.map((b) => [b.member.id, b.net]));
  assert.deepEqual(net, { a: 2000, b: 0, c: -1000, d: -1000 });
  assert.equal(sum(bal.map((b) => b.net)), 0);
  const tr = settle(bal);
  assert.equal(tr.length, 2);
  assert.equal(sum(tr.map((t) => t.cents)), 2000);
  // Après remboursements, tout est à zéro
  const after = computeBalances([...expenses, ...tr.map((t) => makeSettlementExpense(t.from, t.to, t.cents, 'a', '2027-07-20'))], members);
  assert.ok(after.every((b) => b.net === 0));
});

test('settle minimise les virements (paires exactes)', () => {
  const bal = [
    { member: { id: 'a' }, net: 500 }, { member: { id: 'b' }, net: 300 },
    { member: { id: 'c' }, net: -300 }, { member: { id: 'd' }, net: -500 },
  ];
  assert.equal(settle(bal).length, 2);
});

test('validateExpense refuse les incohérences', () => {
  const ids = ['a', 'b'];
  assert.deepEqual(validateExpense({ title: 'X', amount_cents: 100, payer_id: 'a', scope: 'collective', shares: [{ member_id: 'a', cents: 50 }, { member_id: 'b', cents: 50 }] }, ids), []);
  assert.ok(validateExpense({ title: 'X', amount_cents: 100, payer_id: 'a', scope: 'collective', shares: [{ member_id: 'a', cents: 40 }] }, ids).length);
  assert.ok(validateExpense({ title: 'X', amount_cents: 100, payer_id: 'a', scope: 'personal', shares: [{ member_id: 'b', cents: 100 }] }, ids).length);
  assert.ok(validateExpense({ title: '', amount_cents: 100, payer_id: 'z', scope: 'collective', shares: [] }, ids).length >= 3);
});

test('spendingStats exclut les remboursements', () => {
  const s = spendingStats([
    { category: 'courses', amount_cents: 3000, scope: 'collective', shares: [{ member_id: 'a', cents: 3000 }] },
    makeSettlementExpense('a', 'b', 1000, 'a', '2027-07-20'),
  ], [{ id: 'a' }, { id: 'b' }]);
  assert.equal(s.total, 3000);
  assert.equal(s.byCategory.courses, 3000);
  assert.equal(s.consumption.get('b'), 0);
});

// ---------- menus ----------
test('menus : coût par repas et liste agrégée', () => {
  const r = { name: 'Test', times: 2, ingredients: [{ name: 'Pâtes', unit: 'kg', qtyPerPerson: 0.125, unitPrice: 1.2 }] };
  const c = recipeCost(r, 13);
  assert.equal(c.perMealCents, mulRate(0.125 * 13, 1.2));
  assert.equal(c.totalCents, c.perMealCents * 2);
  const list = shoppingList([r, { ...r, name: 'Autre', times: 1 }], 13);
  assert.equal(list.length, 1);
  assert.equal(list[0].qty, 4.875);
  const t = menuTotals(defaults.menus);
  assert.equal(t.total, sum(t.rows.map((x) => x.totalCents)));
  assert.ok(t.perPersonCents > 0);
});

// ---------- alertes ----------
test('alertes calculées uniquement à partir des données', () => {
  const g = groupFinance(members13, [], 60000);
  const sim = simulateBudget(defaults.budgetScenarios.balanced, { distanceKm: 3038 });
  const alerts = buildAlerts({ group: g, sim, actualByCat: { restaurants: sim.byCategory.restaurants + 100 }, categories: defaults.expenseCategories, daysLeft: 228 });
  assert.ok(alerts.some((a) => a.text.includes('0 %')));
  assert.ok(alerts.some((a) => a.text.includes('restaurants dépasse')));
  assert.ok(!alerts.some((a) => a.text.includes('courses dépasse')));
});

test('savedInMonth ne compte que les économies confirmées du mois', () => {
  const entries = [
    { status: 'confirmed', kind: 'saving', amount_cents: 1000, entry_date: '2026-11-03' },
    { status: 'planned', kind: 'saving', amount_cents: 5000, entry_date: '2026-11-03' },
    { status: 'confirmed', kind: 'saving', amount_cents: 7000, entry_date: '2026-10-03' },
  ];
  assert.equal(savedInMonth(entries, '2026-11-30'), 1000);
});

// ---------- export / import ----------
test('snapshot : export → validation → remappage', () => {
  const state = {
    group: { name: 'G' },
    members: members13.slice(0, 3).map((m) => ({ ...m, role: 'member', savings_plan: {} })),
    funds: [{ id: 'f1', member_id: 'm1', kind: 'saving', status: 'confirmed', amount_cents: 1000, entry_date: '2026-11-01' }],
    contributions: [],
    expenses: [{ id: 'e1', title: 'Courses', amount_cents: 300, spent_on: '2027-07-17', payer_id: 'm1', category: 'courses', scope: 'collective', split_mode: 'equal', shares: [{ member_id: 'm1', cents: 100 }, { member_id: 'm2', cents: 100 }, { member_id: 'm3', cents: 100 }], is_transfer: false, created_by: 'm1' }],
    checklist_items: [{ id: 'i1', list_id: 'admin', section: 'Docs', label: 'Passeport', personal: true, position: 0 }],
    checklist_checks: [{ item_id: 'i1', member_id: 'm2' }],
    plan_items: [{ id: 'p1', day: 1, title: 'Départ', participant_ids: ['m1'], budget_cents: 0, position: 0 }],
    docs: { settings: { data: { year: 2027 } } },
  };
  const snap = JSON.parse(JSON.stringify(buildSnapshot(state, '2026-11-30T00:00:00Z')));
  const v = validateSnapshot(snap);
  assert.equal(v.ok, true, v.errors.join(', '));
  assert.equal(v.counts.expenses, 1);
  const target = [{ id: 'x1', slot: 1 }, { id: 'x2', slot: 2 }];
  let n = 0;
  const { data, unmatched, droppedExpenses } = remapSnapshot(snap, target, () => `id${++n}`);
  assert.equal(unmatched.length, 1);
  assert.equal(droppedExpenses, 1); // la dépense concerne la place 3 absente
  assert.equal(data.funds[0].member_id, 'x1');
  assert.equal(data.checklist_checks[0].member_id, 'x2');
  assert.equal(data.checklist_checks[0].item_id, data.checklist_items[0].id);
  assert.deepEqual(data.plan_items[0].participant_ids, ['x1']);
});

test('snapshot : fichiers invalides refusés', () => {
  assert.equal(validateSnapshot(null).ok, false);
  assert.equal(validateSnapshot({ app: 'autre' }).ok, false);
  const bad = { app: 'fafe-trip', schemaVersion: 1, members: [{ id: 'a', slot: 1 }], expenses: [{ payer_id: 'a', amount_cents: 100, shares: [{ member_id: 'a', cents: 50 }] }] };
  assert.equal(validateSnapshot(bad).ok, false);
});

test('CSV des dépenses : séparateur ; et décimales ,', () => {
  const csv = expensesCSV([{ spent_on: '2027-07-17', title: 'Pingo; Doce', amount_cents: 12345, payer_id: 'a', category: 'courses', scope: 'collective', split_mode: 'equal', shares: [{ member_id: 'a', cents: 12345 }] }], [{ id: 'a', display_name: 'Ana' }], defaults.expenseCategories);
  assert.ok(csv.startsWith('﻿Date;'));
  assert.ok(csv.includes('"Pingo; Doce";123,45;Ana;Courses'));
});
