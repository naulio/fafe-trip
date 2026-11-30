// Planning modifiable des jours du voyage.
import { state, dates, doc, editDoc, savePlanItem, deletePlanItem, movePlanItem, sortPlan } from '../store.js';
import { addDaysISO, formatDateFR } from '../finance.js';
import { fmt, toCents, sum } from '../money.js';
import { esc, icon, avatar, openModal, run, confirmDialog, centsToInput, formValues } from '../ui.js';

export function render() {
  const d = dates();
  const titles = doc('planning').dayTitles || [];
  const days = Array.from({ length: Math.min(60, d.days) }, (_, i) => i + 1);
  const n = state.members.length;
  const perPersonTotal = sum(state.plan_items.map((p) => p.budget_cents));
  const orphan = state.plan_items.filter((p) => p.day > days.length);

  const html = `
  <div class="panes panes-side">
  <div class="side-kpis">
    <div class="kpi"><div class="kpi-label">Séjour</div><div class="kpi-value">${d.nights} nuits</div><div class="kpi-sub">${formatDateFR(d.start, { day: 'numeric', month: 'short' })} → ${formatDateFR(d.end, { day: 'numeric', month: 'short', year: 'numeric' })}</div></div>
    <div class="kpi"><div class="kpi-label">Activités</div><div class="kpi-value">${state.plan_items.length}</div></div>
    <div class="kpi"><div class="kpi-label">Budget activités</div><div class="kpi-value">${fmt(perPersonTotal)}</div><div class="kpi-sub">par personne, pour les participants</div></div>
    ${orphan.length ? `<div class="banner warn"><span>${orphan.length} activité(s) hors des dates du voyage : modifiez leur jour.</span></div>` : ''}
  </div>
  <section class="card fill">
  <div class="scroll">
  <ol class="timeline">${days.map((day) => {
    const iso = addDaysISO(d.start, day - 1);
    const items = state.plan_items.filter((p) => p.day === day).sort(sortPlan);
    const dayBudget = sum(items.map((p) => p.budget_cents));
    return `<li class="tl-day">
      <div class="tl-dot">${day}</div>
      <div class="tl-body card">
        <header class="card-head">
          <div><span class="eyebrow">J${day} · ${formatDateFR(iso, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
            <input class="input title-input" data-day-title="${day}" value="${esc(titles[day - 1] || '')}" placeholder="Thème du jour" maxlength="40" aria-label="Thème du jour ${day}"></div>
          <div class="row gap-s">${dayBudget ? `<span class="chip">${fmt(dayBudget)}/pers.</span>` : ''}<button class="btn btn-sm" data-add="${day}" data-write>Ajouter</button></div>
        </header>
        ${items.length ? `<ul class="acts">${items.map((p, i) => `
          <li>
            <span class="act-time">${esc(p.time || '—')}</span>
            <div class="grow"><b>${esc(p.title)}</b>
              <span class="muted small">${p.place ? esc(p.place) : ''}${p.budget_cents ? ` · ${fmt(p.budget_cents)} par personne` : ''} · ${p.participant_ids.length ? `${p.participant_ids.length} sur ${n}` : 'tout le groupe'}</span>
              ${p.notes ? `<span class="small act-notes">${esc(p.notes)}</span>` : ''}
              ${p.participant_ids.length ? `<span class="avatars">${p.participant_ids.slice(0, 8).map((id) => avatar(state.members.find((m) => m.id === id), 'xs')).join('')}</span>` : ''}
            </div>
            <div class="act-tools">
              <button class="icon-btn sm" data-move="${p.id}:-1" ${i === 0 ? 'disabled' : ''} aria-label="Monter" data-write>${icon('chevron-up')}</button>
              <button class="icon-btn sm" data-move="${p.id}:1" ${i === items.length - 1 ? 'disabled' : ''} aria-label="Descendre" data-write>${icon('chevron-down')}</button>
              <button class="icon-btn sm" data-edit="${p.id}" aria-label="Modifier" data-write>${icon('pencil')}</button>
            </div>
          </li>`).join('')}</ul>` : '<p class="muted small">Journée libre.</p>'}
      </div></li>`;
  }).join('')}</ol>
  ${orphan.length ? `<h3 class="mt">Hors dates</h3><ul class="acts">${orphan.map((p) => `<li><span class="act-time">J${p.day}</span><b class="grow">${esc(p.title)}</b><button class="icon-btn sm" data-edit="${p.id}" aria-label="Modifier" data-write>${icon('pencil')}</button></li>`).join('')}</ul>` : ''}
  </div>
  </section>
  </div>`;

  function mount(el) {
    el.querySelectorAll('[data-day-title]').forEach((inp) => inp.addEventListener('change', () => {
      const i = Number(inp.dataset.dayTitle) - 1;
      editDoc('planning', (docu) => {
        const arr = docu.dayTitles || [];
        while (arr.length <= i) arr.push('');
        arr[i] = inp.value.trim().slice(0, 40);
        docu.dayTitles = arr;
      });
    }));
    el.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => planModal({ day: Number(b.dataset.add), participant_ids: [] }, days.length)));
    el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => planModal(state.plan_items.find((p) => p.id === b.dataset.edit), days.length)));
    el.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', () => {
      const [id, delta] = b.dataset.move.split(':');
      run(() => movePlanItem(id, Number(delta)));
    }));
  }
  return { html, mount };
}

