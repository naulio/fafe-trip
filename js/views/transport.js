// Transport — « Quelle solution est la moins chère ? »
// Ordinateur : un écran par onglet (Comparaison · Voitures · Avion), listes défilantes internes.
import { state, prefs, emit, workingDoc, editDoc, settings } from '../store.js';
import { computeCar, computePlane, compareTransport, roundTripKm, autoAssign, COUNTRIES, FUEL_LABELS } from '../transport.js';
import { fmt } from '../money.js';
import { esc, icon, avatar, confirmDialog, tip } from '../ui.js';
import { draftBanner, bindDraftBanner, docField, bindDocFields } from './common.js';

export const meta = { id: 'transport', title: 'Transport', question: 'Quelle solution est la moins chère ?', icon: 'route' };

const PROS = {
  car: { pros: ['Coût partagé par voiture', 'Liberté sur place', 'Bagages sans supplément'], cons: ['Environ 15 h de route', 'Relais des conducteurs', 'Usure des véhicules'] },
  plane: { pros: ['Trajet court', 'Moins de fatigue', 'Pas de longue conduite'], cons: ['Bagages payants', 'Location à réserver', 'Prix variables'] },
};
const TABS = [['compare', 'Comparaison'], ['car', 'Voitures'], ['plane', 'Avion']];
const hours = (h) => (h ? `${Math.floor(h)} h${Math.round((h % 1) * 60) ? String(Math.round((h % 1) * 60)).padStart(2, '0') : ''}` : '—');
const L = (v) => `${(Number(v) || 0).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} L`;

export function render() {
  const t = workingDoc('transport');
  const s = settings();
  const members = state.members;
  const car = computeCar(t, members);
  const plane = computePlane(t, members.length);
  const cmp = compareTransport(car, plane, s.budgetPerPersonCents);
  let tab = prefs.get('tab:transport', 'compare');
  if (!TABS.some(([id]) => id === tab)) tab = 'compare';
  const winner = cmp.cheaper;
  const banner = draftBanner('transport') || `<div class="banner ${cmp.provisional ? 'warn' : winner === 'equal' ? 'info' : 'ok'}">
    <span>${cmp.provisional ? `Recommandation provisoire, à compléter : ${esc(cmp.missing.join(', '))}.`
    : winner === 'equal' ? 'Coûts équivalents (écart inférieur à 5 %) : choisissez selon le confort.'
      : `${winner === 'car' ? 'Les voitures reviennent' : 'L\'avion revient'} moins cher de <b>${fmt(cmp.diffPerPersonCents)}</b> par personne.`}
    <span class="muted"> Estimations, prix non garantis.</span></span>
  </div>`;

  const html = `
  ${banner}
  <div class="tabs" role="tablist">${TABS.map(([id, l]) => `<button class="tab ${tab === id ? 'on' : ''}" data-tab="${id}" role="tab">${l}</button>`).join('')}</div>
  ${tab === 'compare' ? compareTab(cmp, car, plane, s) : tab === 'car' ? carTab(t, car, members) : planeTab(t, plane)}`;

  function mount(el) {
    bindDraftBanner(el);
    bindDocFields(el, 'transport');
    el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { prefs.set('tab:transport', b.dataset.tab); emit(); }));
    el.querySelectorAll('[data-carpane]').forEach((b) => b.addEventListener('click', () => { prefs.set('transport:pane', b.dataset.carpane); emit(); }));
    el.querySelectorAll('[data-strategy]').forEach((b) => b.addEventListener('click', () => editDoc('transport', (d) => { d.fuelStrategy = b.dataset.strategy; })));
    el.querySelectorAll('[data-splitmode]').forEach((b) => b.addEventListener('click', () => editDoc('transport', (d) => { d.splitMode = b.dataset.splitmode; })));
    el.querySelectorAll('[data-rental]').forEach((b) => b.addEventListener('click', () => editDoc('transport', (d) => {
      d.plane.rentalType = b.dataset.rental;
      const opt = d.plane.rentalOptions[b.dataset.rental];
      if (opt && opt.defaultCents) d.plane.rentalCents = opt.defaultCents;
    })));
    el.querySelectorAll('[data-seat]').forEach((b) => b.addEventListener('click', () => {
      const [slot, vid] = b.dataset.seat.split(':');
      editDoc('transport', (d) => { d.seatAssignmentBySlot = { ...(d.seatAssignmentBySlot || {}), [slot]: vid || null }; });
    }));
    const auto = el.querySelector('[data-auto]');
    if (auto) auto.addEventListener('click', () => editDoc('transport', (d) => { d.seatAssignmentBySlot = autoAssign(members, d.vehicles); }));
    const add = el.querySelector('[data-add-vehicle]');
    if (add) add.addEventListener('click', () => editDoc('transport', (d) => {
      const n = d.vehicles.length + 1;
      const id = `v${Date.now().toString(36)}`;
      d.vehicles.push({ ...JSON.parse(JSON.stringify(d.vehicles[d.vehicles.length - 1] || state.defaults.transport.vehicles[0])), id, name: `Voiture ${n}` });
    }));
    el.querySelectorAll('[data-del-vehicle]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.delVehicle;
      if (!(await confirmDialog({ title: 'Retirer ce véhicule ?', text: 'Ses passagers devront être replacés.', confirmLabel: 'Retirer', danger: true }))) return;
      editDoc('transport', (d) => {
        d.vehicles = d.vehicles.filter((v) => v.id !== id);
        for (const k of Object.keys(d.seatAssignmentBySlot || {})) if (d.seatAssignmentBySlot[k] === id) d.seatAssignmentBySlot[k] = null;
      });
    }));
    el.querySelectorAll('[data-fuel]').forEach((sel) => sel.addEventListener('change', () => {
      const i = Number(sel.dataset.fuel);
      editDoc('transport', (d) => { d.vehicles[i].fuel = sel.value; });
    }));
  }
  return { html, mount };
}

