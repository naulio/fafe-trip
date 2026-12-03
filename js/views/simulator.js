// Simulateur de budget (onglet de « Mon budget »). Mise à jour instantanée des résultats.
import { state, prefs, emit, workingDoc, editDoc, hasDraft, discardDraft, publishDraft, canEditDoc } from '../store.js';
import { simFor } from '../derive.js';
import { fmt } from '../money.js';
import { esc, icon, run, tip, bindSteppers } from '../ui.js';

const PARAMS = [
  { group: 'Groupe', icon: 'users', items: [
    { k: 'participants', label: 'Participants', type: 'num', min: 1, max: 30, step: 1 },
    { k: 'budgetPerPersonCents', label: 'Budget par personne', type: 'cents', min: 200, max: 1200, step: 10 },
    { k: 'lodgingCents', label: 'Logement (total groupe)', type: 'cents', min: 0, max: 9000, step: 50, hint: 'Prix total de la maison pour le séjour, frais compris.' },
  ] },
  { group: 'Transport (groupe)', icon: 'car', source: true, items: [
    { k: 'vehicles', label: 'Véhicules', type: 'num', min: 1, max: 6, step: 1 },
    { k: 'fuelPricePerL', label: 'Prix du carburant', type: 'price', min: 1.2, max: 2.5, step: 0.01, unit: '€/L' },
    { k: 'consumptionL100', label: 'Consommation', type: 'num', min: 4, max: 15, step: 0.1, unit: 'L/100' },
    { k: 'tollsCents', label: 'Péages', type: 'cents', min: 0, max: 1200, step: 10 },
    { k: 'parkingCents', label: 'Parking', type: 'cents', min: 0, max: 400, step: 5, include: 'parking' },
  ] },
  { group: 'Sur place (par personne)', icon: 'map-pin', items: [
    { k: 'groceriesPerPersonCents', label: 'Courses', type: 'cents', min: 0, max: 400, step: 5 },
    { k: 'restaurantsCount', label: 'Restaurants', type: 'num', min: 0, max: 20, step: 1, unit: 'repas', include: 'restaurants' },
    { k: 'restaurantAvgCents', label: 'Prix moyen restaurant', type: 'cents', min: 5, max: 50, step: 1, include: 'restaurants' },
    { k: 'cafesCount', label: 'Cafés', type: 'num', min: 0, max: 60, step: 1, unit: 'cafés', include: 'cafes' },
    { k: 'cafeAvgCents', label: 'Prix moyen café', type: 'cents2', min: 0.5, max: 5, step: 0.1, include: 'cafes' },
    { k: 'localTransportPerPersonCents', label: 'Déplacements locaux', type: 'cents', min: 0, max: 150, step: 1, hint: 'Bus, métro, parkings en ville (le carburant est dans Transport).' },
    { k: 'activitiesPerPersonCents', label: 'Activités', type: 'cents', min: 0, max: 250, step: 5, include: 'activities' },
    { k: 'outingsPerPersonCents', label: 'Sorties', type: 'cents', min: 0, max: 250, step: 5, include: 'outings' },
    { k: 'reservePerPersonCents', label: 'Réserve imprévus souhaitée', type: 'cents', min: 0, max: 250, step: 5, hint: 'La marge réelle (budget − dépenses estimées) est comparée à cette réserve.' },
  ] },
];
const INCLUDE_LABEL = { parking: 'Parking', restaurants: 'Restaurants', cafes: 'Cafés', activities: 'Activités', outings: 'Sorties' };

const toUi = (p, v) => (p.type === 'cents' || p.type === 'cents2' ? (Number(v) || 0) / 100 : Number(v) || 0);
const fromUi = (p, v) => {
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  const clamped = Math.max(0, n);
  if (p.type === 'cents' || p.type === 'cents2') return Math.round(clamped * 100);
  if (p.type === 'price') return Math.round(clamped * 1000) / 1000;
  if (p.step >= 1) return Math.round(clamped);
  return Math.round(clamped * 100) / 100;
};
const unitOf = (p) => p.unit || (p.type.startsWith('cents') ? '€' : '');

