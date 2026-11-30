// Cagnotte — « Combien avons-nous réellement ? »
import { state, me, isAdmin, canEditContribution, addContribution, updateContribution, deleteContribution, setContributionStatus, memberName, memberById } from '../store.js';
import { derive } from '../derive.js';
import { fmt, fmtPct, pct, toCents } from '../money.js';
import { formatDateFR } from '../finance.js';
import { esc, icon, avatar, progressBar, openModal, run, confirmDialog, centsToInput, empty, tip, segmented, formValues, bindSeg } from '../ui.js';

export const meta = { id: 'cagnotte', title: 'Cagnotte', question: 'Combien avons-nous réellement ?', icon: 'piggy-bank' };

const STATUS = { promised: ['Promis', 'clock'], paid: ['Versé', 'send'], confirmed: ['Confirmé', 'badge-check'] };

export function render() {
  const x = derive();
  const pot = x.pot;
  const admin = isAdmin();
  const contribByMember = new Map(state.members.map((m) => [m.id, { confirmed: 0, pending: 0 }]));
  for (const c of state.contributions) {
    const row = contribByMember.get(c.member_id);
    if (!row) continue;
    if (c.status === 'confirmed') row.confirmed += c.amount_cents;
    else row.pending += c.amount_cents;
  }
  const history = [...state.contributions].sort((a, b) => String(b.contributed_on).localeCompare(String(a.contributed_on)) || String(b.created_at).localeCompare(String(a.created_at)));
  const realRatio = pct(x.group.confirmed, x.group.budgetMax);

  const html = `
  <section class="card hero hero-budget">
    <div class="hero-main">
      <span class="eyebrow">Argent réellement disponible pour partir</span>
      <div class="money-hero" data-count="pot-confirmed" data-cents="${x.group.confirmed}">${fmt(x.group.confirmed)}</div>
      ${progressBar({ confirmed: x.group.confirmed, planned: x.group.planned, goal: x.group.budgetMax })}
      <span class="muted small">${fmtPct(realRatio)} du budget maximal (${fmt(x.group.budgetMax)}) · ${fmt(x.group.planned)} prévus en plus</span>
    </div>
    <div class="tiles-3">
      <div class="tile"><span>Personnel confirmé</span><b>${fmt(x.group.confirmed)}</b></div>
      <div class="tile"><span>Versé en cagnotte ${tip('Déjà inclus dans l\'argent personnel des participants : ces montants ne s\'additionnent pas.')}</span><b>${fmt(pot.confirmed)}</b></div>
      <div class="tile"><span>Déjà dépensé</span><b>${fmt(x.stats.total)}</b></div>
    </div>
  </section>

  <section class="card">
    <header class="card-head"><h3>Cagnotte commune</h3>
      <button class="btn btn-sm btn-primary" data-add data-write>Je verse</button></header>
    <div class="kpis inner">
      <div class="kpi"><div class="kpi-label">Total confirmé</div><div class="kpi-value text-ok" data-count="pot-pot" data-cents="${pot.confirmed}">${fmt(pot.confirmed)}</div></div>
      <div class="kpi"><div class="kpi-label">Prévisionnel ${tip('Confirmé + versé (à confirmer) + promis.')}</div><div class="kpi-value">${fmt(pot.forecast)}</div></div>
      <div class="kpi"><div class="kpi-label">Reste à collecter</div><div class="kpi-value ${pot.toCollect ? 'text-warn' : 'text-ok'}">${fmt(pot.toCollect)}</div></div>
      <div class="kpi"><div class="kpi-label">Objectif</div><div class="kpi-value">${fmt(pot.target)}</div><div class="kpi-sub">${fmt(x.s.potTargetPerPersonCents)} par personne</div></div>
    </div>
    ${progressBar({ confirmed: pot.confirmed, planned: pot.paid + pot.promised, goal: pot.target })}
  </section>

    <section class="card fill">
      <header class="card-head"><h3>Par participant</h3><span class="muted small">confirmé · versé en cagnotte</span></header>
      <div class="scroll"><ul class="list">${x.group.rows.map((r) => {
    const c = contribByMember.get(r.member.id);
    return `<li class="list-row">
          ${avatar(r.member)}
          <div class="grow"><b>${esc(r.member.display_name)}</b>${progressBar({ confirmed: r.confirmed, planned: r.planned, goal: r.goal, slim: true })}</div>
          <div class="r"><b>${fmt(r.confirmed)}</b><span class="muted small"> / ${fmt(r.goal)}</span><div class="muted small">cagnotte ${fmt(c.confirmed)}${c.pending ? ` + ${fmt(c.pending)}` : ''}</div></div>
        </li>`;
  }).join('')}</ul></div>
    </section>

    <section class="card fill">
      <header class="card-head"><h3>Historique des versements</h3><span class="chip">${history.length}</span></header>
      <div class="scroll">${history.length ? `<ul class="list">${history.map((c) => `
        <li class="list-row" data-cid="${c.id}">
          ${admin ? `<label class="check" title="Confirmé par le trésorier"><input type="checkbox" data-confirm="${c.id}" ${c.status === 'confirmed' ? 'checked' : ''} data-write><span class="box">${icon('check')}</span></label>` : ''}
          ${avatar(memberById(c.member_id))}
          <div class="grow"><b>${esc(memberName(c.member_id))}</b><span class="muted small">${formatDateFR(c.contributed_on, { day: 'numeric', month: 'short', year: 'numeric' })}${c.comment ? ` · ${esc(c.comment)}` : ''}</span></div>
          <span class="pill pill-${c.status}">${STATUS[c.status][0]}</span>
          <b class="amount">${fmt(c.amount_cents)}</b>
          ${canEditContribution(c) ? `<button class="icon-btn sm" data-edit="${c.id}" aria-label="Modifier" data-write>${icon('pencil')}</button>` : ''}
        </li>`).join('')}</ul>` : empty('piggy-bank', 'Aucun versement pour l\'instant.')}</div>
      ${!admin && history.some((c) => c.status !== 'confirmed') ? '<p class="muted small">Un administrateur confirme la réception des versements.</p>' : ''}
    </section>`;

  function mount(el) {
    el.querySelector('[data-add]').addEventListener('click', () => contributionModal({ status: 'paid' }));
    el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => contributionModal(state.contributions.find((c) => c.id === b.dataset.edit))));
    el.querySelectorAll('[data-confirm]').forEach((cb) => cb.addEventListener('change', () => {
      run(() => setContributionStatus(cb.dataset.confirm, cb.checked ? 'confirmed' : 'paid'), cb.checked ? 'Versement confirmé' : 'Confirmation retirée');
    }));
  }
  return { html, mount };
}

