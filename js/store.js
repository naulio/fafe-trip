// État central, permissions (miroir des règles RLS), actions et synchronisation.
import { tripDates, todayISO } from './finance.js';
import { validateExpense, makeSettlementExpense } from './ledger.js';
import { buildSnapshot, remapSnapshot } from './snapshot.js';

export const DATA_TABLES = ['members', 'funds', 'contributions', 'expenses', 'checklist_items', 'checklist_checks', 'plan_items'];
const MEMBER_DOCS = ['menus', 'planning', 'guide'];

export const state = {
  defaults: null,
  mode: null, // 'local' | 'remote'
  user: null,
  group: null,
  meId: null,
  members: [],
  funds: [],
  contributions: [],
  expenses: [],
  checklist_items: [],
  checklist_checks: [],
  plan_items: [],
  docs: {},
  drafts: {},
  sync: { status: 'idle', lastSyncAt: null, fromCache: false, unsaved: 0 },
  kicked: false,
};

// ---------- Préférences (localStorage, non sensibles) ----------
export const prefs = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(`fafe:pref:${key}`);
      return raw == null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  },
  set(key, value) {
    try {
      if (value === undefined || value === null) localStorage.removeItem(`fafe:pref:${key}`);
      else localStorage.setItem(`fafe:pref:${key}`, JSON.stringify(value));
    } catch { /* stockage indisponible : préférence non mémorisée */ }
  },
};

// ---------- Abonnements ----------
const listeners = new Set();
let emitQueued = false;
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function emit() {
  if (emitQueued) return;
  emitQueued = true;
  queueMicrotask(() => { emitQueued = false; listeners.forEach((f) => f(state)); });
}
let notify = () => {};
export function onNotify(fn) { notify = fn; }

// ---------- Adaptateur ----------
let adapter = null;
let unsubscribe = null;
export const getAdapter = () => adapter;

const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
const isPlainObject = (x) => x && typeof x === 'object' && !Array.isArray(x);
export function deepMerge(base, over) {
  if (!isPlainObject(base) || !isPlainObject(over)) return over === undefined ? clone(base) : clone(over);
  const out = clone(base);
  for (const [k, v] of Object.entries(over)) out[k] = isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v) : clone(v);
  return out;
}

export async function openGroup(a, gid) {
  closeGroup();
  adapter = a;
  state.mode = a.mode;
  state.kicked = false;
  state.sync.status = a.mode === 'local' ? 'local' : 'connecting';
  try {
    const data = await a.loadGroup(gid);
    applyAll(data);
    state.sync.fromCache = false;
    state.sync.lastSyncAt = Date.now();
    saveCache();
  } catch (e) {
    const cached = a.mode === 'remote' ? readCache(gid) : null;
    if (!cached) throw e;
    applyAll(cached.data);
    state.sync = { ...state.sync, status: 'offline', fromCache: true, lastSyncAt: cached.savedAt };
  }
  state.drafts = {};
  for (const key of ['budget', 'transport', 'settings']) {
    const d = prefs.get(draftKey(key));
    if (d) state.drafts[key] = d;
  }
  prefs.set('lastGroup', { id: gid, mode: a.mode });
  resolveMe();
  unsubscribe = a.subscribe(gid, onTableChanged);
  emit();
}

export function closeGroup() {
  if (unsubscribe) unsubscribe();
  unsubscribe = null;
  Object.values(refreshTimers).forEach(clearTimeout);
  Object.assign(state, { group: null, meId: null, members: [], funds: [], contributions: [], expenses: [], checklist_items: [], checklist_checks: [], plan_items: [], docs: {}, drafts: {} });
  localEdits = {};
}

function applyAll(data) {
  state.group = data.group;
  for (const t of DATA_TABLES) state[t] = data[t] || [];
  state.docs = data.docs || {};
}

function resolveMe() {
  if (!state.group) return;
  if (state.mode === 'local') {
    const acting = prefs.get(`acting:${state.group.id}`);
    const m = state.members.find((x) => x.id === acting) || state.members.find((x) => x.role === 'owner') || state.members[0];
    state.meId = m ? m.id : null;
  } else {
    const m = state.members.find((x) => x.user_id === adapter.userId);
    state.meId = m ? m.id : null;
    if (!m && state.group) state.kicked = true;
  }
}

