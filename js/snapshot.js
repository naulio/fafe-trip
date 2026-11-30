// Export / import JSON (sauvegarde complète) et export CSV des dépenses.
import { safeInt } from './money.js';

export const SNAPSHOT_APP = 'fafe-trip';
export const SNAPSHOT_VERSION = 1;
const TABLES = ['members', 'funds', 'contributions', 'expenses', 'checklist_items', 'checklist_checks', 'plan_items'];
const DOC_KEYS = ['settings', 'transport', 'budget', 'menus', 'planning', 'guide'];

const strip = (row, keys) => Object.fromEntries(keys.filter((k) => row[k] !== undefined).map((k) => [k, row[k]]));
const COLS = {
  members: ['id', 'slot', 'display_name', 'role', 'goal_cents', 'savings_plan', 'color'],
  funds: ['id', 'member_id', 'kind', 'status', 'amount_cents', 'label', 'note', 'entry_date'],
  contributions: ['id', 'member_id', 'amount_cents', 'contributed_on', 'status', 'comment', 'confirmed_by'],
  expenses: ['id', 'title', 'amount_cents', 'spent_on', 'payer_id', 'category', 'description', 'scope', 'split_mode', 'shares', 'is_transfer', 'created_by'],
  checklist_items: ['id', 'list_id', 'section', 'label', 'personal', 'assignee_id', 'position', 'created_by'],
  checklist_checks: ['item_id', 'member_id', 'checked_at'],
  plan_items: ['id', 'day', 'time', 'title', 'place', 'budget_cents', 'participant_ids', 'notes', 'position', 'created_by'],
};

export function buildSnapshot(state, nowIso = new Date().toISOString()) {
  const snap = {
    app: SNAPSHOT_APP,
    schemaVersion: SNAPSHOT_VERSION,
    exportedAt: nowIso,
    group: { name: state.group ? state.group.name : 'Fafe Trip' },
    docs: {},
  };
  for (const t of TABLES) snap[t] = (state[t] || []).map((r) => strip(r, COLS[t]));
  for (const k of DOC_KEYS) if (state.docs && state.docs[k]) snap.docs[k] = state.docs[k].data;
  return snap;
}

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

/** Vérifie une sauvegarde avant import. */
export function validateSnapshot(obj) {
  const errors = [];
  const warnings = [];
  if (!isObj(obj)) return { ok: false, errors: ['Fichier JSON invalide'], warnings, counts: {} };
  if (obj.app !== SNAPSHOT_APP) errors.push('Ce fichier ne provient pas de Fafe Trip');
  if (safeInt(obj.schemaVersion) !== SNAPSHOT_VERSION) errors.push(`Version de sauvegarde non prise en charge (${obj.schemaVersion})`);
  for (const t of TABLES) if (obj[t] !== undefined && !Array.isArray(obj[t])) errors.push(`Section « ${t} » invalide`);
  if (obj.docs !== undefined && !isObj(obj.docs)) errors.push('Section « docs » invalide');
  if (errors.length) return { ok: false, errors, warnings, counts: {} };

  const members = obj.members || [];
  const memberIds = new Set(members.map((m) => m.id));
  if (!members.length) errors.push('Aucun participant dans la sauvegarde');
  const slots = members.map((m) => safeInt(m.slot));
  if (slots.some((s) => s < 1)) errors.push('Numéro de place invalide');
  if (new Set(slots).size !== slots.length) errors.push('Numéros de place en double');

  const ref = (id) => memberIds.has(id);
  (obj.funds || []).forEach((f, i) => {
    if (!ref(f.member_id)) errors.push(`Fonds #${i + 1} : participant inconnu`);
    if (!(safeInt(f.amount_cents) >= 0)) errors.push(`Fonds #${i + 1} : montant invalide`);
    if (!['confirmed', 'planned', 'hypothetical'].includes(f.status)) errors.push(`Fonds #${i + 1} : statut invalide`);
  });
  (obj.contributions || []).forEach((c, i) => {
    if (!ref(c.member_id)) errors.push(`Cagnotte #${i + 1} : participant inconnu`);
    if (!(safeInt(c.amount_cents) > 0)) errors.push(`Cagnotte #${i + 1} : montant invalide`);
  });
  (obj.expenses || []).forEach((e, i) => {
    if (!ref(e.payer_id)) errors.push(`Dépense #${i + 1} : payeur inconnu`);
    const shares = Array.isArray(e.shares) ? e.shares : [];
    if (!shares.length) errors.push(`Dépense #${i + 1} : répartition vide`);
    if (shares.some((s) => !ref(s.member_id))) errors.push(`Dépense #${i + 1} : participant inconnu`);
    const tot = shares.reduce((a, s) => a + safeInt(s.cents), 0);
    if (tot !== safeInt(e.amount_cents)) errors.push(`Dépense #${i + 1} : parts ≠ montant`);
  });
  const itemIds = new Set((obj.checklist_items || []).map((i) => i.id));
  (obj.checklist_checks || []).forEach((c, i) => {
    if (!itemIds.has(c.item_id) || !ref(c.member_id)) warnings.push(`Coche #${i + 1} ignorée (référence inconnue)`);
  });
  (obj.plan_items || []).forEach((p, i) => {
    if (!(safeInt(p.day) >= 1)) errors.push(`Planning #${i + 1} : jour invalide`);
  });
  const counts = Object.fromEntries(TABLES.map((t) => [t, (obj[t] || []).length]));
  counts.docs = Object.keys(obj.docs || {}).filter((k) => DOC_KEYS.includes(k)).length;
  return { ok: errors.length === 0, errors: errors.slice(0, 12), warnings: warnings.slice(0, 6), counts };
}

