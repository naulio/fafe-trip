// Point d'entrée : démarrage, authentification, navigation, rendu et indicateur de synchronisation.
import { CONFIG, isRemoteConfigured } from './config.js';
import { getClient, createRemoteAdapter } from './supabase.js';
import { showAuthScreen, showOnboarding, showGroupPicker, logo } from './auth.js';
import { createLocalAdapter } from './js/local.js';
import {
  state, subscribe, emit, onNotify, openGroup, closeGroup, setSyncStatus, seedGroup, prefs, refresh,
  canWrite, me, dates, today, clearCaches,
} from './js/store.js';
import { daysUntil } from './js/finance.js';
import { destroyCharts } from './js/charts.js';
import { initEffects, afterRender, dailyCountdown } from './js/effects.js';
import { esc, icon, refreshIcons, toast, relTime, openModal, avatar } from './js/ui.js';
import * as dashboard from './js/views/dashboard.js';
import * as budget from './js/views/budget.js';
import * as pot from './js/views/pot.js';
import * as expenses from './js/views/expenses.js';
import * as transport from './js/views/transport.js';
import * as organisation from './js/views/organisation.js';
import * as guide from './js/views/guide.js';
import * as settingsView from './js/views/settings.js';

const ROUTES = [dashboard, budget, pot, expenses, transport, organisation, guide, settingsView];
const NAV = ROUTES.slice(0, 7);
const MOBILE_MAIN = ['dashboard', 'budget', 'cagnotte', 'depenses'];
const root = document.getElementById('app');

let client = null;
let currentRoute = null;
let lastRenderedRoute = null;
let pendingRender = false;
let rafQueued = false;

// ---------- Thème ----------
function applyTheme(value = prefs.get('theme', 'auto')) {
  if (value === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', value);
  const dark = value === 'dark' || (value === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]').setAttribute('content', dark ? '#0E1116' : '#F6F4EF');
}
function setTheme(value) {
  prefs.set('theme', value);
  applyTheme(value);
  scheduleRender();
}
function toggleTheme() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark'
    || (!document.documentElement.getAttribute('data-theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
  setTheme(dark ? 'light' : 'dark');
}
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyTheme(); scheduleRender(); });

// ---------- Démarrage ----------
async function boot() {
  applyTheme();
  try {
    const res = await fetch(CONFIG.DEFAULTS_URL, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.defaults = await res.json();
  } catch (e) {
    root.innerHTML = `<div class="fatal">${icon('wifi-off')}<h1>Chargement impossible</h1><p>${esc(e.message)}</p><button class="btn btn-primary" onclick="location.reload()">Réessayer</button></div>`;
    refreshIcons(root);
    return;
  }
  const m = location.hash.match(/join=([A-Za-z0-9-]+)/);
  if (m) {
    sessionStorage.setItem('fafe:join', m[1]);
    history.replaceState(null, '', location.pathname);
  }
  onNotify(toast);
  initEffects();
  subscribe(() => scheduleRender());

  const last = prefs.get('lastGroup');
  if (last && last.mode === 'local' && !sessionStorage.getItem('fafe:join')) {
    const a = createLocalAdapter();
    if ((await a.listGroups()).some((g) => g.id === last.id)) return enterGroup(a, last.id);
  }

  if (isRemoteConfigured()) {
    try {
      client = await getClient();
    } catch (e) {
      if (last && last.mode === 'remote' && prefs.get('lastUserId')) return enterGroup(offlineAdapter(prefs.get('lastUserId')), last.id);
      return showAuth(e.message);
    }
    client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') { closeGroup(); state.user = null; clearCaches(); showAuth(); }
      if (event === 'SIGNED_IN' && session && !state.group && !state.user) setTimeout(() => afterLogin(session.user), 0);
      if (event === 'TOKEN_REFRESHED' && state.group) refresh('*');
    });
    const { data } = await client.auth.getSession();
    if (data && data.session) return afterLogin(data.session.user);
  }
  return showAuth();
}

function showAuth(error = null) {
  stopApp();
  showAuthScreen(root, {
    client, defaults: state.defaults, remoteAvailable: !!client, error,
    onLocal: () => startLocal(),
  });
}

async function startLocal() {
  const a = createLocalAdapter();
  const groups = await a.listGroups();
  if (groups.length === 1) return enterGroup(a, groups[0].id);
  if (groups.length > 1) return pickGroup(a, groups);
  return onboarding(a);
}