function planModal(p, dayCount) {
  const isEdit = !!p.id;
  const sel = new Set(p.participant_ids || []);
  const d = dates();
  openModal({
    title: isEdit ? 'Modifier l\'activité' : 'Nouvelle activité',
    wide: true,
    body: `<form class="form" data-f>
      <label class="field"><span>Activité</span><input class="input" name="title" required maxlength="80" value="${esc(p.title || '')}" placeholder="Visite, plage, dîner…"></label>
      <div class="grid-3 tight">
        <label class="field"><span>Jour</span><select class="input" name="day">${Array.from({ length: Math.max(dayCount, p.day || 1) }, (_, i) => `<option value="${i + 1}" ${p.day === i + 1 ? 'selected' : ''}>J${i + 1} · ${formatDateFR(addDaysISO(d.start, i), { weekday: 'short', day: 'numeric', month: 'short' })}</option>`).join('')}</select></label>
        <label class="field"><span>Heure</span><input class="input" type="time" name="time" value="${esc(p.time || '')}"></label>
        <label class="field"><span>Budget / pers.</span><div class="input-money"><input class="input" name="budget" inputmode="decimal" value="${centsToInput(p.budget_cents || 0)}"><span>€</span></div></label>
      </div>
      <label class="field"><span>Lieu</span><input class="input" name="place" maxlength="80" value="${esc(p.place || '')}"></label>
      <div class="field"><span>Participants <small class="muted">(aucun coché = tout le groupe)</small></span>
        <div class="pick-grid">${state.members.map((m) => `<label class="pick ${sel.has(m.id) ? 'on' : ''}"><input type="checkbox" name="pids" value="${m.id}" ${sel.has(m.id) ? 'checked' : ''}>${avatar(m, 'xs')}<span>${esc(m.display_name)}</span></label>`).join('')}</div></div>
      <label class="field"><span>Notes</span><textarea class="input" name="notes" rows="2" maxlength="400">${esc(p.notes || '')}</textarea></label>
      <div class="modal-actions">
        ${isEdit ? `<button type="button" class="btn btn-ghost text-bad" data-del>Supprimer</button>` : ''}
        <span class="grow"></span>
        <button type="button" class="btn btn-ghost" data-close>Annuler</button>
        <button class="btn btn-primary">${isEdit ? 'Enregistrer' : 'Ajouter'}</button>
      </div></form>`,
    onMount(el, close) {
      const form = el.querySelector('[data-f]');
      form.addEventListener('change', (e) => { if (e.target.name === 'pids') e.target.closest('.pick').classList.toggle('on', e.target.checked); });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const v = formValues(form);
        const budget = toCents(v.budget || '0');
        const ok = await run(async () => {
          if (budget === null || budget < 0) throw new Error('Budget invalide');
          await savePlanItem({ id: p.id, day: Number(v.day), time: v.time, title: v.title, place: v.place, budget_cents: budget, participant_ids: [].concat(v.pids || []), notes: v.notes });
        }, isEdit ? 'Activité modifiée' : 'Activité ajoutée');
        if (ok) close();
      });
      const del = form.querySelector('[data-del]');
      if (del) del.addEventListener('click', async () => {
        if (await confirmDialog({ title: 'Supprimer l\'activité ?', text: `« ${p.title} »`, confirmLabel: 'Supprimer', danger: true })) {
          if (await run(() => deletePlanItem(p.id), 'Supprimée')) close();
        }
      });
    },
  });
}