export function render() {
  const bdoc = workingDoc('budget');
  const ids = Object.keys(bdoc.scenarios);
  let current = prefs.get('sim:view', bdoc.active);
  if (!ids.includes(current)) current = bdoc.active;
  const sc = bdoc.scenarios[current];
  const editable = canEditDoc('budget');
  const draft = hasDraft('budget');
  const others = ids.map((id) => ({ id, label: bdoc.scenarios[id].label, r: simFor(bdoc.scenarios[id]) }));

  const paramRow = (p) => {
    const disabled = p.include && sc.include && sc.include[p.include] === false;
    return `<div class="param ${disabled ? 'off' : ''}" data-param="${p.k}">
      <div class="param-top"><span>${esc(p.label)}${p.hint ? tip(p.hint) : ''}</span>
        <span class="param-val" data-stepper>
          <button type="button" class="icon-btn xs" data-step="-${p.step}" aria-label="Diminuer ${esc(p.label)}">${icon('minus')}</button>
          <input class="input num xs" type="number" data-num="${p.k}" value="${toUi(p, sc[p.k])}" min="0" max="${p.max * 5}" step="${p.step}" aria-label="${esc(p.label)}">
          <button type="button" class="icon-btn xs" data-step="${p.step}" aria-label="Augmenter ${esc(p.label)}">${icon('plus')}</button>
          <small>${esc(unitOf(p))}</small></span></div>
      <input type="range" data-range="${p.k}" min="${p.min}" max="${p.max}" step="${p.step}" value="${toUi(p, sc[p.k])}" aria-label="${esc(p.label)}">
    </div>`;
  };

  const card = (g) => `
      <section class="card">
        <header class="card-head"><h3>${esc(g.group)}</h3></header>
        ${g.source ? `
          <div class="seg small-seg" role="radiogroup">
            ${[['custom', 'Personnalisé'], ['car', 'Comparateur voitures'], ['plane', 'Comparateur avion']].map(([v, l]) => `<button class="seg-opt ${sc.transportSource === v ? 'on' : ''}" data-source="${v}">${l}</button>`).join('')}
          </div>
          ${sc.transportSource === 'custom' ? g.items.map(paramRow).join('') : `<p class="muted small">Valeurs reprises du <a class="link" href="#/transport">comparateur transport</a>.</p>${paramRow(g.items.find((i) => i.k === 'parkingCents'))}`}`
    : g.items.map(paramRow).join('')}
        ${g.items.some((i) => i.include) ? `<div class="includes">${[...new Set(g.items.filter((i) => i.include).map((i) => i.include))].map((k) => `
          <label class="toggle"><input type="checkbox" data-include="${k}" ${sc.include && sc.include[k] === false ? '' : 'checked'}><span class="tg"></span>${INCLUDE_LABEL[k]}</label>`).join('')}</div>` : ''}
      </section>`;

  const html = `
  <div class="sim-wrap">
  <div class="stack">
  ${draft ? `<div class="banner warn">${icon('pencil-line')}<span>Brouillon personnel, non partagé.</span>
      <button class="btn btn-sm btn-ghost" data-discard>Revenir à la version du groupe</button>
      ${editable ? '<button class="btn btn-sm btn-primary" data-publish>Publier</button>' : ''}</div>`
    : !editable ? `<div class="banner info">${icon('info')}<span>Vos réglages restent un brouillon personnel ; un admin publie la version du groupe.</span></div>` : ''}

  <div class="sim-head">
    <div class="seg scen-seg" role="radiogroup">${ids.map((id) => `
      <button class="seg-opt ${id === current ? 'on' : ''}" data-view="${id}">${esc(bdoc.scenarios[id].label)}${id === bdoc.active ? ` ${icon('star', 'star')}` : ''}</button>`).join('')}
    </div>
    ${current !== bdoc.active ? `<button class="btn btn-sm" data-set-active data-write>Utiliser comme référence</button>` : `<span class="chip">${icon('star', 'star')}Référence du groupe</span>`}
  </div>
  </div>

  <div class="sim-layout">
    <div class="col scroll sim-col">${PARAMS.slice(0, 2).map(card).join('')}</div>
    <div class="col scroll sim-col">${PARAMS.slice(2).map(card).join('')}</div>

    <aside class="sim-results card" aria-live="polite">
      <div data-results></div>
      <div class="sim-compare">
        <span class="eyebrow">Comparaison des scénarios</span>
        <table class="tbl compact"><tbody>${others.map((o) => `<tr class="${o.id === current ? 'on' : ''}"><td>${esc(o.label)}</td><td class="r">${fmt(o.r.estimatedPerPerson)}<small>/pers.</small></td><td class="r ${o.r.margin < 0 ? 'text-bad' : 'text-ok'}">${fmt(o.r.marginPerPerson, { sign: true })}</td></tr>`).join('')}</tbody></table>
      </div>
    </aside>
  </div>
  </div>`;

  function resultsHtml(scn) {
    const r = simFor(scn);
    const maxLine = Math.max(1, ...r.lines.map((l) => l.cents));
    const status = { ok: ['ok', 'shield-check', 'Marge suffisante'], tight: ['warn', 'shield-alert', 'Marge sous la réserve souhaitée'], over: ['bad', 'alert-triangle', 'Budget dépassé'] }[r.status];
    return `
      <div class="res-top">
        <div><span class="eyebrow">Par personne</span><div class="money-hero">${fmt(r.estimatedPerPerson)}</div><span class="muted small">sur ${fmt(r.budgetPerPerson)}</span></div>
        <div class="verdict ${status[0]} compact">${icon(status[1])}<b>${status[2]}</b></div>
      </div>
      <div class="res-grid">
        <div><span>Prix total</span><b>${fmt(r.estimated)}</b></div>
        <div><span>Budget</span><b>${fmt(r.budget)}</b></div>
        <div><span>Budget restant</span><b class="${r.margin < 0 ? 'text-bad' : ''}">${fmt(r.margin)}</b></div>
        <div><span>Marge de sécurité ${tip('Montant réellement libre pour les imprévus, par personne.')}</span><b class="${r.margin < 0 ? 'text-bad' : 'text-ok'}">${fmt(r.marginPerPerson, { sign: true })}<small>/pers.</small></b></div>
      </div>
      ${r.extraPerPersonNeeded ? `<p class="text-bad small">${icon('alert-triangle')} ${fmt(r.extraPerPersonNeeded)} supplémentaires par personne seraient nécessaires.</p>` : ''}
      <ul class="lines">${r.lines.map((l) => `<li><span>${esc(l.label)}</span><span class="line-bar"><i style="width:${(l.cents / maxLine) * 100}%"></i></span><b>${fmt(l.perPerson)}</b></li>`).join('')}</ul>`;
  }

  function mount(el) {
    const resBox = el.querySelector('[data-results]');
    const live = JSON.parse(JSON.stringify(sc));
    const refresh = () => { resBox.innerHTML = resultsHtml(live); window.lucide && window.lucide.createIcons({ root: resBox }); };
    refresh();
    bindSteppers(el);
    const commit = (k, v) => editDoc('budget', (d) => { d.scenarios[current][k] = v; });
    const pOf = (k) => PARAMS.flatMap((g) => g.items).find((p) => p.k === k);

    el.querySelectorAll('[data-range]').forEach((rg) => {
      const p = pOf(rg.dataset.range);
      const num = el.querySelector(`[data-num="${p.k}"]`);
      rg.addEventListener('input', () => { num.value = rg.value; live[p.k] = fromUi(p, rg.value); refresh(); });
      rg.addEventListener('change', () => commit(p.k, fromUi(p, rg.value)));
    });
    el.querySelectorAll('[data-num]').forEach((num) => {
      const p = pOf(num.dataset.num);
      const rg = el.querySelector(`[data-range="${p.k}"]`);
      num.addEventListener('input', () => {
        const v = fromUi(p, num.value);
        if (v === null) return;
        rg.value = num.value;
        live[p.k] = v;
        refresh();
      });
      num.addEventListener('change', () => { const v = fromUi(p, num.value); if (v !== null) commit(p.k, v); });
    });
    el.querySelectorAll('[data-include]').forEach((cb) => cb.addEventListener('change', () => {
      editDoc('budget', (d) => { d.scenarios[current].include = { ...(d.scenarios[current].include || {}), [cb.dataset.include]: cb.checked }; });
    }));
    el.querySelectorAll('[data-source]').forEach((b) => b.addEventListener('click', () => editDoc('budget', (d) => { d.scenarios[current].transportSource = b.dataset.source; })));
    el.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { prefs.set('sim:view', b.dataset.view); emit(); }));
    const act = el.querySelector('[data-set-active]');
    if (act) act.addEventListener('click', () => editDoc('budget', (d) => { d.active = current; }));
    const disc = el.querySelector('[data-discard]');
    if (disc) disc.addEventListener('click', () => discardDraft('budget'));
    const pub = el.querySelector('[data-publish]');
    if (pub) pub.addEventListener('click', () => run(() => publishDraft('budget'), 'Publié pour le groupe'));
  }

  return { html, mount };
}