async function afterLogin(user) {
  state.user = user;
  prefs.set('lastUserId', user.id);
  const a = createRemoteAdapter(client, user, { onStatus: setSyncStatus });
  const last = prefs.get('lastGroup');
  let groups;
  try {
    groups = await a.listGroups();
  } catch (e) {
    if (last && last.mode === 'remote') return enterGroup(a, last.id);
    return showAuth(e.message);
  }
  if (sessionStorage.getItem('fafe:join')) return onboarding(a);
  const target = groups.find((g) => last && g.id === last.id) || (groups.length === 1 ? groups[0] : null);
  if (target) return enterGroup(a, target.id);
  if (groups.length) return pickGroup(a, groups);
  return onboarding(a);
}

function offlineAdapter(userId) {
  const fail = async () => { throw Object.assign(new Error('Hors ligne'), { code: 'network' }); };
  return {
    mode: 'remote', userId, listGroups: fail, loadGroup: fail, loadTable: fail, insert: fail, insertMany: fail, update: fail, remove: fail, removeIn: fail, rpc: fail, saveDoc: fail,
    subscribe() {
      const on = () => location.reload();
      window.addEventListener('online', on);
      return () => window.removeEventListener('online', on);
    },
  };
}

function onboarding(a) {
  stopApp();
  showOnboarding(root, {
    adapter: a, defaults: state.defaults, pendingCode: sessionStorage.getItem('fafe:join'),
    onCreated: async (gid, { year }) => {
      await openGroup(a, gid);
      await seedGroup({ year });
      startApp();
      toast('Groupe créé. Invitez les participants depuis Paramètres.', 'success');
    },
    onJoined: async (gid) => { await enterGroup(a, gid); toast('Bienvenue dans le groupe !', 'success'); },
    onBack: async () => {
      const groups = await a.listGroups().catch(() => []);
      if (groups.length) pickGroup(a, groups);
      else if (a.mode === 'local') showAuth();
      else signOut();
    },
  });
}

function pickGroup(a, groups) {
  stopApp();
  showGroupPicker(root, {
    groups, defaults: state.defaults,
    onPick: (id) => enterGroup(a, id),
    onNew: () => onboarding(a),
    onSignOut: a.mode === 'remote' ? signOut : () => showAuth(),
  });
}

async function enterGroup(a, gid) {
  try {
    await openGroup(a, gid);
  } catch (e) {
    prefs.set('lastGroup', null);
    toast(e.message, 'error');
    return a.mode === 'local' ? showAuth() : afterLoginRetry();
  }
  startApp();
}
function afterLoginRetry() {
  if (state.user) return afterLogin(state.user);
  return showAuth();
}

async function signOut() {
  closeGroup();
  clearCaches();
  prefs.set('lastGroup', null);
  if (client) await client.auth.signOut();
  state.user = null;
  showAuth();
}

async function switchGroup() {
  const a = state.mode === 'local' ? createLocalAdapter() : createRemoteAdapter(client, state.user, { onStatus: setSyncStatus });
  closeGroup();
  prefs.set('lastGroup', null);
  const groups = await a.listGroups().catch(() => []);
  if (groups.length) pickGroup(a, groups);
  else onboarding(a);
}

function exitLocal() {
  closeGroup();
  prefs.set('lastGroup', null);
  showAuth();
}

const ctx = { setTheme, signOut, switchGroup, exitLocal };

// ---------- Coquille de l'application ----------
let started = false;
function startApp() {
  started = true;
  root.innerHTML = `
  <div class="shell">
    <aside class="sidebar" aria-label="Navigation">
      <a class="brand" href="#/dashboard">${logo()}<span>Fafe Trip</span></a>
      <div class="group-name" data-group-name></div>
      <nav class="nav">${NAV.map((r) => `<a href="#/${r.meta.id}" data-nav="${r.meta.id}">${icon(r.meta.icon)}<span>${r.meta.title}</span></a>`).join('')}</nav>
      <div class="side-foot">
        <div data-countdown class="countdown"></div>
        <button class="sync" data-sync></button>
        <a class="nav-link" href="#/parametres" data-nav="parametres">${icon('settings')}<span>Paramètres</span></a>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <a class="brand mobile-only" href="#/dashboard">${logo()}</a>
        <div class="page-title"><h1 data-title></h1><p data-question></p></div>
        <div class="top-actions">
          <button class="sync mobile-only" data-sync></button>
          <button class="icon-btn" data-theme-toggle aria-label="Changer de thème">${icon('sun-moon')}</button>
          <a class="icon-btn" href="#/parametres" aria-label="Paramètres" data-me></a>
        </div>
      </header>
      <div class="ro-banner" data-ro hidden></div>
      <main id="view" tabindex="-1"></main>
    </div>
    <nav class="bottomnav" aria-label="Navigation principale">
      ${NAV.filter((r) => MOBILE_MAIN.includes(r.meta.id)).map((r) => `<a href="#/${r.meta.id}" data-nav="${r.meta.id}">${icon(r.meta.icon)}<span>${r.meta.title === 'Mon budget' ? 'Budget' : r.meta.title}</span></a>`).join('')}
      <button data-more data-nav="more">${icon('menu')}<span>Plus</span></button>
    </nav>
  </div>`;
  root.querySelectorAll('[data-theme-toggle]').forEach((b) => b.addEventListener('click', toggleTheme));
  root.querySelectorAll('[data-sync]').forEach((b) => b.addEventListener('click', () => { if (state.mode === 'remote') refresh('*').then(() => toast('Données actualisées', 'success')); }));
  root.querySelector('[data-more]').addEventListener('click', openMoreSheet);
  setTimeout(() => dailyCountdown(root), 0);
  if (!location.hash.startsWith('#/')) location.hash = '#/dashboard';
  route();
}