function contributionModal(c) {
  const isEdit = !!c.id;
  const m = me();
  openModal({
    title: isEdit ? 'Modifier le versement' : 'Verser dans la cagnotte',
    body: `<form class="form" data-f>
      <p class="muted small">${icon('user')} ${esc(m ? m.display_name : '')}</p>
      <label class="field"><span>Montant</span><div class="input-money big"><input class="input" name="amount" inputmode="decimal" required value="${isEdit ? centsToInput(c.amount_cents) : ''}" placeholder="0"><span>€</span></div></label>
      <div class="field"><span>Statut</span>${segmented('status', [{ value: 'promised', label: 'Promis', icon: 'clock' }, { value: 'paid', label: 'Versé', icon: 'send' }], c.status)}</div>
      <div class="grid-2 tight">
        <label class="field"><span>Date</span><input class="input" type="date" name="date" value="${esc(c.contributed_on || new Date().toISOString().slice(0, 10))}"></label>
        <label class="field"><span>Commentaire</span><input class="input" name="comment" maxlength="280" value="${esc(c.comment || '')}" placeholder="Facultatif"></label>
      </div>
      <div class="modal-actions">
        ${isEdit ? `<button type="button" class="btn btn-ghost text-bad" data-del>Supprimer</button>` : ''}
        <span class="grow"></span>
        <button type="button" class="btn btn-ghost" data-close>Annuler</button>
        <button class="btn btn-primary">${isEdit ? 'Enregistrer' : 'Ajouter'}</button>
      </div></form>`,
    onMount(el, close) {
      const form = el.querySelector('[data-f]');
      bindSeg(form);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const v = formValues(form);
        const amount = toCents(v.amount);
        const row = { amount_cents: amount, status: v.status, contributed_on: v.date, comment: v.comment ? v.comment.trim() : null };
        const ok = await run(async () => {
          if (!(amount > 0)) throw new Error('Montant invalide');
          if (isEdit) await updateContribution(c.id, row);
          else await addContribution(row);
        }, 'Enregistré');
        if (ok) close();
      });
      const del = form.querySelector('[data-del]');
      if (del) del.addEventListener('click', async () => {
        if (await confirmDialog({ title: 'Supprimer ce versement ?', text: `${fmt(c.amount_cents)} — action définitive.`, confirmLabel: 'Supprimer', danger: true })) {
          if (await run(() => deleteContribution(c.id), 'Supprimé')) close();
        }
      });
    },
  });
}