export function setActingMember(id) {
  if (state.mode !== 'local') return;
  prefs.set(`acting:${state.group.id}`, id);
  state.meId = id;
  emit();
}

export function setSyncStatus(s) {
  if (state.mode !== 'remote') return;
  state.sync.status = s;
  if (s === 'live') state.sync.fromCache = false;
  emit();
}

// ---------- Rafraîchissement (Realtime) ----------
const refreshTimers = {};
function onTableChanged(table) {
  clearTimeout(refreshTimers[table]);
  refreshTimers[table] = setTimeout(() => refresh(table), table === '*' ? 50 : 180);
}

export async function refresh(table = '*') {
  if (!adapter || !state.group) return;
  const gid = state.group.id;
  try {
    if (table === '*') {
      const data = await adapter.loadGroup(gid);
      if (!state.group || state.group.id !== gid) return;
      applyAll(data);
    } else if (table === 'groups') {
      state.group = await adapter.loadTable(gid, 'groups');
    } else if (table === 'shared_docs') {
      state.docs = await adapter.loadTable(gid, 'shared_docs');
    } else if (DATA_TABLES.includes(table)) {
      state[table] = await adapter.loadTable(gid, table);
    }
    state.sync.lastSyncAt = Date.now();
    state.sync.fromCache = false;
    resolveMe();
    saveCacheSoon();
    emit();
  } catch (e) {
    if (e.code === 'network') setSyncStatus('offline');
  }
}

// ---------- Cache hors ligne (lecture seule) ----------
const cacheKey = (gid) => `fafe:cache:${gid}`;
let cacheTimer = null;
function saveCacheSoon() { clearTimeout(cacheTimer); cacheTimer = setTimeout(saveCache, 800); }
function saveCache() {
  if (state.mode !== 'remote' || !state.group) return;
  try {
    const data = { group: state.group, docs: state.docs };
    for (const t of DATA_TABLES) data[t] = state[t];
    localStorage.setItem(cacheKey(state.group.id), JSON.stringify({ savedAt: Date.now(), data }));
  } catch { /* cache facultatif */ }
}
function readCache(gid) {
  try { return JSON.parse(localStorage.getItem(cacheKey(gid))); } catch { return null; }
}
export function clearCaches() {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith('fafe:cache:')).forEach((k) => localStorage.removeItem(k));
  } catch { /* rien à nettoyer */ }
}

// ---------- Sélecteurs ----------
export const me = () => state.members.find((m) => m.id === state.meId) || null;
export const memberById = (id) => state.members.find((m) => m.id === id) || null;
export const memberName = (id) => (memberById(id) || {}).display_name || '—';
export const categories = () => state.defaults.expenseCategories;
export const categoryById = (id) => categories().find((c) => c.id === id) || { id, label: id === 'remboursement' ? 'Remboursement' : id, icon: 'arrow-left-right', color: '#7D8794' };

function defaultDoc(key) {
  const d = state.defaults;
  switch (key) {
    case 'settings': return clone(d.trip);
    case 'transport': return clone(d.transport);
    case 'budget': return { scenarios: clone(d.budgetScenarios), active: d.activeBudgetScenario };
    case 'menus': return clone(d.menus);
    case 'planning': return { dayTitles: d.planning.map((p) => p.title) };
    case 'guide': return clone(d.guide);
    default: return {};
  }
}
let localEdits = {};
/** Document partagé = valeurs par défaut complétées par la version du groupe (les tableaux sont remplacés). */
export function doc(key) {
  if (localEdits[key]) return clone(localEdits[key]);
  const stored = state.docs[key] && state.docs[key].data;
  return stored ? deepMerge(defaultDoc(key), stored) : defaultDoc(key);
}
export const workingDoc = (key) => clone(state.drafts[key]) || doc(key);
export const hasDraft = (key) => !!state.drafts[key];
const draftKey = (key) => `draft:${state.group ? state.group.id : 'x'}:${key}`;