function stopApp() {
  started = false;
  destroyCharts();
  currentRoute = null;
  lastRenderedRoute = null;
}

function openMoreSheet() {
  const extra = [transport, organisation, guide, settingsView];
  const close = openModal({
    title: 'Menu',
    body: `<nav class="sheet-nav">${extra.map((r) => `<a href="#/${r.meta.id}" data-go>${icon(r.meta.icon)}<div><b>${r.meta.title}</b><span class="muted small">${esc(r.meta.question)}</span></div></a>`).join('')}</nav>`,
    onMount(el) { el.querySelectorAll('[data-go]').forEach((a) => a.addEventListener('click', () => close())); },
  });
}

function route() {
  if (!started) return;
  const id = (location.hash.match(/^#\/([\w-]+)/) || [])[1] || 'dashboard';
  currentRoute = ROUTES.find((r) => r.meta.id === id) || dashboard;
  pendingRender = false;
  renderView(true);
}
window.addEventListener('hashchange', () => {
  const m = location.hash.match(/join=([A-Za-z0-9-]+)/);
  if (m) {
    sessionStorage.setItem('fafe:join', m[1]);
    history.replaceState(null, '', location.pathname + '#/dashboard');
    if (state.mode === 'remote') switchGroup();
    return;
  }
  route();
});

// ---------- Rendu (préserve la saisie en cours et le focus) ----------
function scheduleRender() {
  if (rafQueued) return;
  rafQueued = true;
  requestAnimationFrame(() => { rafQueued = false; renderView(false); });
}

const FOCUS_ATTRS = ['data-path', 'data-num', 'data-range', 'data-name', 'data-q', 'data-budget', 'data-day-title', 'data-group-name', 'name', 'id'];
function focusKey(el, view) {
  if (!el || !view.contains(el)) return null;
  for (const a of FOCUS_ATTRS) {
    if (el.hasAttribute(a)) {
      const v = el.getAttribute(a);
      return v ? `[${a}="${CSS.escape(v)}"]` : `[${a}]`;
    }
  }
  return null;
}

function renderView(routeChanged) {
  if (!started || !currentRoute) return;
  if (state.kicked) {
    state.kicked = false;
    toast('Vous ne faites plus partie de ce groupe.', 'warning');
    switchGroup();
    return;
  }
  if (!state.group) return;
  const view = document.getElementById('view');
  const active = document.activeElement;
  if (!routeChanged && active && view.contains(active) && active.dataset.dirty === '1') {
    pendingRender = true;
    updateChrome();
    return;
  }
  const key = focusKey(active, view);
  let selStart = null;
  try { selStart = active && typeof active.selectionStart === 'number' ? active.selectionStart : null; } catch { selStart = null; }
  const scrollY = window.scrollY;
  const sameRoute = !routeChanged || lastRenderedRoute === currentRoute;
  const innerScroll = sameRoute ? [...view.querySelectorAll('.scroll, .sim-results, .places')].map((s) => s.scrollTop) : [];

  destroyCharts();
  let out;
  try {
    out = currentRoute.render(ctx);
  } catch (e) {
    console.error(e);
    out = { html: `<div class="card">${icon('bug')} Erreur d'affichage : ${esc(e.message)}</div>`, mount() {} };
  }
  const el = document.createElement('div');
  el.className = `view-inner view-${currentRoute.meta.id}${routeChanged && lastRenderedRoute !== currentRoute ? ' enter' : ''}`;
  el.innerHTML = out.html;
  view.replaceChildren(el);
  try { out.mount(el); } catch (e) { console.error(e); toast(`Erreur : ${e.message}`, 'error'); }
  refreshIcons(el);
  applyReadonly(el);
  updateChrome();
  // Les listes défilantes internes gardent leur position entre deux rendus
  el.querySelectorAll('.scroll, .sim-results, .places').forEach((s, i) => { if (innerScroll[i]) s.scrollTop = innerScroll[i]; });
  try { afterRender({ routeId: currentRoute.meta.id, el, routeChanged: routeChanged && lastRenderedRoute !== currentRoute }); } catch (e) { console.error(e); }

  if (routeChanged && lastRenderedRoute !== currentRoute) {
    window.scrollTo(0, 0);
  } else {
    window.scrollTo(0, scrollY);
    if (key) {
      const target = el.querySelector(key);
      if (target) {
        target.focus({ preventScroll: true });
        try { if (selStart !== null && typeof target.setSelectionRange === 'function') target.setSelectionRange(selStart, selStart); } catch { /* type sans sélection */ }
      }
    }
  }
  lastRenderedRoute = currentRoute;
}

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.matches && t.matches('#view input:not([type=checkbox]):not([type=radio]):not([type=file]), #view textarea')) t.dataset.dirty = '1';
}, true);
const flush = (e) => {
  if (e.target && e.target.dataset) delete e.target.dataset.dirty;
  if (pendingRender) { pendingRender = false; setTimeout(scheduleRender, 0); }
};
document.addEventListener('change', flush, true);
document.addEventListener('focusout', flush, true);