function compareTab(cmp, car, plane, s) {
  const optionCard = (id, title, r, hrs, lines) => {
    const remaining = cmp.remaining[id];
    return `<section class="card option fill ${cmp.cheaper === id ? 'win' : ''}">
      <header class="card-head"><h3>${title}</h3>${cmp.cheaper === id ? `<span class="chip chip-ok">${cmp.provisional ? 'Moins cher, provisoire' : 'Moins cher'}</span>` : ''}</header>
      <div class="opt-price"><b class="money-hero">${fmt(r.perPersonCents)}</b><span class="muted">par personne</span></div>
      <div class="res-grid">
        <div><span>Total groupe</span><b>${fmt(r.totalCents)}</b></div>
        <div><span>Trajet aller</span><b>${hours(hrs)}</b></div>
        <div><span>Reste sur ${fmt(s.budgetPerPersonCents)}</span><b class="${remaining < 0 ? 'text-bad' : 'text-ok'}">${fmt(remaining)}</b></div>
      </div>
      <div class="scroll">
        <ul class="lines">${lines.map(([label, cents]) => `<li><span>${esc(label)}</span><span class="line-bar"><i style="width:${r.totalCents ? (cents / r.totalCents) * 100 : 0}%"></i></span><b>${fmt(cents)}</b></li>`).join('')}</ul>
      </div>
      <div class="pc"><ul class="pros">${PROS[id].pros.map((p) => `<li>${icon('plus', 'xs')}${p}</li>`).join('')}</ul><ul class="cons">${PROS[id].cons.map((p) => `<li>${icon('minus', 'xs')}${p}</li>`).join('')}</ul></div>
    </section>`;
  };
  return `<div class="panes panes-2">
    ${optionCard('car', 'Voitures personnelles', car, car.hoursOneWay, [['Carburant', car.fuelCents], ['Péages', car.tollsCents], ['Parkings et frais', car.sharedCents]])}
    ${optionCard('plane', 'Avion et location', plane, plane.hours, plane.items.map((i) => [i.label, i.cents]))}
  </div>`;
}