export function settings() { return doc('settings'); }
export function dates() { return tripDates(settings()); }
export function today() { return todayISO(); }

// ---------- Permissions (miroir RLS) ----------
export const isAdmin = () => state.mode === 'local' || ['owner', 'admin'].includes((me() || {}).role);
export const isOwner = () => state.mode === 'local' || (me() || {}).role === 'owner';
export const canWrite = () => state.mode === 'local' || (state.sync.status !== 'offline' && navigator.onLine && !state.sync.fromCache);
export const canEditMember = (m) => !!m && (m.id === state.meId || (isAdmin() && !m.user_id));
export const canEditFund = (f) => f.member_id === state.meId;
export const canEditContribution = (c) => c.member_id === state.meId && c.status !== 'confirmed';
export const canEditExpense = (e) => e.created_by === state.meId || (e.scope === 'collective' && isAdmin());
export const canDeleteItem = (i) => i.created_by === state.meId || isAdmin();
export const canEditDoc = (key) => MEMBER_DOCS.includes(key) || isAdmin();

function guard(ok = true, msg = 'Action non autorisée pour votre profil') {
  if (!canWrite()) throw new Error('Hors ligne : lecture seule. Réessayez une fois reconnecté.');
  if (!ok) throw new Error(msg);
  if (!state.meId) throw new Error('Profil introuvable dans ce groupe');
}

function upsertLocal(table, row) {
  if (!row) return;
  const list = state[table];
  const idx = table === 'checklist_checks'
    ? list.findIndex((r) => r.item_id === row.item_id && r.member_id === row.member_id)
    : list.findIndex((r) => r.id === row.id);
  if (idx >= 0) list[idx] = { ...list[idx], ...row };
  else list.push(row);
  emit();
}
function removeLocal(table, pred) {
  state[table] = state[table].filter((r) => !pred(r));
  emit();
}
const gid = () => state.group.id;

// ---------- Documents partagés ----------
const docTimers = {};
const docEditSeq = {};
export function editDoc(key, mutate) {
  const next = workingDoc(key);
  mutate(next);
  if (canEditDoc(key) && !state.drafts[key]) {
    if (!canWrite()) { notify('Hors ligne : modification non enregistrée', 'error'); return; }
    localEdits[key] = next;
    docEditSeq[key] = (docEditSeq[key] || 0) + 1;
    state.sync.unsaved += docTimers[key] ? 0 : 1;
    clearTimeout(docTimers[key]);
    docTimers[key] = setTimeout(() => saveDocNow(key), 700);
  } else {
    state.drafts[key] = next;
    prefs.set(draftKey(key), next);
  }
  emit();
}

async function saveDocNow(key) {
  delete docTimers[key];
  const seq = docEditSeq[key];
  const data = localEdits[key];
  if (!data) return;
  const base = state.docs[key] ? state.docs[key].version : 0;
  try {
    const v = await adapter.saveDoc(gid(), key, data, base);
    state.docs[key] = { data: clone(data), version: v };
    if (docEditSeq[key] === seq) delete localEdits[key];
  } catch (e) {
    if (e.code === 'conflict' || /CONFLICT|modifié/.test(e.message)) {
      delete localEdits[key];
      state.docs = await adapter.loadTable(gid(), 'shared_docs');
      notify('Modifié en même temps par un autre participant : version du groupe rechargée.', 'warning');
    } else {
      notify(`Non enregistré : ${e.message}`, 'error');
      docTimers[key] = setTimeout(() => saveDocNow(key), 5000);
      return;
    }
  } finally {
    if (!docTimers[key]) state.sync.unsaved = Math.max(0, state.sync.unsaved - 1);
    emit();
  }
}

export async function publishDraft(key) {
  guard(canEditDoc(key), 'Publication réservée aux administrateurs');
  const data = state.drafts[key];
  if (!data) return;
  const base = state.docs[key] ? state.docs[key].version : 0;
  const v = await adapter.saveDoc(gid(), key, data, base);
  state.docs[key] = { data: clone(data), version: v };
  discardDraft(key);
}
export function discardDraft(key) {
  delete state.drafts[key];
  prefs.set(draftKey(key), null);
  emit();
}