function applyReadonly(el) {
  const ro = !canWrite();
  document.body.classList.toggle('readonly', ro);
  if (ro) el.querySelectorAll('[data-write]').forEach((b) => { b.disabled = true; b.setAttribute('aria-disabled', 'true'); });
}

function updateChrome() {
  if (!started) return;
  const r = currentRoute;
  root.querySelector('[data-title]').textContent = r.meta.title;
  root.querySelector('[data-question]').textContent = r.meta.question;
  document.title = `${r.meta.title} · Fafe Trip`;
  root.querySelectorAll('[data-nav]').forEach((a) => {
    const on = a.dataset.nav === r.meta.id || (a.dataset.nav === 'more' && !MOBILE_MAIN.includes(r.meta.id));
    a.classList.toggle('on', on);
    if (a.tagName === 'A') a.setAttribute('aria-current', on ? 'page' : 'false');
  });
  root.querySelector('[data-group-name]').textContent = state.group ? state.group.name : '';
  const m = me();
  root.querySelector('[data-me]').innerHTML = m ? avatar(m, 'sm') : icon('settings');
  const d = dates();
  const left = daysUntil(today(), d.start);
  root.querySelector('[data-countdown]').innerHTML = left > 0 ? `${icon('plane-takeoff')}<b>J-${left}</b><span>avant le départ</span>` : `${icon('sun')}<b>Bon voyage</b>`;

  const s = state.sync;
  let cls = 'ok';
  let label = 'Synchronisé';
  let ic = 'cloud';
  if (state.mode === 'local') { cls = 'local'; label = 'Local · non synchronisé'; ic = 'hard-drive'; }
  else if (s.status === 'offline' || s.fromCache) { cls = 'bad'; label = 'Hors ligne'; ic = 'cloud-off'; }
  else if (s.status === 'connecting' || s.status === 'reconnecting') { cls = 'warn'; label = s.status === 'connecting' ? 'Connexion…' : 'Reconnexion…'; ic = 'refresh-cw'; }
  if (s.unsaved > 0 && state.mode === 'remote' && cls === 'ok') { cls = 'warn'; label = 'Enregistrement…'; ic = 'loader'; }
  const title = state.mode === 'local' ? 'Données stockées sur cet appareil uniquement' : `Dernière synchro : ${relTime(s.lastSyncAt)} · cliquer pour actualiser`;
  root.querySelectorAll('[data-sync]').forEach((b) => {
    b.className = `sync ${b.classList.contains('mobile-only') ? 'mobile-only ' : ''}sync-${cls}`;
    b.title = title;
    b.innerHTML = `<span class="sync-dot"></span>${icon(ic)}<span class="sync-label">${label}</span>`;
    refreshIcons(b);
  });
  const ro = root.querySelector('[data-ro]');
  const readonly = !canWrite();
  ro.hidden = !readonly;
  if (readonly) {
    ro.innerHTML = `${icon('cloud-off')}<span>Hors ligne : lecture seule. Données du ${s.lastSyncAt ? new Date(s.lastSyncAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}, potentiellement non synchronisées.</span>`;
    refreshIcons(ro);
  }
  document.body.classList.toggle('readonly', readonly);
  refreshIcons(root.querySelector('.sidebar'));
  refreshIcons(root.querySelector('.topbar'));
}

// Actualisation au retour sur l'onglet et rafraîchissement de l'indicateur
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.mode === 'remote' && state.group && Date.now() - (state.sync.lastSyncAt || 0) > 60000) refresh('*');
});
window.addEventListener('online', () => emit());
window.addEventListener('offline', () => { setSyncStatus('offline'); emit(); });
setInterval(() => { if (started) updateChrome(); }, 30000);

// Service worker (cache de l'application pour la consultation hors ligne)
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

boot().catch((e) => {
  console.error(e);
  toast(e.message, 'error');
});

