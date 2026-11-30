// Effets visuels validés dans le livre d'effets (intensité forcée à « Complet », pas de panneau de réglage).
// Le module observe l'état entre deux rendus et déclenche chaque effet au bon moment ;
// les célébrations uniques (objectif, paliers, groupe prêt) sont mémorisées par groupe.
import { state, me, prefs, isChecked, today } from './store.js';
import { groupFinance, memberFinance, ratePlan } from './finance.js';
import { computeBalances, settle } from './ledger.js';
import { fmt } from './money.js';

const noop = () => 0;
const FX = () => window.FX || new Proxy({}, { get: () => noop });
const MILESTONES = [25, 50, 75, 100];
const GREEN = 'rgba(52, 199, 89, .55)';

let prev = null;
const shownMoney = new Map();
const queue = [];

export function initEffects() {
  if (!window.FX) return;
  window.FX.setLevel(2);
  window.FX.setMotion('full');
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (!t || t.type !== 'checkbox' || !t.checked || !t.closest('.check')) return;
    const attr = ['data-check', 'data-confirm'].find((a) => t.hasAttribute(a));
    if (attr) queue.push({ type: 'check', sel: `[${attr}="${CSS.escape(t.getAttribute(attr))}"]`, ripple: attr === 'data-check', tries: 0 });
  }, true);
}

/** Effet à jouer au prochain rendu (ex. après l'ajout d'une économie). */
export function queueFx(type, data = {}) {
  queue.push({ type, ...data, tries: 0 });
}

function snapshot() {
  const m = me();
  const g = groupFinance(state.members, state.funds, 0);
  const myFin = m ? memberFinance(m, state.funds) : null;
  const plan = m && m.savings_plan && m.savings_plan.amountCents && myFin ? ratePlan(m.savings_plan, myFin.remaining, today(), startDate()) : null;
  const lists = {};
  for (const i of state.checklist_items) {
    const l = lists[i.list_id] || (lists[i.list_id] = { total: 0, done: 0 });
    l.total += 1;
    if (isChecked(i)) l.done += 1;
  }
  return {
    gid: state.group ? state.group.id : null,
    meId: state.meId,
    progress: g.progress,
    allReady: g.count > 0 && g.reachedCount === g.count,
    myReached: !!(myFin && myFin.reached),
    rateOk: !!(plan && plan.reaches),
    transfers: settle(computeBalances(state.expenses, state.members)).length,
    expenseIds: new Set(state.expenses.map((e) => e.id)),
    confirmed: new Set(state.contributions.filter((c) => c.status === 'confirmed').map((c) => c.id)),
    lists,
    winVisible: false,
  };
}
function startDate() {
  const s = (state.docs.settings && state.docs.settings.data) || state.defaults.trip;
  return `${s.year || state.defaults.trip.year}-${s.startMonthDay || state.defaults.trip.startMonthDay}`;
}

// ---------- Montants qui comptent ----------
function animateMoney(el, from, to, sign) {
  if (!FX().can('soft') || from === to) return;
  const t0 = performance.now();
  const dur = 950;
  const step = (t) => {
    if (!el.isConnected) return;
    const k = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(Math.round(from + (to - from) * e), { sign });
    if (k < 1) requestAnimationFrame(step);
    else el.textContent = fmt(to, { sign });
  };
  requestAnimationFrame(step);
}

function countMoney(el, routeId, routeChanged) {
  el.querySelectorAll('[data-count]').forEach((node) => {
    const key = node.dataset.count;
    const cents = Number(node.dataset.cents) || 0;
    const sign = node.hasAttribute('data-sign');
    const last = shownMoney.get(key);
    // GR-02 : à l'arrivée sur le Dashboard et la Cagnotte, les grands montants comptent depuis zéro
    if (routeChanged && (routeId === 'dashboard' || routeId === 'cagnotte')) animateMoney(node, 0, cents, sign);
    // EP-02 / DE-03 : un montant qui change compte jusqu'à sa nouvelle valeur
    else if (last !== undefined && last !== cents) {
      animateMoney(node, last, cents, sign);
      // EP-03 (revu : placé au-dessus du chiffre, sans le chevaucher)
      if (key === 'budget-remaining' && cents < last) {
        const r = node.getBoundingClientRect();
        FX().nudge(node, `− ${fmt(last - cents)}`, { x: r.right - 24, y: r.top - 10 });
      }
    }
    shownMoney.set(key, cents);
  });
}