// ---------- Participants ----------
export async function updateMember(id, patch) {
  const m = memberById(id);
  guard(canEditMember(m));
  const allowed = {};
  for (const k of ['display_name', 'goal_cents', 'savings_plan', 'color']) if (k in patch) allowed[k] = patch[k];
  if ('display_name' in allowed) {
    allowed.display_name = String(allowed.display_name || '').trim().slice(0, 40);
    if (!allowed.display_name) throw new Error('Prénom requis');
  }
  if ('goal_cents' in allowed && !(allowed.goal_cents >= 0)) throw new Error('Objectif invalide');
  upsertLocal('members', await adapter.update('members', { id }, allowed));
}

// ---------- Fonds personnels ----------
export async function addFund(f) {
  guard();
  if (!(f.amount_cents >= 0)) throw new Error('Montant invalide');
  upsertLocal('funds', await adapter.insert('funds', { group_id: gid(), member_id: state.meId, entry_date: today(), ...f }));
}
export async function updateFund(id, patch) {
  const f = state.funds.find((x) => x.id === id);
  guard(f && canEditFund(f));
  upsertLocal('funds', await adapter.update('funds', { id }, patch));
}
export async function deleteFund(id) {
  const f = state.funds.find((x) => x.id === id);
  guard(f && canEditFund(f));
  await adapter.remove('funds', { id });
  removeLocal('funds', (r) => r.id === id);
}

// ---------- Cagnotte ----------
export async function addContribution(c) {
  guard();
  if (!(c.amount_cents > 0)) throw new Error('Montant invalide');
  const status = c.status === 'confirmed' ? 'paid' : c.status;
  upsertLocal('contributions', await adapter.insert('contributions', { group_id: gid(), member_id: state.meId, contributed_on: today(), ...c, status }));
}
export async function updateContribution(id, patch) {
  const c = state.contributions.find((x) => x.id === id);
  guard(c && canEditContribution(c));
  if (patch.status === 'confirmed') throw new Error('La confirmation est faite par un administrateur');
  upsertLocal('contributions', await adapter.update('contributions', { id }, patch));
}
export async function deleteContribution(id) {
  const c = state.contributions.find((x) => x.id === id);
  guard(c && canEditContribution(c));
  await adapter.remove('contributions', { id });
  removeLocal('contributions', (r) => r.id === id);
}
export async function setContributionStatus(id, status) {
  guard(isAdmin(), 'Confirmation réservée aux administrateurs');
  await adapter.rpc('set_contribution_status', { p_id: id, p_status: status, _me: state.meId });
  await refresh('contributions');
}

// ---------- Dépenses ----------
export async function saveExpense(e) {
  const existing = e.id ? state.expenses.find((x) => x.id === e.id) : null;
  guard(existing ? canEditExpense(existing) : true, 'Seul l\'auteur (ou un admin) peut modifier cette dépense');
  const row = {
    title: String(e.title || '').trim().slice(0, 80),
    amount_cents: e.amount_cents,
    spent_on: e.spent_on || today(),
    payer_id: e.payer_id,
    category: e.category,
    description: e.description ? String(e.description).trim().slice(0, 280) : null,
    scope: e.scope,
    split_mode: e.split_mode,
    shares: e.shares,
    is_transfer: !!e.is_transfer,
  };
  if (row.scope === 'personal' && row.payer_id !== state.meId && !existing) throw new Error('Une dépense personnelle se déclare pour soi-même');
  const errors = validateExpense(row, state.members.map((m) => m.id));
  if (errors.length) throw new Error(errors[0]);
  if (existing) upsertLocal('expenses', await adapter.update('expenses', { id: existing.id }, row));
  else upsertLocal('expenses', await adapter.insert('expenses', { ...row, group_id: gid(), created_by: state.meId }));
}
export async function deleteExpense(id) {
  const e = state.expenses.find((x) => x.id === id);
  guard(e && canEditExpense(e), 'Seul l\'auteur (ou un admin) peut supprimer cette dépense');
  await adapter.remove('expenses', { id });
  removeLocal('expenses', (r) => r.id === id);
}
export async function recordSettlement(from, to, cents) {
  guard();
  const row = makeSettlementExpense(from, to, cents, state.meId, today());
  upsertLocal('expenses', await adapter.insert('expenses', { ...row, group_id: gid() }));
}