function carTab(t, car, members) {
  const assign = t.seatAssignmentBySlot || {};
  const pane = prefs.get('transport:pane', 'seats');
  return `
  <div class="panes panes-car">
    <div class="col scroll">
      <section class="card">
        <header class="card-head"><h3>Trajet aller</h3><span class="chip">${roundTripKm(t).toLocaleString('fr-FR')} km aller-retour</span></header>
        <div class="grid-3 tight">
          ${COUNTRIES.map((c) => docField({ path: `legsKmOneWay.${c.id}`, type: 'int', value: t.legsKmOneWay[c.id], label: c.label, unit: 'km', step: 1 })).join('')}
        </div>
        <div class="grid-2 tight">
          ${docField({ path: 'localKmPerVehicle', type: 'int', value: t.localKmPerVehicle, label: 'Km sur place par véhicule', unit: 'km', step: 10 })}
          ${docField({ path: 'carHoursOneWay', type: 'num', value: t.carHoursOneWay, label: 'Durée aller', unit: 'h', step: 0.5 })}
        </div>
      </section>
      <section class="card">
        <header class="card-head"><h3>Prix du carburant</h3><span class="muted small">€ par litre, à vérifier</span></header>
        <table class="tbl fuel-tbl">
          <thead><tr><th></th>${Object.entries(FUEL_LABELS).map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead>
          <tbody>${COUNTRIES.map((c) => `<tr><td>${c.label}</td>${Object.keys(FUEL_LABELS).map((f) => `<td><input class="input num xs" type="number" step="0.001" min="0" data-path="fuelPrices.${c.id}.${f}" data-type="price" value="${t.fuelPrices[c.id][f]}" aria-label="${c.label} ${FUEL_LABELS[f]}"></td>`).join('')}</tr>`).join('')}</tbody>
        </table>
        <span class="field-label">Achat du carburant ${tip(t.fuelStrategy === 'spain' ? 'Plein à la dernière station espagnole à l\'aller (couvre le Portugal) et au retour (couvre jusqu\'à un réservoir en France).'
    : t.fuelStrategy === 'manual' ? 'Litres achetés par pays pour chaque véhicule ; un manque est compté au prix France.' : 'Carburant acheté dans le pays où il est consommé.')}</span>
        <div class="seg small-seg">
          ${[['distance', 'Au fil des km'], ['spain', 'Pleins en Espagne'], ['manual', 'Litres saisis']].map(([v, l]) => `<button class="seg-opt ${t.fuelStrategy === v ? 'on' : ''}" data-strategy="${v}">${l}</button>`).join('')}
        </div>
      </section>
    </div>

    <section class="card fill">
      <header class="card-head"><h3>Véhicules</h3>${t.vehicles.length < 6 ? '<button class="btn btn-sm" data-add-vehicle>Ajouter</button>' : ''}</header>
      <div class="scroll"><div class="vehicles">
      ${car.vehicles.map((v, i) => `
        <div class="vehicle">
          <header class="card-head">
            <input class="input title-input" data-path="vehicles.${i}.name" data-type="text" value="${esc(v.name)}" aria-label="Nom du véhicule" maxlength="40">
            <b class="amount">${fmt(v.totalCents)}</b>
            ${t.vehicles.length > 1 ? `<button class="icon-btn sm" data-del-vehicle="${v.id}" aria-label="Retirer ${esc(v.name)}">${icon('x')}</button>` : ''}
          </header>
          <div class="grid-3 tight">
            <label class="field"><span>Carburant</span><select class="input" data-fuel="${i}">${Object.entries(FUEL_LABELS).map(([k, l]) => `<option value="${k}" ${v.fuel === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            ${docField({ path: `vehicles.${i}.consumptionL100`, value: v.consumptionL100, label: 'Consommation', unit: 'L/100', step: 0.1 })}
            ${docField({ path: `vehicles.${i}.tankL`, type: 'int', value: v.tankL, label: 'Réservoir', unit: 'L', step: 1 })}
          </div>
          <div class="grid-3 tight">${COUNTRIES.map((c) => docField({ path: `vehicles.${i}.tollsOneWayCents.${c.id}`, type: 'cents', value: (v.tollsOneWayCents || {})[c.id], label: `Péage ${c.label}`, unit: '€', step: 0.5 })).join('')}</div>
          ${t.fuelStrategy === 'manual' ? `<div class="grid-3 tight">${COUNTRIES.map((c) => docField({ path: `vehicles.${i}.manualLiters.${c.id}`, value: (v.manualLiters || {})[c.id], label: `Litres ${c.label}`, unit: 'L', step: 1 })).join('')}</div>` : ''}
          <div class="veh-sum">
            <div class="veh-liters">${COUNTRIES.map((c) => `<span><span class="country">${c.code}</span>${L(v.litersBought[c.id])} · ${fmt(v.fuelByCountry[c.id])}</span>`).join('')}</div>
            <div class="veh-liters"><span>Carburant ${fmt(v.fuelCents)}</span><span>Péages aller-retour ${fmt(v.tollsCents)}</span><span>${v.passengers.length} passager${v.passengers.length > 1 ? 's' : ''}${v.passengers.length ? ` · ${fmt(Math.round(v.totalCents / v.passengers.length))} chacun` : ''}</span></div>
          </div>
        </div>`).join('')}
      </div></div>
    </section>

    <section class="card fill">
      <header class="card-head">
        <div class="seg" role="tablist">
          <button class="seg-opt ${pane === 'seats' ? 'on' : ''}" data-carpane="seats">Passagers</button>
          <button class="seg-opt ${pane === 'pay' ? 'on' : ''}" data-carpane="pay">Contributions</button>
        </div>
        ${pane === 'seats' ? '<button class="btn btn-sm btn-ghost" data-auto>Répartir</button>' : ''}
      </header>
      ${car.warnings.length ? `<ul class="alerts">${car.warnings.map((w) => `<li class="alert warn"><span>${esc(w)}</span></li>`).join('')}</ul>` : ''}
      ${pane === 'seats' ? `
        <div class="scroll"><ul class="seat-list">${members.map((m) => `
          <li>${avatar(m)}<span class="grow">${esc(m.display_name)}</span>
            <div class="seg tiny-seg">${t.vehicles.map((v, i) => `<button class="seg-opt ${assign[String(m.slot)] === v.id ? 'on' : ''}" data-seat="${m.slot}:${v.id}" title="${esc(v.name)}" aria-label="${esc(m.display_name)} dans ${esc(v.name)}">${i + 1}</button>`).join('')}</div>
          </li>`).join('')}</ul></div>
        <p class="muted small">${t.vehicles.map((v, i) => `${i + 1} : ${esc(v.name)} (${car.vehicles[i].passengers.length})`).join(' · ')}</p>`
    : `
        <div class="grid-2 tight">
          ${docField({ path: 'parkingCents', type: 'cents', value: t.parkingCents, label: 'Parkings du groupe', unit: '€', step: 1 })}
          ${docField({ path: 'extraCents', type: 'cents', value: t.extraCents, label: 'Frais supplémentaires', unit: '€', step: 1 })}
        </div>
        <div class="seg small-seg">
          <button class="seg-opt ${t.splitMode !== 'pooled' ? 'on' : ''}" data-splitmode="per_vehicle">Chacun sa voiture</button>
          <button class="seg-opt ${t.splitMode === 'pooled' ? 'on' : ''}" data-splitmode="pooled">Tout mutualiser</button>
        </div>
        <div class="scroll"><ul class="list compact">${members.map((m) => `<li class="list-row">${avatar(m, 'sm')}<span class="grow">${esc(m.display_name)}</span><b class="amount">${fmt(car.perMember.get(m.id) || 0)}</b></li>`).join('')}</ul></div>
        <div class="total-line"><span>Total voitures</span><b>${fmt(car.totalCents)}</b></div>`}
    </section>
  </div>`;
}

function planeTab(t, plane) {
  const p = t.plane;
  return `
  <div class="panes panes-3">
    <section class="card">
      <header class="card-head"><h3>Paris → Porto</h3><span class="muted small">prix indicatifs</span></header>
      ${docField({ path: 'plane.ticketCents', type: 'cents', value: p.ticketCents, label: `Billet aller-retour (${fmt(p.ticketRangeCents[0])} à ${fmt(p.ticketRangeCents[1])})`, unit: '€', step: 1 })}
      <div class="grid-2 tight">
        ${docField({ path: 'plane.checkedBags', type: 'int', value: p.checkedBags, label: 'Valises en soute', unit: 'valises', step: 1 })}
        ${docField({ path: 'plane.bagPriceCents', type: 'cents', value: p.bagPriceCents, label: 'Prix par valise', unit: '€', step: 1 })}
      </div>
      <div class="grid-2 tight">
        ${docField({ path: 'plane.airportTransferPerPersonCents', type: 'cents', value: p.airportTransferPerPersonCents, label: 'Transfert aéroport Paris', unit: '€', step: 1 })}
        ${docField({ path: 'plane.doorToDoorHours', value: p.doorToDoorHours, label: 'Porte à porte', unit: 'h', step: 0.5 })}
      </div>
    </section>
    <section class="card">
      <header class="card-head"><h3>Location sur place</h3></header>
      <div class="seg small-seg">${Object.entries(p.rentalOptions).map(([k, o]) => `<button class="seg-opt ${p.rentalType === k ? 'on' : ''}" data-rental="${k}">${esc(o.label)}</button>`).join('')}</div>
      ${docField({ path: 'plane.rentalCents', type: 'cents', value: p.rentalCents, label: `Location totale (${fmt(p.rentalRangeCents[0])} à ${fmt(p.rentalRangeCents[1])})`, unit: '€', step: 10 })}
      <div class="grid-2 tight">
        ${docField({ path: `plane.rentalOptions.${p.rentalType}.consumptionL100`, value: p.rentalOptions[p.rentalType].consumptionL100, label: 'Consommation', unit: 'L/100', step: 0.1 })}
        ${docField({ path: 'plane.airportKmRoundTrip', type: 'int', value: p.airportKmRoundTrip, label: 'Aéroport ↔ Fafe', unit: 'km', step: 5 })}
        ${docField({ path: 'localKmPerVehicle', type: 'int', value: t.localKmPerVehicle, label: 'Km sur place', unit: 'km', step: 10 })}
        ${docField({ path: 'plane.localTollsCents', type: 'cents', value: p.localTollsCents, label: 'Péages locaux', unit: '€', step: 1 })}
        ${docField({ path: 'plane.parkingCents', type: 'cents', value: p.parkingCents, label: 'Parkings', unit: '€', step: 1 })}
      </div>
    </section>
    <section class="card fill">
      <header class="card-head"><h3>Détail du coût</h3><span class="muted small">${plane.vehicles} véhicule${plane.vehicles > 1 ? 's' : ''} · ${L(plane.liters)}</span></header>
      <div class="scroll"><ul class="lines">${plane.items.map((i) => `<li><span>${esc(i.label)}</span><span class="line-bar"><i style="width:${plane.totalCents ? (i.cents / plane.totalCents) * 100 : 0}%"></i></span><b>${fmt(i.cents)}</b></li>`).join('')}</ul></div>
      <div class="total-line"><span>Total · ${fmt(plane.perPersonCents)} par personne</span><b>${fmt(plane.totalCents)}</b></div>
    </section>
  </div>`;
}