function animateRings(el) {
  // OR-04 : les anneaux des checklists se dessinent depuis zéro
  if (!FX().can('soft')) return;
  el.querySelectorAll('.ring[style*="--p"]').forEach((ring) => {
    const target = parseFloat(ring.style.getPropertyValue('--p')) || 0;
    const label = ring.querySelector('span');
    const t0 = performance.now();
    const step = (t) => {
      if (!ring.isConnected) return;
      const k = Math.min(1, (t - t0) / 1100);
      const v = target * (1 - Math.pow(1 - k, 3));
      ring.style.setProperty('--p', v);
      if (label) label.textContent = Math.round(v);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

function percentCount(node) {
  // GR-01 : le pourcentage de la jauge compte pendant qu'elle se remplit
  if (!node || !FX().can('soft')) return;
  const target = parseFloat(node.textContent.replace(/[^\d,]/g, '').replace(',', '.')) || 0;
  const t0 = performance.now();
  const step = (t) => {
    if (!node.isConnected) return;
    const k = Math.min(1, (t - t0) / 1000);
    node.textContent = `${Math.round(target * (1 - Math.pow(1 - k, 3)))} %`;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- Célébrations uniques ----------
const onceKey = (name) => `fx:${name}:${state.group ? state.group.id : 'x'}`;

function celebrateGoal() {
  const key = `${onceKey('goal')}:${state.meId}`;
  if (prefs.get(key)) return;
  prefs.set(key, true);
  FX().confetti({ count: 120, duration: 2100 }); // EP-08
  FX().achievement('Objectif atteint', 'Votre budget voyage est réuni', { big: true, duration: 6000 }); // EP-07 revu
}

function checkMilestone(progress) {
  const reached = MILESTONES.filter((m) => progress * 100 >= m).pop() || 0;
  const key = onceKey('milestone');
  const done = prefs.get(key);
  // Premier passage sur ce groupe : on mémorise le palier actuel sans célébrer un passé déjà connu
  if (done === null) { prefs.set(key, reached); return; }
  if (reached > done) {
    prefs.set(key, reached);
    FX().achievement('Palier du groupe', `${reached} % de l'objectif collectif atteint`, { color: '#64d2ff' }); // GR-04
  }
}

function celebrateAll() {
  const key = onceKey('all-ready');
  if (prefs.get(key)) return;
  prefs.set(key, true);
  const title = document.querySelector('.page-title h1');
  if (title) FX().pop(title, 1.08);
  FX().fireworks(); // GR-05
  FX().achievement('On part !', 'Les 13 participants ont atteint leur objectif', { big: true, color: '#ffd60a' });
}

// ---------- Point d'entrée : appelé après chaque rendu de vue ----------
export function afterRender({ routeId, el, routeChanged }) {
  if (!window.FX) return;
  const cur = snapshot();
  const sameGroup = prev && prev.gid === cur.gid && prev.meId === cur.meId;

  countMoney(el, routeId, routeChanged);

  if (routeChanged) {
    // NA-02 (revu : uniquement à l'arrivée sur une nouvelle page, pas en changeant d'onglet)
    const blocks = el.querySelectorAll(':scope > :not(.tabs):not(.banner), :scope > .panes > *, :scope .col > .card, :scope > .kpis > *, :scope > .exp-top > *, :scope .d-side > *');
    FX().stagger(blocks, { step: 45, y: 8, duration: 420 });
    // GR-03 : les barres se remplissent l'une après l'autre
    FX().fillBars(el.querySelectorAll('.pbar-c, .sched-bar i, .line-bar i'), { step: 45 });
    if (routeId === 'dashboard') percentCount(el.querySelector('.gauge-center b'));
    if (routeId === 'organisation') animateRings(el);
    // NA-06 : sans aucune dépense, le bouton d'ajout « respire »
    if (routeId === 'depenses' && !state.expenses.length) {
      const add = el.querySelector('[data-add]');
      if (add) setTimeout(() => FX().breathe(add), 700);
    }
  }

  // NA-03 : l'option de transport la moins chère reçoit un reflet quand elle apparaît
  const win = el.querySelector('.option.win');
  if (win && (routeChanged || !(prev && prev.winVisible))) FX().sweep(win, { color: 'rgba(52, 199, 89, .3)' });
  cur.winVisible = !!win;

  // ST-02 (revu : plus petit) : halo discret qui suit le curseur sur la carte principale
  const hero = el.querySelector('.d-hero');
  if (hero) FX().spotlight(hero, { radius: 220 });

  if (sameGroup) {
    // EP-06 : le verdict du rythme d'épargne s'illumine quand il devient suffisant
    if (cur.rateOk && !prev.rateOk) { const v = el.querySelector('.verdict.ok'); if (v) FX().sweep(v); }
    // EP-07 + EP-08 : objectif personnel atteint (une seule fois)
    if (cur.myReached && !prev.myReached) celebrateGoal();
    // GR-04 : paliers collectifs
    checkMilestone(cur.progress);
    // GR-05 : tout le groupe est prêt
    if (cur.allReady && !prev.allReady) celebrateAll();
    // DE-01 : nouvelle dépense qui glisse en place
    const fresh = [...cur.expenseIds].filter((id) => !prev.expenseIds.has(id));
    fresh.forEach((id) => { const row = el.querySelector(`[data-open="${CSS.escape(id)}"]`); if (row) FX().stagger([row], { y: -10, duration: 450 }); });
    // DE-04 : comptes équilibrés après le dernier remboursement
    if (prev.transfers > 0 && cur.transfers === 0 && state.expenses.length) {
      FX().achievement('Comptes équilibrés', 'Plus aucun remboursement à faire');
      FX().confetti({ count: 70, duration: 1700 });
    }
    // GR-06 : versement confirmé dans la cagnotte
    [...cur.confirmed].filter((id) => !prev.confirmed.has(id)).forEach((id) => {
      const row = el.querySelector(`[data-cid="${CSS.escape(id)}"]`);
      if (row) FX().glow(row);
    });
    // OR-03 : une checklist atteint 100 %
    for (const [listId, l] of Object.entries(cur.lists)) {
      const p = prev.lists[listId];
      if (p && l.total && l.done === l.total && p.done < p.total) {
        const ring = el.querySelector(`[data-list="${CSS.escape(listId)}"] .ring`);
        if (ring) { FX().pop(ring, 1.12); FX().burst(ring, { count: 18 }); }
      }
    }
  } else {
    checkMilestone(cur.progress);
  }

  // File d'effets déclenchés par une action de l'utilisateur
  for (let i = queue.length - 1; i >= 0; i--) {
    const q = queue[i];
    q.tries += 1;
    if (q.type === 'check') {
      // EP-05 / OR-01 : la case cochée rebondit ; OR-02 : onde verte depuis la ligne de checklist
      const input = el.querySelector(q.sel);
      if (input && input.checked) {
        const box = input.parentElement.querySelector('.box');
        if (box) FX().pop(box, 1.25);
        if (q.ripple) {
          const li = input.closest('li');
          const r = box ? box.getBoundingClientRect() : null;
          if (li && r) FX().ripple(li, r.left + r.width / 2, r.top + r.height / 2, 'rgba(52, 199, 89, .3)');
        }
        queue.splice(i, 1);
        continue;
      }
    } else if (q.type === 'saved') {
      // EP-01 (revu : vraiment vert) : le bouton passe au vert et une onde verte en part
      const btn = el.querySelector('[data-quick-save]');
      if (btn) {
        if (FX().can('soft')) btn.animate([{ backgroundColor: '#34c759' }, { backgroundColor: '#34c759', offset: 0.55 }, {}], { duration: 900, easing: 'ease-out' });
        FX().ripple(btn, null, null, GREEN);
        FX().pop(btn);
        queue.splice(i, 1);
        continue;
      }
    }
    if (q.tries > 3) queue.splice(i, 1);
  }

  prev = cur;
}

/** NA-04 : le compte à rebours fait un petit rebond une fois par jour. */
export function dailyCountdown(root) {
  const b = root.querySelector('[data-countdown] b');
  if (!b || !window.FX) return;
  const key = 'fx:countdown-day';
  if (prefs.get(key) === today()) return;
  prefs.set(key, today());
  setTimeout(() => FX().pop(b, 1.15), 500);
}

/** NA-05 : à la première visite, le soleil du logo se lève derrière la montagne. */
export function sunrise(root) {
  const sun = root.querySelector('[data-sun]');
  if (!sun || !window.FX || prefs.get('fx:sunrise')) return;
  prefs.set('fx:sunrise', true);
  if (!FX().can('soft')) return;
  sun.animate([{ transform: 'translateY(22px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 1100, delay: 250, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' });
}

/** DE-02 : la ligne de remboursement se barre avant d'être enregistrée. */
export function strikeRow(row) {
  if (!row || !window.FX) return Promise.resolve();
  const target = row.querySelector('.transfer-names') || row;
  FX().strike(target);
  return new Promise((r) => setTimeout(r, FX().can('soft') ? 480 : 0));
}

