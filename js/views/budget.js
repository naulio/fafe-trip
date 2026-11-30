// Mon budget — « Combien me reste-t-il à économiser ? »
import { state, me, prefs, emit, addFund, updateFund, deleteFund, updateMember, canEditFund } from '../store.js';
import { derive } from '../derive.js';
import { savingsScenarios, ratePlan, formatDateFR } from '../finance.js';
import { fmt, toCents, fmtPct } from '../money.js';
import { esc, icon, progressBar, segmented, openModal, run, confirmDialog, centsToInput, empty, tip, formValues, bindSeg } from '../ui.js';
import * as simulator from './simulator.js';
import { queueFx } from '../effects.js';

export const meta = { id: 'budget', title: 'Mon budget', question: 'Combien me reste-t-il à économiser ?', icon: 'wallet' };

const STATUS_LABEL = { confirmed: 'Confirmé', planned: 'Prévu', hypothetical: 'Hypothétique' };
const PERIOD_LABEL = { day: 'jour', week: 'semaine', month: 'mois' };

export function render() {
  const tab = prefs.get('tab:budget', 'plan');
  const inner = tab === 'sim' ? simulator.render() : renderPlan();
  const html = `
    <div class="tabs" role="tablist">
      <button class="tab ${tab === 'plan' ? 'on' : ''}" data-tab="plan" role="tab">Mon plan d'épargne</button>
      <button class="tab ${tab === 'sim' ? 'on' : ''}" data-tab="sim" role="tab">Simulateur</button>
    </div>
    ${inner.html}`;
  return {
    html,
    mount(el) {
      el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { prefs.set('tab:budget', b.dataset.tab); emit(); }));
      inner.mount(el);
    },
  };
}

