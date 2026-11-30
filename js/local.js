// Adaptateur « mode local » : mêmes opérations que Supabase, stockées dans localStorage.
// Données limitées à cet appareil (synchronisées entre onglets du même navigateur uniquement).
import { validateExpense } from './ledger.js';

const KEY = 'fafe:local:db';
const TABLES = ['groups', 'members', 'funds', 'contributions', 'expenses', 'checklist_items', 'checklist_checks', 'plan_items', 'shared_docs'];
export const LOCAL_USER_ID = 'local-user';

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = (Math.random() * 16) | 0;
  return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
}));
const now = () => new Date().toISOString();
const clone = (x) => JSON.parse(JSON.stringify(x));
const matches = (row, match) => Object.entries(match).every(([k, v]) => row[k] === v);

function emptyDb() {
  return Object.fromEntries(TABLES.map((t) => [t, []]));
}

export function createLocalAdapter() {
  let db = load();
  let listener = null;

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      const base = emptyDb();
      if (parsed) for (const t of TABLES) if (Array.isArray(parsed[t])) base[t] = parsed[t];
      return base;
    } catch {
      return emptyDb();
    }
  }
  function persist(tables) {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch (e) {
      throw new Error('Stockage local plein ou indisponible');
    }
    if (listener) tables.forEach((t) => listener(t));
  }
  const onStorage = (e) => {
    if (e.key !== KEY) return;
    db = load();
    if (listener) TABLES.forEach((t) => listener(t));
  };

  function genCode() {
    const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const b = new Uint8Array(10);
    crypto.getRandomValues(b);
    return [...b].map((x) => a[x % 32]).join('');
  }

  function checkRow(table, row) {
    if (table === 'expenses') {
      const ids = db.members.filter((m) => m.group_id === row.group_id).map((m) => m.id);
      const errors = validateExpense(row, ids);
      if (errors.length) throw new Error(errors[0]);
    }
  }

  const rpcs = {
    create_group({ p_name, p_display_name, p_slots = 13 }) {
      const gid = uuid();
      db.groups.push({ id: gid, name: p_name, join_code: genCode(), owner_id: LOCAL_USER_ID, created_at: now(), updated_at: now() });
      for (let i = 1; i <= p_slots; i++) {
        db.members.push({
          id: uuid(), group_id: gid, slot: i, user_id: i === 1 ? LOCAL_USER_ID : null,
          display_name: i === 1 ? (p_display_name || 'Participant 1') : `Participant ${i}`,
          role: i === 1 ? 'owner' : 'member', goal_cents: 60000, savings_plan: {}, color: null, created_at: now(), updated_at: now(),
        });
      }
      persist(['groups', 'members']);
      return gid;
    },
    regenerate_join_code({ p_group }) {
      const g = db.groups.find((x) => x.id === p_group);
      g.join_code = genCode();
      persist(['groups']);
      return g.join_code;
    },
    set_member_role({ p_member, p_role }) {
      const m = db.members.find((x) => x.id === p_member);
      if (m.role === 'owner') throw new Error('Le rôle du propriétaire ne peut pas changer');
      m.role = p_role;
      persist(['members']);
    },
    release_member({ p_member }) {
      const m = db.members.find((x) => x.id === p_member);
      if (m.role === 'owner') throw new Error('Le propriétaire ne peut pas quitter le groupe');
      m.user_id = null; m.role = 'member';
      persist(['members']);
    },
    add_member_slot({ p_group, p_name }) {
      const slots = db.members.filter((m) => m.group_id === p_group).map((m) => m.slot);
      const slot = Math.max(0, ...slots) + 1;
      if (slot > 60) throw new Error('Nombre maximal de participants atteint');
      const id = uuid();
      db.members.push({ id, group_id: p_group, slot, user_id: null, display_name: p_name || `Participant ${slot}`, role: 'member', goal_cents: 60000, savings_plan: {}, color: null, created_at: now(), updated_at: now() });
      persist(['members']);
      return id;
    },
    remove_member_slot({ p_member }) {
      const m = db.members.find((x) => x.id === p_member);
      if (!m) throw new Error('Participant introuvable');
      if (m.user_id) throw new Error('Place occupée : libérez-la d\'abord');
      const used = db.funds.some((f) => f.member_id === m.id) || db.contributions.some((c) => c.member_id === m.id)
        || db.expenses.some((e) => e.payer_id === m.id || (e.shares || []).some((s) => s.member_id === m.id));
      if (used) throw new Error('Ce participant a des données (fonds, cagnotte ou dépenses)');
      db.members = db.members.filter((x) => x.id !== m.id);
      db.checklist_checks = db.checklist_checks.filter((c) => c.member_id !== m.id);
      persist(['members', 'checklist_checks']);
    },
    set_contribution_status({ p_id, p_status, _me }) {
      const c = db.contributions.find((x) => x.id === p_id);
      c.status = p_status;
      c.confirmed_by = p_status === 'confirmed' ? _me : null;
      c.updated_at = now();
      persist(['contributions']);
    },
    restore_snapshot({ p_group, p_data }) {
      const backup = clone(db);
      try {
        for (const s of p_data.members || []) {
          const m = db.members.find((x) => x.id === s.id && x.group_id === p_group);
          if (m) Object.assign(m, { display_name: s.display_name || m.display_name, goal_cents: s.goal_cents ?? m.goal_cents, savings_plan: s.savings_plan || {}, color: s.color ?? null });
        }
        for (const t of ['funds', 'contributions', 'expenses', 'checklist_items', 'checklist_checks', 'plan_items', 'shared_docs']) {
          db[t] = db[t].filter((r) => r.group_id !== p_group);
        }
        const add = (t, rows) => rows.forEach((r) => {
          const row = { ...r, group_id: p_group, created_at: now(), updated_at: now() };
          checkRow(t, row);
          db[t].push(row);
        });
        add('funds', p_data.funds || []);
        add('contributions', p_data.contributions || []);
        add('expenses', p_data.expenses || []);
        add('checklist_items', p_data.checklist_items || []);
        add('checklist_checks', p_data.checklist_checks || []);
        add('plan_items', p_data.plan_items || []);
        Object.entries(p_data.docs || {}).forEach(([key, data]) => db.shared_docs.push({ group_id: p_group, key, data, version: 1, updated_at: now() }));
        persist(TABLES);
      } catch (e) {
        db = backup;
        throw e;
      }
    },
    delete_group({ p_group }) {
      for (const t of TABLES) db[t] = db[t].filter((r) => (t === 'groups' ? r.id !== p_group : r.group_id !== p_group));
      persist(TABLES);
    },
  };

  return {
    mode: 'local',
    userId: LOCAL_USER_ID,
    async listGroups() {
      return db.groups.map((g) => ({ id: g.id, name: g.name }));
    },
    async loadGroup(gid) {
      const group = db.groups.find((g) => g.id === gid);
      if (!group) throw new Error('Groupe introuvable');
      const pick = (t) => clone(db[t].filter((r) => r.group_id === gid));
      const docs = {};
      for (const d of pick('shared_docs')) docs[d.key] = { data: d.data, version: d.version };
      return {
        group: clone(group),
        members: pick('members').sort((a, b) => a.slot - b.slot),
        funds: pick('funds'),
        contributions: pick('contributions'),
        expenses: pick('expenses'),
        checklist_items: pick('checklist_items'),
        checklist_checks: pick('checklist_checks'),
        plan_items: pick('plan_items'),
        docs,
      };
    },
    async loadTable(gid, table) {
      if (table === 'shared_docs') {
        const docs = {};
        for (const d of db.shared_docs.filter((r) => r.group_id === gid)) docs[d.key] = { data: clone(d.data), version: d.version };
        return docs;
      }
      if (table === 'groups') return clone(db.groups.find((g) => g.id === gid));
      const rows = clone(db[table].filter((r) => r.group_id === gid));
      return table === 'members' ? rows.sort((a, b) => a.slot - b.slot) : rows;
    },
    async insert(table, row) {
      const r = { id: row.id || (table === 'checklist_checks' ? undefined : uuid()), created_at: now(), updated_at: now(), ...row };
      if (table === 'checklist_checks') {
        delete r.id;
        if (db.checklist_checks.some((c) => c.item_id === r.item_id && c.member_id === r.member_id)) return r;
        r.checked_at = now();
      }
      checkRow(table, r);
      db[table].push(r);
      persist([table]);
      return clone(r);
    },
    async insertMany(table, rows) {
      const out = rows.map((row) => ({ id: row.id || uuid(), created_at: now(), updated_at: now(), ...row }));
      out.forEach((r) => checkRow(table, r));
      db[table].push(...out);
      persist([table]);
      return clone(out);
    },
    async update(table, match, patch) {
      const row = db[table].find((r) => matches(r, match));
      if (!row) throw new Error('Élément introuvable (supprimé entre-temps ?)');
      const next = { ...row, ...patch, updated_at: now() };
      checkRow(table, next);
      Object.assign(row, next);
      persist([table]);
      return clone(row);
    },
    async remove(table, match) {
      const before = db[table].length;
      db[table] = db[table].filter((r) => !matches(r, match));
      if (table === 'checklist_items') db.checklist_checks = db.checklist_checks.filter((c) => c.item_id !== match.id);
      if (db[table].length !== before) persist(table === 'checklist_items' ? [table, 'checklist_checks'] : [table]);
    },
    async removeIn(table, column, values, extraMatch = {}) {
      const set = new Set(values);
      db[table] = db[table].filter((r) => !(set.has(r[column]) && matches(r, extraMatch)));
      persist([table]);
    },
    async rpc(name, args) {
      if (!rpcs[name]) throw new Error(`Fonction inconnue : ${name}`);
      return rpcs[name](args);
    },
    async saveDoc(gid, key, data, baseVersion) {
      const cur = db.shared_docs.find((d) => d.group_id === gid && d.key === key);
      if (cur && cur.version !== baseVersion) throw Object.assign(new Error('Document modifié ailleurs'), { code: 'conflict' });
      if (!cur && baseVersion) throw Object.assign(new Error('Document modifié ailleurs'), { code: 'conflict' });
      if (cur) { cur.data = clone(data); cur.version += 1; cur.updated_at = now(); }
      else db.shared_docs.push({ group_id: gid, key, data: clone(data), version: 1, updated_at: now() });
      persist(['shared_docs']);
      return cur ? cur.version : 1;
    },
    subscribe(gid, onTable) {
      listener = onTable;
      window.addEventListener('storage', onStorage);
      return () => {
        listener = null;
        window.removeEventListener('storage', onStorage);
      };
    },
    async wipe() {
      localStorage.removeItem(KEY);
      db = emptyDb();
    },
  };
}