// ---------- Checklists ----------
export async function addItem({ list_id, section, label, personal, assignee_id }) {
  guard();
  const clean = String(label || '').trim().slice(0, 80);
  if (!clean) throw new Error('Libellé requis');
  const pos = Math.max(0, ...state.checklist_items.filter((i) => i.list_id === list_id).map((i) => i.position)) + 1;
  upsertLocal('checklist_items', await adapter.insert('checklist_items', {
    group_id: gid(), list_id, section: String(section || 'Divers').slice(0, 40), label: clean, personal: !!personal, assignee_id: assignee_id || null, position: pos, created_by: state.meId,
  }));
}
export async function updateItem(id, patch) {
  guard();
  upsertLocal('checklist_items', await adapter.update('checklist_items', { id }, patch));
}
export async function deleteItem(id) {
  const i = state.checklist_items.find((x) => x.id === id);
  guard(i && canDeleteItem(i), 'Seul l\'auteur ou un admin peut supprimer cet élément');
  await adapter.remove('checklist_items', { id });
  removeLocal('checklist_items', (r) => r.id === id);
  removeLocal('checklist_checks', (r) => r.item_id === id);
}
export function isChecked(item, memberId = state.meId) {
  return item.personal
    ? state.checklist_checks.some((c) => c.item_id === item.id && c.member_id === memberId)
    : state.checklist_checks.some((c) => c.item_id === item.id);
}
export async function toggleCheck(item) {
  guard();
  if (isChecked(item)) {
    if (item.personal) {
      await adapter.remove('checklist_checks', { item_id: item.id, member_id: state.meId });
      removeLocal('checklist_checks', (r) => r.item_id === item.id && r.member_id === state.meId);
    } else {
      await adapter.removeIn('checklist_checks', 'item_id', [item.id]);
      removeLocal('checklist_checks', (r) => r.item_id === item.id);
    }
  } else {
    upsertLocal('checklist_checks', await adapter.insert('checklist_checks', { item_id: item.id, member_id: state.meId, group_id: gid() }));
  }
}
export async function resetList(listId) {
  guard();
  const items = state.checklist_items.filter((i) => i.list_id === listId);
  const shared = items.filter((i) => !i.personal).map((i) => i.id);
  const personal = items.filter((i) => i.personal).map((i) => i.id);
  await adapter.removeIn('checklist_checks', 'item_id', shared);
  await adapter.removeIn('checklist_checks', 'item_id', personal, { member_id: state.meId });
  removeLocal('checklist_checks', (r) => shared.includes(r.item_id) || (personal.includes(r.item_id) && r.member_id === state.meId));
}

// ---------- Planning ----------
export async function savePlanItem(p) {
  guard();
  const row = {
    day: p.day, time: p.time || null, title: String(p.title || '').trim().slice(0, 80), place: p.place ? String(p.place).trim().slice(0, 80) : null,
    budget_cents: Math.max(0, p.budget_cents || 0), participant_ids: p.participant_ids || [], notes: p.notes ? String(p.notes).slice(0, 400) : null,
  };
  if (!row.title) throw new Error('Activité requise');
  if (row.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.time)) throw new Error('Heure invalide');
  if (p.id) {
    const prev = state.plan_items.find((x) => x.id === p.id);
    const patch = prev && (prev.time !== row.time || prev.day !== row.day) ? { ...row, position: timeToPos(row.time, row.day) } : row;
    upsertLocal('plan_items', await adapter.update('plan_items', { id: p.id }, patch));
  } else {
    upsertLocal('plan_items', await adapter.insert('plan_items', { ...row, group_id: gid(), position: timeToPos(row.time, row.day), created_by: state.meId }));
  }
}
export async function deletePlanItem(id) {
  guard();
  await adapter.remove('plan_items', { id });
  removeLocal('plan_items', (r) => r.id === id);
}
export async function movePlanItem(id, delta) {
  guard();
  const item = state.plan_items.find((x) => x.id === id);
  const sameDay = state.plan_items.filter((x) => x.day === item.day).sort(sortPlan);
  const idx = sameDay.findIndex((x) => x.id === id);
  const other = sameDay[idx + delta];
  if (!other) return;
  const same = item.position === other.position;
  const a = same ? other.position + (delta > 0 ? 0 : 1) : item.position;
  const b = same ? other.position + (delta > 0 ? 1 : 0) : other.position;
  upsertLocal('plan_items', await adapter.update('plan_items', { id: item.id }, { position: b }));
  upsertLocal('plan_items', await adapter.update('plan_items', { id: other.id }, { position: a }));
}
export const sortPlan = (a, b) => a.position - b.position || (a.time || '99').localeCompare(b.time || '99');
/** Position initiale : ordre chronologique (minutes depuis minuit), sans heure → en fin de journée. */
export function timeToPos(time, day) {
  if (time && /^\d{2}:\d{2}$/.test(time)) return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return 1440 + state.plan_items.filter((x) => x.day === day).length;
}

