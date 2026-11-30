// Adaptateur Supabase : client, lecture/écriture, Realtime, reconnexion automatique.
import { CONFIG, isRemoteConfigured } from './config.js';

let clientPromise = null;

/** Client Supabase (chargé à la demande depuis le CDN). */
export function getClient() {
  if (!isRemoteConfigured()) return Promise.resolve(null);
  if (!clientPromise) {
    clientPromise = import(CONFIG.SUPABASE_JS_URL)
      .then((mod) => mod.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'fafe-auth' },
        realtime: { params: { eventsPerSecond: 10 } },
      }))
      .catch((e) => {
        clientPromise = null;
        throw new Error(`Impossible de charger Supabase (${e.message}). Vérifiez votre connexion.`);
      });
  }
  return clientPromise;
}

const REALTIME_TABLES = ['members', 'funds', 'contributions', 'expenses', 'checklist_items', 'checklist_checks', 'plan_items', 'shared_docs'];

/** Traduit les erreurs Supabase/PostgREST en messages compréhensibles. */
export function humanError(err) {
  if (!err) return new Error('Erreur inconnue');
  const msg = String(err.message || err.error_description || err);
  let text = msg;
  let code = err.code;
  if (/CONFLICT/.test(msg)) { text = 'Document modifié par un autre participant'; code = 'conflict'; }
  else if (/row-level security|permission denied|not authorized/i.test(msg)) text = 'Action non autorisée pour votre profil';
  else if (/Failed to fetch|NetworkError|fetch failed|Load failed/i.test(msg)) { text = 'Connexion impossible : vérifiez votre réseau'; code = 'network'; }
  else if (/JWT expired/i.test(msg)) text = 'Session expirée : reconnectez-vous';
  else if (/Invalid login credentials/i.test(msg)) text = 'E-mail ou mot de passe incorrect';
  else if (/Email not confirmed/i.test(msg)) text = 'E-mail non confirmé : ouvrez le lien reçu par e-mail';
  else if (/User already registered/i.test(msg)) text = 'Un compte existe déjà avec cet e-mail';
  else if (/Password should be at least/i.test(msg)) text = 'Mot de passe trop court (8 caractères minimum)';
  else if (/rate limit/i.test(msg)) text = 'Trop de tentatives, patientez quelques minutes';
  return Object.assign(new Error(text), { code, original: msg });
}

async function run(q) {
  const { data, error } = await q;
  if (error) throw humanError(error);
  return data;
}

/**
 * hooks.onStatus(status, detail) : 'live' | 'connecting' | 'reconnecting' | 'offline'
 */
export function createRemoteAdapter(client, user, hooks = {}) {
  let channel = null;
  let retry = 0;
  let retryTimer = null;
  let stopped = false;
  let currentGid = null;
  let onTableCb = null;

  const status = (s, d) => hooks.onStatus && hooks.onStatus(s, d);

  function connect() {
    if (stopped || !currentGid) return;
    if (channel) client.removeChannel(channel);
    status('connecting');
    channel = client.channel(`group-${currentGid}-${Date.now()}`);
    for (const t of REALTIME_TABLES) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table: t, filter: `group_id=eq.${currentGid}` }, () => onTableCb && onTableCb(t));
      // Les suppressions ne sont pas filtrables côté Realtime : on écoute sans filtre puis on recharge.
      channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table: t }, () => onTableCb && onTableCb(t));
    }
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'groups', filter: `id=eq.${currentGid}` }, () => onTableCb && onTableCb('groups'));
    channel.subscribe((s) => {
      if (s === 'SUBSCRIBED') {
        const wasRetry = retry > 0;
        retry = 0;
        status('live');
        if (wasRetry && onTableCb) onTableCb('*'); // rattrapage des événements manqués
      } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') {
        if (stopped) return;
        status(navigator.onLine ? 'reconnecting' : 'offline');
        scheduleReconnect();
      }
    });
  }

  function scheduleReconnect() {
    clearTimeout(retryTimer);
    const delay = Math.min(30000, 1000 * 2 ** retry);
    retry += 1;
    retryTimer = setTimeout(connect, delay);
  }

  return {
    mode: 'remote',
    userId: user.id,
    client,
    async listGroups() {
      const rows = await run(client.from('members').select('group_id, role, groups(id, name)').eq('user_id', user.id));
      return rows.filter((r) => r.groups).map((r) => ({ id: r.groups.id, name: r.groups.name, role: r.role }));
    },
    async loadGroup(gid) {
      const [group, members, funds, contributions, expenses, checklist_items, checklist_checks, plan_items, docs] = await Promise.all([
        this.loadTable(gid, 'groups'),
        ...['members', 'funds', 'contributions', 'expenses', 'checklist_items', 'checklist_checks', 'plan_items', 'shared_docs'].map((t) => this.loadTable(gid, t)),
      ]);
      return { group, members, funds, contributions, expenses, checklist_items, checklist_checks, plan_items, docs };
    },
    async loadTable(gid, table) {
      if (table === 'groups') return run(client.from('groups').select('*').eq('id', gid).single());
      if (table === 'shared_docs') {
        const rows = await run(client.from('shared_docs').select('key, data, version, updated_at').eq('group_id', gid));
        return Object.fromEntries(rows.map((d) => [d.key, { data: d.data, version: d.version }]));
      }
      let q = client.from(table).select('*').eq('group_id', gid);
      if (table === 'members') q = q.order('slot');
      if (table === 'checklist_items' || table === 'plan_items') q = q.order('position');
      if (table === 'expenses') q = q.order('spent_on', { ascending: false });
      return run(q.limit(5000));
    },
    async insert(table, row) {
      if (table === 'checklist_checks') {
        const { error } = await client.from(table).upsert(row, { onConflict: 'item_id,member_id', ignoreDuplicates: true });
        if (error) throw humanError(error);
        return row;
      }
      return run(client.from(table).insert(row).select().single());
    },
    async insertMany(table, rows) {
      if (!rows.length) return [];
      return run(client.from(table).insert(rows).select());
    },
    async update(table, match, patch) {
      return run(client.from(table).update(patch).match(match).select().single());
    },
    async remove(table, match) {
      return run(client.from(table).delete().match(match));
    },
    async removeIn(table, column, values, extraMatch = {}) {
      if (!values.length) return null;
      let q = client.from(table).delete().in(column, values);
      if (Object.keys(extraMatch).length) q = q.match(extraMatch);
      return run(q);
    },
    async rpc(name, args) {
      const clean = Object.fromEntries(Object.entries(args).filter(([k]) => !k.startsWith('_')));
      return run(client.rpc(name, clean));
    },
    async saveDoc(gid, key, data, baseVersion) {
      return run(client.rpc('save_doc', { p_group: gid, p_key: key, p_data: data, p_base_version: baseVersion || 0 }));
    },
    subscribe(gid, onTable) {
      stopped = false;
      currentGid = gid;
      onTableCb = onTable;
      connect();
      const online = () => { retry = 0; connect(); onTable('*'); };
      const offline = () => status('offline');
      window.addEventListener('online', online);
      window.addEventListener('offline', offline);
      return () => {
        stopped = true;
        clearTimeout(retryTimer);
        window.removeEventListener('online', online);
        window.removeEventListener('offline', offline);
        if (channel) client.removeChannel(channel);
        channel = null;
      };
    },
  };
}