/**
 * Adapte une sauvegarde aux participants du groupe cible (appariement par numéro de place)
 * et régénère tous les identifiants. Retourne { data, unmatched }.
 */
export function remapSnapshot(snap, targetMembers, uuid = () => crypto.randomUUID()) {
  const bySlot = new Map(targetMembers.map((m) => [safeInt(m.slot), m]));
  const memberMap = new Map();
  const unmatched = [];
  for (const m of snap.members || []) {
    const target = bySlot.get(safeInt(m.slot));
    if (target) memberMap.set(m.id, target.id);
    else unmatched.push(m);
  }
  const mm = (id) => (id == null ? null : memberMap.get(id) ?? null);
  const itemMap = new Map((snap.checklist_items || []).map((i) => [i.id, uuid()]));

  const data = {
    members: (snap.members || []).filter((m) => memberMap.has(m.id)).map((m) => ({ ...m, id: memberMap.get(m.id) })),
    funds: (snap.funds || []).filter((f) => mm(f.member_id)).map((f) => ({ ...f, id: uuid(), member_id: mm(f.member_id) })),
    contributions: (snap.contributions || []).filter((c) => mm(c.member_id)).map((c) => ({ ...c, id: uuid(), member_id: mm(c.member_id), confirmed_by: mm(c.confirmed_by) })),
    expenses: (snap.expenses || [])
      .filter((e) => mm(e.payer_id) && (e.shares || []).every((s) => mm(s.member_id)))
      .map((e) => ({ ...e, id: uuid(), payer_id: mm(e.payer_id), created_by: mm(e.created_by), shares: e.shares.map((s) => ({ member_id: mm(s.member_id), cents: safeInt(s.cents) })) })),
    checklist_items: (snap.checklist_items || []).map((i) => ({ ...i, id: itemMap.get(i.id), assignee_id: mm(i.assignee_id), created_by: mm(i.created_by) })),
    checklist_checks: (snap.checklist_checks || []).filter((c) => itemMap.has(c.item_id) && mm(c.member_id)).map((c) => ({ ...c, item_id: itemMap.get(c.item_id), member_id: mm(c.member_id) })),
    plan_items: (snap.plan_items || []).map((p) => ({ ...p, id: uuid(), participant_ids: (p.participant_ids || []).map(mm).filter(Boolean), created_by: mm(p.created_by) })),
    docs: { ...(snap.docs || {}) },
  };
  const droppedExpenses = (snap.expenses || []).length - data.expenses.length;
  return { data, unmatched, droppedExpenses };
}

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const euros = (c) => (safeInt(c) / 100).toFixed(2).replace('.', ',');

/** CSV (séparateur « ; », décimales « , », BOM UTF-8) compatible Excel FR. */
export function expensesCSV(expenses, members, categories) {
  const name = new Map(members.map((m) => [m.id, m.display_name]));
  const cat = new Map(categories.map((c) => [c.id, c.label]));
  cat.set('remboursement', 'Remboursement');
  const header = ['Date', 'Nom', 'Montant (€)', 'Payeur', 'Catégorie', 'Type', 'Répartition', 'Participants (parts €)', 'Description'];
  const rows = [...expenses]
    .sort((a, b) => String(a.spent_on).localeCompare(String(b.spent_on)))
    .map((e) => [
      e.spent_on,
      e.title,
      euros(e.amount_cents),
      name.get(e.payer_id) || '?',
      cat.get(e.category) || e.category,
      e.scope === 'personal' ? 'Personnelle' : 'Collective',
      e.split_mode === 'custom' ? 'Personnalisée' : 'Équitable',
      (e.shares || []).map((s) => `${name.get(s.member_id) || '?'}: ${euros(s.cents)}`).join(' | '),
      e.description || '',
    ]);
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n');
}