// ---------- Administration ----------
export async function renameGroup(name) {
  guard(isAdmin());
  const clean = String(name || '').trim().slice(0, 80);
  if (!clean) throw new Error('Nom requis');
  state.group = await adapter.update('groups', { id: gid() }, { name: clean });
  emit();
}
export async function regenerateCode() {
  guard(isAdmin());
  const code = await adapter.rpc('regenerate_join_code', { p_group: gid() });
  state.group = { ...state.group, join_code: code };
  emit();
}
export async function setRole(memberId, role) {
  guard(isOwner(), 'Réservé au propriétaire');
  await adapter.rpc('set_member_role', { p_member: memberId, p_role: role });
  await refresh('members');
}
export async function releaseMember(memberId) {
  guard(isAdmin() || memberId === state.meId);
  await adapter.rpc('release_member', { p_member: memberId });
  await refresh('members');
}
export async function addSlot(name) {
  guard(isAdmin());
  await adapter.rpc('add_member_slot', { p_group: gid(), p_name: name || '' });
  await refresh('members');
}
export async function removeSlot(memberId) {
  guard(isAdmin());
  await adapter.rpc('remove_member_slot', { p_member: memberId });
  await refresh('members');
}
export async function deleteGroup() {
  guard(isOwner(), 'Réservé au propriétaire');
  const id = gid();
  await adapter.rpc('delete_group', { p_group: id });
  closeGroup();
  prefs.set('lastGroup', null);
}

/** Données initiales d'un nouveau groupe (checklists, planning, paramètres) depuis defaults.json. */
export async function seedGroup({ year }) {
  const d = state.defaults;
  const items = [];
  let pos = 0;
  for (const list of d.checklists) for (const sec of list.sections) for (const label of sec.items) {
    items.push({ group_id: gid(), list_id: list.id, section: sec.title, label, personal: !!sec.personal, assignee_id: null, position: pos++, created_by: state.meId });
  }
  await adapter.insertMany('checklist_items', items);
  const plan = d.planning.map((p, i) => (p.activity ? {
    group_id: gid(), day: i + 1, time: p.activity.time, title: p.activity.title, place: p.activity.place,
    budget_cents: p.activity.budgetCents || 0, participant_ids: [], notes: null, position: timeToPos(p.activity.time, i + 1), created_by: state.meId,
  } : null)).filter(Boolean);
  await adapter.insertMany('plan_items', plan);
  await adapter.saveDoc(gid(), 'settings', { ...d.trip, year }, 0);
  await refresh('*');
}

// ---------- Sauvegarde / restauration ----------
export function exportSnapshot() {
  return buildSnapshot(state);
}
export async function importSnapshot(snap) {
  guard(isOwner(), 'Restauration réservée au propriétaire du groupe');
  const { data, unmatched, droppedExpenses } = remapSnapshot(snap, state.members);
  await adapter.rpc('restore_snapshot', { p_group: gid(), p_data: data });
  localEdits = {};
  for (const k of Object.keys(state.drafts)) discardDraft(k);
  await refresh('*');
  return { unmatched, droppedExpenses };
}
