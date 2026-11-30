// Gestion des dépenses partagées (type Tricount) : parts, soldes, équilibrage des dettes.
import { sum, safeInt, splitEqual } from './money.js';

/**
 * Construit les parts d'une dépense.
 * mode 'equal'  : participantIds requis.
 * mode 'custom' : customCents { memberId: cents } requis, somme = montant.
 * Retourne { shares } ou { error }.
 */
export function buildShares(amountCents, mode, participantIds, customCents = {}) {
  const amount = safeInt(amountCents);
  if (!(amount > 0)) return { error: 'Montant invalide' };
  if (mode === 'custom') {
    const shares = Object.entries(customCents)
      .map(([member_id, cents]) => ({ member_id, cents: safeInt(cents) }))
      .filter((s) => s.cents !== 0);
    if (!shares.length) return { error: 'Indiquez au moins une part' };
    if (shares.some((s) => s.cents < 0)) return { error: 'Part négative interdite' };
    const total = sum(shares.map((s) => s.cents));
    if (total !== amount) return { error: `Parts : ${total / 100} € sur ${amount / 100} €`, diff: amount - total };
    return { shares };
  }
  const ids = [...new Set(participantIds || [])];
  if (!ids.length) return { error: 'Choisissez au moins un participant' };
  const parts = splitEqual(amount, ids.length);
  return { shares: ids.map((member_id, i) => ({ member_id, cents: parts[i] })) };
}

/** Valide une dépense complète (miroir du trigger SQL). */
export function validateExpense(e, memberIds) {
  const errors = [];
  const ids = new Set(memberIds);
  if (!e.title || !String(e.title).trim()) errors.push('Nom requis');
  if (!(safeInt(e.amount_cents) > 0)) errors.push('Montant invalide');
  if (!ids.has(e.payer_id)) errors.push('Payeur invalide');
  if (!Array.isArray(e.shares) || !e.shares.length) errors.push('Répartition vide');
  else {
    if (e.shares.some((s) => !ids.has(s.member_id))) errors.push('Participant inconnu');
    if (new Set(e.shares.map((s) => s.member_id)).size !== e.shares.length) errors.push('Participant en double');
    if (e.shares.some((s) => safeInt(s.cents) < 0)) errors.push('Part négative');
    if (sum(e.shares.map((s) => s.cents)) !== safeInt(e.amount_cents)) errors.push('La somme des parts ne correspond pas au montant');
    if (e.scope === 'personal' && (e.shares.length !== 1 || e.shares[0].member_id !== e.payer_id)) errors.push('Une dépense personnelle concerne uniquement son payeur');
  }
  return errors;
}

/** Soldes : payé − dû, sur les dépenses collectives (remboursements inclus). */
export function computeBalances(expenses, members) {
  const map = new Map(members.map((m) => [m.id, { member: m, paid: 0, owed: 0, net: 0 }]));
  for (const e of expenses) {
    if (e.scope !== 'collective') continue;
    const payer = map.get(e.payer_id);
    if (payer) payer.paid += safeInt(e.amount_cents);
    for (const s of e.shares || []) {
      const row = map.get(s.member_id);
      if (row) row.owed += safeInt(s.cents);
    }
  }
  for (const row of map.values()) row.net = row.paid - row.owed;
  return [...map.values()];
}

/**
 * Équilibrage : nombre minimal de virements recherché (paires exactes d'abord, puis glouton
 * plus gros créancier / plus gros débiteur : au plus n−1 virements).
 */
export function settle(balances) {
  const debtors = balances.filter((b) => b.net < 0).map((b) => ({ id: b.member.id, amt: -b.net }));
  const creditors = balances.filter((b) => b.net > 0).map((b) => ({ id: b.member.id, amt: b.net }));
  const transfers = [];
  // 1. paires de montants identiques
  for (const d of debtors) {
    const c = creditors.find((x) => x.amt === d.amt && x.amt > 0);
    if (c && d.amt > 0) {
      transfers.push({ from: d.id, to: c.id, cents: d.amt });
      c.amt = 0; d.amt = 0;
    }
  }
  // 2. glouton
  const D = debtors.filter((d) => d.amt > 0);
  const C = creditors.filter((c) => c.amt > 0);
  while (D.length && C.length) {
    D.sort((a, b) => b.amt - a.amt);
    C.sort((a, b) => b.amt - a.amt);
    const d = D[0];
    const c = C[0];
    const x = Math.min(d.amt, c.amt);
    transfers.push({ from: d.id, to: c.id, cents: x });
    d.amt -= x; c.amt -= x;
    if (d.amt === 0) D.shift();
    if (c.amt === 0) C.shift();
  }
  return transfers;
}

/** Statistiques de dépenses (remboursements exclus). */
export function spendingStats(expenses, members) {
  const real = expenses.filter((e) => !e.is_transfer && e.category !== 'remboursement');
  const byCategory = {};
  for (const e of real) byCategory[e.category] = (byCategory[e.category] || 0) + safeInt(e.amount_cents);
  const consumption = new Map(members.map((m) => [m.id, 0]));
  for (const e of real) {
    for (const s of e.shares || []) if (consumption.has(s.member_id)) consumption.set(s.member_id, consumption.get(s.member_id) + safeInt(s.cents));
  }
  return {
    total: sum(real.map((e) => e.amount_cents)),
    collective: sum(real.filter((e) => e.scope === 'collective').map((e) => e.amount_cents)),
    personal: sum(real.filter((e) => e.scope === 'personal').map((e) => e.amount_cents)),
    byCategory,
    consumption, // part réellement consommée par chacun (collectif + personnel)
    count: real.length,
  };
}

/** Dépense de remboursement : le débiteur paie, le créancier « consomme » le montant. */
export function makeSettlementExpense(fromId, toId, cents, createdBy, dateIso) {
  return {
    title: 'Remboursement',
    amount_cents: safeInt(cents),
    spent_on: dateIso,
    payer_id: fromId,
    category: 'remboursement',
    description: null,
    scope: 'collective',
    split_mode: 'custom',
    shares: [{ member_id: toId, cents: safeInt(cents) }],
    is_transfer: true,
    created_by: createdBy,
  };
}
