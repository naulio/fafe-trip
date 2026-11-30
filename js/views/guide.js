// Guide — « Que peut-on faire sur place ? »
import { doc, editDoc } from '../store.js';
import { fmt, toCents } from '../money.js';
import { esc, icon, openModal, run, confirmDialog, centsToInput, formValues, toast } from '../ui.js';

export const meta = { id: 'guide', title: 'Guide', question: 'Que peut-on faire sur place ?', icon: 'compass' };

const mapsUrl = (name) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name}, Portugal`)}`;
const dur = (min) => (!min ? 'sur place' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`);

export function render() {
  const g = doc('guide');
  const html = `
  <div class="places">${g.places.map((p, i) => `
    <article class="card place">
      <header class="card-head">
        <div><h3>${esc(p.name)}</h3><span class="muted small">${esc(p.type)}</span></div>
        <div class="row gap-s">${p.verified ? '<span class="chip chip-ok">Vérifié</span>' : '<span class="chip" title="Informations indicatives à vérifier">À vérifier</span>'}
          <button class="icon-btn sm" data-edit="${i}" aria-label="Modifier" data-write>${icon('pencil')}</button></div>
      </header>
      <div class="place-stats">
        <div>${icon('navigation')}<b>${p.km ? `${p.km} km` : '—'}</b><span>depuis Fafe</span></div>
        <div>${icon('clock')}<b>${dur(p.minutes)}</b><span>trajet</span></div>
        <div>${icon('wallet')}<b>${p.budgetPerPersonCents ? fmt(p.budgetPerPersonCents) : 'Gratuit'}</b><span>par personne</span></div>
      </div>
      <div class="chips wrap">${(p.activities || []).map((a) => `<span class="chip">${esc(a)}</span>`).join('')}</div>
      ${(p.free || []).length ? `<div class="free">${icon('gift')}<span>${p.free.map(esc).join(' · ')}</span></div>` : ''}
      <a class="link small" href="${mapsUrl(p.name)}" target="_blank" rel="noopener">Voir sur la carte ${icon('chevron-right')}</a>
    </article>`).join('')}
    <button class="card add-card" data-add data-write>${icon('plus')}Ajouter une destination</button>
  </div>

  <section class="card">
    <header class="card-head"><h3>Bons plans et économies</h3></header>
    <div class="tips">${g.tips.map((t) => `<div class="tipc">${icon(t.icon)}<div><b>${esc(t.title)}</b><span class="muted small">${esc(t.text)}</span></div></div>`).join('')}</div>
  </section>`;

  function mount(el) {
    el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => placeModal(Number(b.dataset.edit), g)));
    el.querySelector('[data-add]').addEventListener('click', () => placeModal(null, g));
  }
  return { html, mount };
}

function placeModal(index, g) {
  const isEdit = index !== null;
  const p = isEdit ? g.places[index] : { id: `p-${Date.now().toString(36)}`, name: '', km: 0, minutes: 0, type: '', budgetPerPersonCents: 0, activities: [], free: [], verified: false };
  openModal({
    title: isEdit ? `Modifier ${p.name}` : 'Nouvelle destination',
    body: `<form class="form" data-f>
      <div class="grid-2 tight">
        <label class="field"><span>Nom</span><input class="input" name="name" required maxlength="40" value="${esc(p.name)}"></label>
        <label class="field"><span>Type de sortie</span><input class="input" name="type" maxlength="40" value="${esc(p.type)}"></label>
      </div>
      <div class="grid-3 tight">
        <label class="field"><span>Distance (km)</span><input class="input num" type="number" min="0" name="km" value="${p.km}"></label>
        <label class="field"><span>Trajet (min)</span><input class="input num" type="number" min="0" name="minutes" value="${p.minutes}"></label>
        <label class="field"><span>Budget / pers.</span><div class="input-money"><input class="input" name="budget" inputmode="decimal" value="${centsToInput(p.budgetPerPersonCents)}"><span>€</span></div></label>
      </div>
      <label class="field"><span>Activités (une par ligne)</span><textarea class="input" name="activities" rows="3">${esc((p.activities || []).join('\n'))}</textarea></label>
      <label class="field"><span>Possibilités gratuites (une par ligne)</span><textarea class="input" name="free" rows="2">${esc((p.free || []).join('\n'))}</textarea></label>
      <label class="toggle"><input type="checkbox" name="verified" ${p.verified ? 'checked' : ''}><span class="tg"></span>Informations vérifiées</label>
      <div class="modal-actions">
        ${isEdit ? `<button type="button" class="btn btn-ghost text-bad" data-del>Supprimer</button>` : ''}
        <span class="grow"></span>
        <button type="button" class="btn btn-ghost" data-close>Annuler</button>
        <button class="btn btn-primary">Enregistrer</button>
      </div></form>`,
    onMount(el, close) {
      const form = el.querySelector('[data-f]');
      const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 12);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = formValues(form);
        const budget = toCents(v.budget || '0');
        if (!v.name.trim()) { toast('Nom requis', 'error'); return; }
        if (budget === null || budget < 0) { toast('Budget invalide', 'error'); return; }
        const next = { ...p, name: v.name.trim(), type: v.type.trim(), km: Math.max(0, Number(v.km) || 0), minutes: Math.max(0, Math.round(Number(v.minutes) || 0)), budgetPerPersonCents: budget, activities: lines(v.activities), free: lines(v.free), verified: !!v.verified };
        run(async () => editDoc('guide', (d) => { if (isEdit) d.places[index] = next; else d.places.push(next); }), 'Enregistré').then((ok) => ok && close());
      });
      const del = form.querySelector('[data-del]');
      if (del) del.addEventListener('click', async () => {
        if (await confirmDialog({ title: `Supprimer ${p.name} ?`, text: 'La destination sera retirée du guide.', confirmLabel: 'Supprimer', danger: true })) {
          editDoc('guide', (d) => { d.places.splice(index, 1); });
          close();
        }
      });
    },
  });
}