function renderPlan() {
  const x = derive();
  const m = me();
  if (!m || !x.myFin) return { html: empty('user-x', 'Profil introuvable dans ce groupe.'), mount() {} };
  const f = x.myFin;
  const n = x.myNeeds;
  const scen = savingsScenarios(f.remaining, x.t, x.d.start, state.defaults.savingsScenarios);
  const plan = m.savings_plan || {};
  const presets = state.defaults.savingsRatePresets;
  const rate = plan.amountCents ? ratePlan(plan, f.remaining, x.t, x.d.start) : null;
  const canSpend = f.confirmed - x.myConsumption;
  const kinds = state.defaults.fundKinds;
  const kindLabel = (k) => (kinds.find((z) => z.id === k) || {}).label || k;
  const entries = [...f.entries].sort((a, b) => String(b.entry_date).localeCompare(String(a.entry_date)));
  const maxSched = Math.max(1, ...(n ? n.schedule.map((s) => s.cents) : [1]));

  const needView = prefs.get('budget:need', 'months');
  const html = `
  <div class="panes panes-3">
    <div class="col">
      <section class="card hero hero-budget">
        <div class="hero-main">
          <span class="eyebrow">Reste à économiser</span>
          <div class="money-hero ${f.remaining ? '' : 'text-ok'}" ${f.remaining ? `data-count="budget-remaining" data-cents="${f.remaining}"` : ''}>${f.remaining ? fmt(f.remaining) : 'Objectif atteint'}</div>
          ${progressBar({ confirmed: f.confirmed, planned: f.planned, goal: f.goal })}
          <div class="legend">
            <span><i class="sw sw-c"></i>Confirmé ${fmt(f.confirmed)}</span>
            <span><i class="sw sw-p"></i>Prévu ${fmt(f.planned)}</span>
            <span><i class="sw sw-h"></i>Hypothétique ${fmt(f.hypothetical)} ${tip('Jamais compté comme disponible.')}</span>
          </div>
        </div>
        <form class="goal-box" data-goal>
          <label class="field"><span>Mon objectif ${tip(`Par défaut ${fmt(state.defaults.trip.budgetPerPersonCents)}. Au-delà du budget maximal, un avertissement s'affiche.`)}</span>
            <div class="input-money"><input class="input" name="goal" inputmode="decimal" value="${centsToInput(f.goal)}" data-write aria-label="Objectif en euros"><span>€</span></div>
          </label>
          <span class="muted small">${fmtPct(f.progress)} atteint${f.surplus ? ` · ${fmt(f.surplus)} d'avance` : ''}</span>
        </form>
      </section>
      <section class="card">
        <header class="card-head"><h3>Ce que je peux dépenser ${tip('Disponible = confirmé moins ma part des dépenses. Solde : ce que le groupe vous doit (+) ou que vous devez (−).')}</h3></header>
        <div class="tiles-3 tiles-rows">
          <div class="tile"><span>Ma part dépensée <span class="muted-2">sur ${fmt(x.sim.estimatedPerPerson)} prévus</span></span><b>${fmt(x.myConsumption)}</b></div>
          <div class="tile"><span>Disponible</span><b class="${canSpend < 0 ? 'text-bad' : 'text-ok'}">${fmt(canSpend)}</b></div>
          <div class="tile"><span>Solde des dépenses</span><b class="${x.myBalance > 0 ? 'text-ok' : x.myBalance < 0 ? 'text-bad' : ''}">${fmt(x.myBalance, { sign: true })}</b></div>
        </div>
      </section>
    </div>

    <div class="col">
      <section class="card fill">
        <header class="card-head"><h3>Rythme nécessaire ${tip('Réparti selon les jours réellement restants dans chaque mois.')}</h3><span class="chip">${n ? `${n.days} jours · ${n.months.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} mois` : ''}</span></header>
        ${!f.remaining ? empty('party-popper', 'Rien à épargner : objectif atteint.') : !n || !n.feasible ? empty('clock', 'Date de départ atteinte.') : `
          <div class="tiles-3">
            <div class="tile"><span>Par mois</span><b>${fmt(n.perMonth)}</b></div>
            <div class="tile"><span>Par semaine</span><b>${fmt(n.perWeek)}</b></div>
            <div class="tile"><span>Par jour</span><b>${fmt(n.perDay)}</b></div>
          </div>
          <div class="seg" role="tablist">
            <button class="seg-opt ${needView === 'months' ? 'on' : ''}" data-need="months">Mois par mois</button>
            <button class="seg-opt ${needView === 'scen' ? 'on' : ''}" data-need="scen">Scénarios</button>
          </div>
          <div class="scroll">
            ${needView === 'scen' ? `<div class="scen">${scen.map((s) => `
              <div class="scen-col">
                <span class="scen-name">${esc(s.label)}</span>
                <b>${s.feasible ? `${fmt(s.needs.perMonth)}<small> par mois</small>` : 'Trop tard'}</b>
                <span class="muted small">${esc(s.hint)}${s.feasible ? ` · ${formatDateFR(s.target, { day: 'numeric', month: 'short' })}` : ''}</span>
              </div>`).join('')}</div>`
    : `<ul class="sched-list">${n.schedule.map((s) => `
              <li><span class="cap">${esc(s.label)}</span><span class="muted small">${s.days} j</span>
                <span class="sched-bar"><i style="width:${(s.cents / maxSched) * 100}%"></i></span><b>${fmt(s.cents)}</b></li>`).join('')}
            </ul>`}
          </div>`}
      </section>
      <section class="card">
        <header class="card-head"><h3>Mon rythme d'épargne</h3></header>
        <div class="chips">
          ${presets.map((p) => `<button class="chip-btn ${plan.preset === p.id ? 'on' : ''}" data-preset="${p.id}" data-write>${esc(p.label)}</button>`).join('')}
          <button class="chip-btn ${plan.preset === 'custom' ? 'on' : ''}" data-preset="custom" data-write>Personnalisé</button>
        </div>
        ${plan.preset === 'custom' ? `
          <form class="row-form" data-custom-rate>
            <div class="input-money"><input class="input" name="amount" inputmode="decimal" value="${centsToInput(plan.amountCents)}" aria-label="Montant"><span>€</span></div>
            <select class="input" name="period" aria-label="Période">${['week', 'month', 'day'].map((p) => `<option value="${p}" ${plan.period === p ? 'selected' : ''}>par ${PERIOD_LABEL[p]}</option>`).join('')}</select>
            <button class="btn btn-primary" data-write>Appliquer</button>
          </form>` : ''}
        ${rate ? `<div class="verdict ${rate.reaches ? 'ok' : 'bad'}">
            <div><b>${rate.reaches ? `Objectif atteint le ${formatDateFR(rate.reachDate)}` : `Il manquera ${fmt(rate.shortfall)} au départ`}</b>
            <span class="muted small">${fmt(rate.amount)} par ${PERIOD_LABEL[rate.period]} × ${rate.occurrences} = ${fmt(rate.projected)} d'ici le départ</span></div>
          </div>` : f.remaining ? '<p class="muted small">Choisissez un rythme pour vérifier s\'il suffit.</p>' : ''}
      </section>
    </div>

    <div class="col">
      <section class="card fill">
        <header class="card-head"><h3>Mon argent pour le voyage</h3><span class="chip">${entries.length}</span></header>
        <div class="row gap-s"><button class="btn btn-sm btn-primary" data-quick-save data-write>J'ai économisé</button><button class="btn btn-sm" data-add-fund data-write>Autre somme</button></div>
        <div class="scroll">
        ${entries.length ? `<ul class="list">${entries.map((e) => `
          <li class="list-row status-${e.status}">
            <label class="check" title="Somme réellement disponible">
              <input type="checkbox" data-confirm="${e.id}" ${e.status === 'confirmed' ? 'checked' : ''} ${canEditFund(e) ? '' : 'disabled'} data-write>
              <span class="box">${icon('check')}</span>
            </label>
            <div class="grow"><b>${esc(e.label || kindLabel(e.kind))}</b><span class="muted small">${esc(kindLabel(e.kind))} · ${formatDateFR(e.entry_date, { day: 'numeric', month: 'short' })} · <span class="${e.status === 'confirmed' ? 'text-ok' : ''}">${STATUS_LABEL[e.status]}</span></span></div>
            <b class="amount">${fmt(e.amount_cents)}</b>
            <button class="icon-btn sm" data-edit-fund="${e.id}" aria-label="Modifier" data-write>${icon('pencil')}</button>
          </li>`).join('')}</ul>` : empty('wallet', 'Ajoutez l\'argent déjà disponible ou prévu. Cochez une somme quand elle est réellement disponible.')}
        </div>
      </section>
    </div>
  </div>`;

  function mount(el) {
    const goalForm = el.querySelector('[data-goal]');
    const goalInput = goalForm.querySelector('input');
    const saveGoal = async () => {
      const c = toCents(goalInput.value);
      if (c === null || c < 0) { goalInput.value = centsToInput(f.goal); return run(() => { throw new Error('Objectif invalide'); }); }
      if (c === f.goal) return null;
      const max = state.defaults.trip.maxGoalWarningCents;
      if (c > max && !(await confirmDialog({ title: 'Objectif élevé', text: `Cet objectif dépasse le budget maximal de ${fmt(max)} par personne. Le conserver ?`, confirmLabel: 'Conserver' }))) {
        goalInput.value = centsToInput(f.goal);
        return null;
      }
      return run(() => updateMember(m.id, { goal_cents: c }), 'Objectif mis à jour');
    };
    goalForm.addEventListener('submit', (e) => { e.preventDefault(); goalInput.blur(); });
    el.querySelectorAll('[data-need]').forEach((b) => b.addEventListener('click', () => { prefs.set('budget:need', b.dataset.need); emit(); }));
    goalInput.addEventListener('change', saveGoal);

    el.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.preset;
      if (id === 'custom') return run(() => updateMember(m.id, { savings_plan: { preset: 'custom', amountCents: plan.amountCents || 3000, period: plan.period || 'week' } }));
      const p = presets.find((z) => z.id === id);
      return run(() => updateMember(m.id, { savings_plan: { preset: p.id, amountCents: p.amountCents, period: p.period } }));
    }));
    const cr = el.querySelector('[data-custom-rate]');
    if (cr) cr.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formValues(cr);
      const c = toCents(v.amount);
      run(async () => {
        if (!(c > 0)) throw new Error('Montant invalide');
        await updateMember(m.id, { savings_plan: { preset: 'custom', amountCents: c, period: v.period } });
      }, 'Rythme enregistré');
    });

    el.querySelectorAll('[data-confirm]').forEach((cb) => cb.addEventListener('change', () => {
      run(() => updateFund(cb.dataset.confirm, { status: cb.checked ? 'confirmed' : 'planned' }));
    }));
    el.querySelector('[data-quick-save]').addEventListener('click', () => fundModal({ kind: 'saving', status: 'confirmed' }, true));
    el.querySelector('[data-add-fund]').addEventListener('click', () => fundModal({ kind: 'available', status: 'confirmed' }));
    el.querySelectorAll('[data-edit-fund]').forEach((b) => b.addEventListener('click', () => fundModal(state.funds.find((z) => z.id === b.dataset.editFund))));
  }
  return { html, mount };
}

function fundModal(fund, quick = false) {
  const kinds = state.defaults.fundKinds;
  const isEdit = !!fund.id;
  openModal({
    title: isEdit ? 'Modifier la somme' : quick ? 'J\'ai économisé' : 'Ajouter une somme',
    body: `
      <form class="form" data-f>
        <label class="field"><span>Montant</span><div class="input-money big"><input class="input" name="amount" inputmode="decimal" required value="${isEdit ? centsToInput(fund.amount_cents) : ''}" placeholder="0"><span>€</span></div></label>
        ${quick ? '' : `
        <label class="field"><span>Type</span><select class="input" name="kind">${kinds.map((k) => `<option value="${k.id}" data-def="${k.defaultStatus}" ${fund.kind === k.id ? 'selected' : ''}>${esc(k.label)}</option>`).join('')}</select></label>
        <div class="field"><span>Statut ${tip('Seul « Confirmé » compte comme argent réellement disponible.')}</span>
          ${segmented('status', [{ value: 'confirmed', label: 'Confirmé', icon: 'check' }, { value: 'planned', label: 'Prévu', icon: 'clock' }, { value: 'hypothetical', label: 'Hypothétique', icon: 'help-circle' }], fund.status)}</div>`}
        <div class="grid-2 tight">
          <label class="field"><span>Libellé (facultatif)</span><input class="input" name="label" maxlength="80" value="${esc(fund.label || '')}"></label>
          <label class="field"><span>Date</span><input class="input" type="date" name="entry_date" value="${esc(fund.entry_date || new Date().toISOString().slice(0, 10))}"></label>
        </div>
        <div class="modal-actions">
          ${isEdit ? `<button type="button" class="btn btn-ghost text-bad" data-del>Supprimer</button>` : ''}
          <span class="grow"></span>
          <button type="button" class="btn btn-ghost" data-close>Annuler</button>
          <button class="btn btn-primary">${isEdit ? 'Enregistrer' : 'Ajouter'}</button>
        </div>
      </form>`,
    onMount(el, close) {
      const form = el.querySelector('[data-f]');
      bindSeg(form);
      const kindSel = form.querySelector('[name=kind]');
      if (kindSel && !isEdit) kindSel.addEventListener('change', () => {
        const def = kindSel.selectedOptions[0].dataset.def;
        const radio = form.querySelector(`[name=status][value=${def}]`);
        if (radio) { radio.checked = true; radio.dispatchEvent(new Event('change', { bubbles: true })); }
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const v = formValues(form);
        const amount = toCents(v.amount);
        const row = { amount_cents: amount, label: v.label ? v.label.trim() : null, entry_date: v.entry_date, kind: v.kind || fund.kind, status: v.status || fund.status };
        const ok = await run(async () => {
          if (amount === null || amount < 0) throw new Error('Montant invalide');
          if (isEdit) await updateFund(fund.id, row);
          else await addFund(row);
        }, isEdit ? 'Enregistré' : 'Ajouté');
        if (ok && quick) queueFx('saved');
        if (ok) close();
      });
      const del = form.querySelector('[data-del]');
      if (del) del.addEventListener('click', async () => {
        if (await confirmDialog({ title: 'Supprimer cette somme ?', text: `${fmt(fund.amount_cents)} sera retiré de votre budget.`, confirmLabel: 'Supprimer', danger: true })) {
          if (await run(() => deleteFund(fund.id), 'Supprimé')) close();
        }
      });
    },
  });
}
