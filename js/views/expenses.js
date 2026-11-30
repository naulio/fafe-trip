// Dépenses — « Qui a payé quoi ? » (répartition, soldes, remboursements optimisés)
import { state, me, prefs, emit, saveExpense, deleteExpense, recordSettlement, canEditExpense, memberName, memberById, categoryById } from '../store.js';
import { derive } from '../derive.js';
import { settle, buildShares } from '../ledger.js';
import { expensesCSV } from '../snapshot.js';
import { fmt, toCents, sum, splitEqual } from '../money.js';
import { formatDateFR } from '../finance.js';
import { strikeRow } from '../effects.js';
import { esc, icon, avatar, openModal, run, confirmDialog, centsToInput, empty, segmented, bindSeg, download, formValues, tip } from '../ui.js';

export const meta = { id: 'depenses', title: 'Dépenses', question: 'Qui a payé quoi ?', icon: 'receipt' };

export function render() {
  const x = derive();
  const m = me();
  const tab = prefs.get('tab:exp', 'list');
  const filter = prefs.get('exp:filter', { cat: 'all', scope: 'all', q: '', mine: false });
  const cats = state.defaults.expenseCategories;
  const transfers = settle(x.balances);

  const list = state.expenses
    .filter((e) => (filter.cat === 'all' ? true : filter.cat === 'remboursement' ? e.is_transfer : e.category === filter.cat))
    .filter((e) => (filter.scope === 'all' ? true : e.scope === filter.scope))
    .filter((e) => (!filter.mine || !m ? true : e.payer_id === m.id || (e.shares || []).some((s) => s.member_id === m.id)))
    .filter((e) => (!filter.q ? true : `${e.title} ${e.description || ''} ${memberName(e.payer_id)}`.toLowerCase().includes(filter.q.toLowerCase())))
    .sort((a, b) => String(b.spent_on).localeCompare(String(a.spent_on)) || String(b.created_at).localeCompare(String(a.created_at)));

  const groups = new Map();
  for (const e of list) {
    if (!groups.has(e.spent_on)) groups.set(e.spent_on, []);
    groups.get(e.spent_on).push(e);
  }
  const maxAbs = Math.max(1, ...x.balances.map((b) => Math.abs(b.net)));
  const myShare = (e) => (m ? ((e.shares || []).find((s) => s.member_id === m.id) || { cents: 0 }).cents : 0);

  const html = `
  <div class="exp-top">
    <div class="kpi"><div class="kpi-label">Collectif</div><div class="kpi-value">${fmt(x.stats.collective)}</div></div>
    <div class="kpi"><div class="kpi-label">Personnel</div><div class="kpi-value">${fmt(x.stats.personal)}</div></div>
    <div class="kpi"><div class="kpi-label">Mon solde</div><div class="kpi-value ${x.myBalance > 0 ? 'text-ok' : x.myBalance < 0 ? 'text-bad' : ''}" data-count="exp-balance" data-cents="${x.myBalance}" data-sign>${fmt(x.myBalance, { sign: true })}</div><div class="kpi-sub">${x.myBalance > 0 ? 'on vous doit' : x.myBalance < 0 ? 'vous devez' : "à l'équilibre"}</div></div>
    <div class="action-bar">
      <button class="btn btn-primary" data-add data-write>Ajouter une dépense</button>
      <button class="btn btn-ghost btn-sm" data-csv>Exporter en CSV</button>
    </div>
  </div>

  <div class="tabs" role="tablist">
    <button class="tab ${tab === 'list' ? 'on' : ''}" data-tab="list">Dépenses</button>
    <button class="tab ${tab === 'bal' ? 'on' : ''}" data-tab="bal">Soldes</button>
    <button class="tab ${tab === 'settle' ? 'on' : ''}" data-tab="settle">Rembourser${transfers.length ? ` <span class="badge">${transfers.length}</span>` : ''}</button>
  </div>

  ${tab === 'list' ? `
  <section class="card fill">
    <div class="filters">
      <div class="search">${icon('search')}<input class="input" type="search" placeholder="Rechercher" value="${esc(filter.q)}" data-q aria-label="Rechercher"></div>
      <select class="input" data-f="scope" aria-label="Type">
        <option value="all" ${filter.scope === 'all' ? 'selected' : ''}>Toutes</option>
        <option value="collective" ${filter.scope === 'collective' ? 'selected' : ''}>Collectives</option>
        <option value="personal" ${filter.scope === 'personal' ? 'selected' : ''}>Personnelles</option>
      </select>
      <label class="toggle"><input type="checkbox" data-mine ${filter.mine ? 'checked' : ''}><span class="tg"></span>Me concernant</label>
    </div>
    <div class="chips scroll-x">
      <button class="chip-btn ${filter.cat === 'all' ? 'on' : ''}" data-cat="all">Toutes</button>
      ${cats.map((c) => `<button class="chip-btn ${filter.cat === c.id ? 'on' : ''}" data-cat="${c.id}">${esc(c.label)}</button>`).join('')}
      <button class="chip-btn ${filter.cat === 'remboursement' ? 'on' : ''}" data-cat="remboursement">Remboursements</button>
    </div>
    <div class="scroll">${list.length ? [...groups.entries()].map(([day, rows]) => `
      <div class="day-group"><span class="day-label">${formatDateFR(day, { weekday: 'short', day: 'numeric', month: 'long' })}</span>
      <ul class="list">${rows.map((e) => {
    const c = categoryById(e.category);
    const share = myShare(e);
    return `<li class="list-row clickable" data-open="${e.id}" tabindex="0">
          <span class="cat-ic" style="--c:${c.color}">${icon(c.icon)}</span>
          <div class="grow"><b>${esc(e.title)}</b><span class="muted small">${e.is_transfer ? `${esc(memberName(e.payer_id))} → ${esc(memberName(e.shares[0].member_id))}` : `Payé par ${esc(memberName(e.payer_id))} · ${e.scope === 'personal' ? 'perso' : `${e.shares.length} pers.`}`}</span></div>
          <div class="r"><b class="amount">${fmt(e.amount_cents)}</b>${!e.is_transfer && share ? `<div class="muted small">ma part ${fmt(share)}</div>` : ''}</div>
        </li>`;
  }).join('')}</ul></div>`).join('') : empty('receipt', state.expenses.length ? 'Aucune dépense pour ce filtre.' : 'Aucune dépense pour l\'instant.')}</div>
  </section>` : ''}

  ${tab === 'bal' ? `
  <section class="card fill">
    <header class="card-head"><h3>Soldes</h3><span class="muted small">payé moins dû, dépenses collectives · total payé ${fmt(sum(x.balances.map((b) => b.paid)))}</span></header>
    <div class="scroll"><ul class="balances">${[...x.balances].sort((a, b) => b.net - a.net).map((b) => `
      <li>${avatar(b.member)}<span class="bal-name">${esc(b.member.display_name)}</span>
        <span class="bal-track"><span class="bal-bar ${b.net >= 0 ? 'pos' : 'neg'}" style="width:${(Math.abs(b.net) / maxAbs) * 50}%"></span></span>
        <b class="${b.net > 0 ? 'text-ok' : b.net < 0 ? 'text-bad' : 'muted'}">${fmt(b.net, { sign: true })}</b></li>`).join('')}
    </ul></div>
  </section>` : ''}

  ${tab === 'settle' ? `
  <section class="card fill">
    <header class="card-head"><h3>Remboursements suggérés ${tip('Le nombre de virements est réduit au minimum possible.')}</h3><span class="chip">${transfers.length} virement${transfers.length > 1 ? 's' : ''}</span></header>
    <div class="scroll">${transfers.length ? `<ul class="list">${transfers.map((t, i) => `
      <li class="list-row transfer">
        ${avatar(memberById(t.from))}<div class="grow transfer-names"><b>${esc(memberName(t.from))}</b>${icon('arrow-right', 'xs')}<b>${esc(memberName(t.to))}</b></div>
        <b class="amount">${fmt(t.cents)}</b>
        <button class="btn btn-sm" data-settle="${i}" data-write>Remboursé</button>
      </li>`).join('')}</ul>` : empty('check-circle-2', 'Tout le monde est à l\'équilibre.')}</div>
  </section>` : ''}`;

  function mount(el) {
    el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { prefs.set('tab:exp', b.dataset.tab); emit(); }));
    el.querySelector('[data-add]').addEventListener('click', () => expenseModal(null));
    el.querySelector('[data-csv]').addEventListener('click', () => {
      download(`fafe-trip-depenses-${new Date().toISOString().slice(0, 10)}.csv`, expensesCSV(state.expenses, state.members, cats), 'text/csv;charset=utf-8');
    });
    const setFilter = (patch) => { prefs.set('exp:filter', { ...filter, ...patch }); emit(); };
    el.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => setFilter({ cat: b.dataset.cat })));
    const sel = el.querySelector('[data-f=scope]');
    if (sel) sel.addEventListener('change', () => setFilter({ scope: sel.value }));
    const mine = el.querySelector('[data-mine]');
    if (mine) mine.addEventListener('change', () => setFilter({ mine: mine.checked }));
    const q = el.querySelector('[data-q]');
    if (q) {
      let tm;
      q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { prefs.set('exp:filter', { ...filter, q: q.value }); }, 150); });
      q.addEventListener('change', () => setFilter({ q: q.value }));
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { q.blur(); setFilter({ q: q.value }); } });
    }
    el.querySelectorAll('[data-open]').forEach((row) => {
      const open = () => expenseModal(state.expenses.find((e) => e.id === row.dataset.open));
      row.addEventListener('click', open);
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
    el.querySelectorAll('[data-settle]').forEach((b) => b.addEventListener('click', async () => {
      const t = transfers[Number(b.dataset.settle)];
      if (await confirmDialog({ title: 'Enregistrer le remboursement ?', text: `${memberName(t.from)} a remboursé ${fmt(t.cents)} à ${memberName(t.to)}.`, confirmLabel: 'Enregistrer' })) {
        await strikeRow(b.closest('.list-row'));
        run(() => recordSettlement(t.from, t.to, t.cents), 'Remboursement enregistré');
      }
    }));
  }
  return { html, mount };
}

function expenseModal(exp) {
  const m = me();
  const isEdit = !!exp;
  const editable = !isEdit || canEditExpense(exp);
  const cats = state.defaults.expenseCategories;
  const e = exp || { title: '', amount_cents: null, spent_on: new Date().toISOString().slice(0, 10), payer_id: m.id, category: 'courses', scope: 'collective', split_mode: 'equal', shares: state.members.map((x) => ({ member_id: x.id, cents: 0 })), description: '' };
  const shareOf = new Map((e.shares || []).map((s) => [s.member_id, s.cents]));
  const dis = editable ? '' : 'disabled';

  if (isEdit && exp.is_transfer) {
    openModal({
      title: 'Remboursement',
      body: `<p><b>${esc(memberName(exp.payer_id))}</b> → <b>${esc(memberName(exp.shares[0].member_id))}</b> : ${fmt(exp.amount_cents)}</p>
        <p class="muted small">${formatDateFR(exp.spent_on)}</p>
        <div class="modal-actions">${editable ? `<button class="btn btn-ghost text-bad" data-del>Annuler ce remboursement</button>` : ''}<span class="grow"></span><button class="btn" data-close>Fermer</button></div>`,
      onMount(el, close) {
        const del = el.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => {
          if (await confirmDialog({ title: 'Annuler ce remboursement ?', text: 'Les soldes seront recalculés.', confirmLabel: 'Supprimer', danger: true })) {
            if (await run(() => deleteExpense(exp.id), 'Supprimé')) close();
          }
        });
      },
    });
    return;
  }

  openModal({
    title: isEdit ? (editable ? 'Modifier la dépense' : 'Détail de la dépense') : 'Nouvelle dépense',
    wide: true,
    body: `<form class="form" data-f>
      <div class="grid-2 tight">
        <label class="field"><span>Nom</span><input class="input" name="title" required maxlength="80" value="${esc(e.title)}" placeholder="Courses Pingo Doce" ${dis}></label>
        <label class="field"><span>Montant</span><div class="input-money"><input class="input" name="amount" inputmode="decimal" required value="${centsToInput(e.amount_cents)}" placeholder="0" ${dis}><span>€</span></div></label>
      </div>
      <div class="field"><span>Catégorie</span>
        <div class="cat-grid">${cats.map((c) => `<label class="cat-opt ${e.category === c.id ? 'on' : ''}" style="--c:${c.color}"><input type="radio" name="category" value="${c.id}" ${e.category === c.id ? 'checked' : ''} ${dis}>${icon(c.icon)}<span>${esc(c.label)}</span></label>`).join('')}</div>
      </div>
      <div class="grid-3 tight">
        <label class="field"><span>Date</span><input class="input" type="date" name="spent_on" value="${esc(e.spent_on)}" ${dis}></label>
        <label class="field"><span>Payé par</span><select class="input" name="payer_id" ${dis}>${state.members.map((x) => `<option value="${x.id}" ${x.id === e.payer_id ? 'selected' : ''}>${esc(x.display_name)}</option>`).join('')}</select></label>
        <div class="field"><span>Type</span>${segmented('scope', [{ value: 'collective', label: 'Collective', icon: 'users' }, { value: 'personal', label: 'Perso', icon: 'user' }], e.scope)}</div>
      </div>
      <div data-split-zone>
        <div class="split-head">
          ${segmented('split_mode', [{ value: 'equal', label: 'Équitable', icon: 'equal' }, { value: 'custom', label: 'Montants', icon: 'pencil' }], e.split_mode)}
          <div class="row gap-s"><button type="button" class="btn btn-sm btn-ghost" data-all ${dis}>Tous</button><button type="button" class="btn btn-sm btn-ghost" data-none ${dis}>Aucun</button></div>
        </div>
        <ul class="split-list">${state.members.map((x) => `
          <li data-mid="${x.id}">
            <label class="check"><input type="checkbox" name="p" value="${x.id}" ${shareOf.has(x.id) ? 'checked' : ''} ${dis}><span class="box">${icon('check')}</span></label>
            ${avatar(x)}<span class="grow">${esc(x.display_name)}</span>
            <span class="share-eq muted"></span>
            <div class="input-money xs share-custom"><input class="input" inputmode="decimal" data-custom="${x.id}" value="${e.split_mode === 'custom' && shareOf.has(x.id) ? centsToInput(shareOf.get(x.id)) : ''}" placeholder="0" ${dis}><span>€</span></div>
          </li>`).join('')}
        </ul>
        <div class="split-sum" data-sum></div>
      </div>
      <label class="field"><span>Description</span><input class="input" name="description" maxlength="280" value="${esc(e.description || '')}" placeholder="Facultatif" ${dis}></label>
      <div class="modal-actions">
        ${isEdit && editable ? `<button type="button" class="btn btn-ghost text-bad" data-del>Supprimer</button>` : ''}
        ${isEdit && !editable ? `<span class="muted small">${icon('lock')} Modifiable par son auteur (${esc(memberName(exp.created_by))}) ou un admin.</span>` : ''}
        <span class="grow"></span>
        <button type="button" class="btn btn-ghost" data-close>${editable ? 'Annuler' : 'Fermer'}</button>
        ${editable ? `<button class="btn btn-primary">${isEdit ? 'Enregistrer' : 'Ajouter'}</button>` : ''}
      </div>
    </form>`,
    onMount(el, close) {
      const form = el.querySelector('[data-f]');
      bindSeg(form);
      form.addEventListener('change', (ev) => {
        if (ev.target.name === 'category') form.querySelectorAll('.cat-opt').forEach((o) => o.classList.toggle('on', o.querySelector('input').checked));
      });
      const zone = form.querySelector('[data-split-zone]');
      const sumBox = form.querySelector('[data-sum]');
      const payerSel = form.querySelector('[name=payer_id]');

      const update = () => {
        const v = formValues(form);
        const amount = toCents(v.amount) || 0;
        const personal = v.scope === 'personal';
        zone.hidden = personal;
        if (personal && editable && !isEdit) payerSel.value = m.id;
        payerSel.disabled = !editable || personal;
        const custom = v.split_mode === 'custom';
        zone.classList.toggle('mode-custom', custom);
        const checked = [...form.querySelectorAll('[name=p]:checked')].map((c) => c.value);
        const parts = splitEqual(amount, checked.length);
        form.querySelectorAll('.split-list li').forEach((li) => {
          const idx = checked.indexOf(li.dataset.mid);
          li.classList.toggle('on', idx >= 0);
          li.querySelector('.share-eq').textContent = idx >= 0 && amount ? fmt(parts[idx]) : '';
        });
        if (custom) {
          const total = sum([...form.querySelectorAll('[data-custom]')].map((i) => toCents(i.value) || 0));
          const diff = amount - total;
          sumBox.innerHTML = diff === 0 ? `<span class="text-ok">${icon('check')} Réparti : ${fmt(total)}</span>` : `<span class="text-warn">${diff > 0 ? `Reste à répartir : ${fmt(diff)}` : `Dépassement : ${fmt(-diff)}`}</span>`;
        } else {
          sumBox.innerHTML = checked.length ? `<span class="muted">${checked.length} pers. × ${fmt(parts[0] || 0)}</span>` : '<span class="text-warn">Choisissez des participants</span>';
        }
        window.lucide && window.lucide.createIcons({ root: sumBox });
      };
      form.addEventListener('input', update);
      form.addEventListener('change', update);
      form.querySelector('[data-all]').addEventListener('click', () => { form.querySelectorAll('[name=p]').forEach((c) => { c.checked = true; }); update(); });
      form.querySelector('[data-none]').addEventListener('click', () => { form.querySelectorAll('[name=p]').forEach((c) => { c.checked = false; }); update(); });
      form.querySelectorAll('[data-custom]').forEach((inp) => inp.addEventListener('input', () => {
        const cb = form.querySelector(`[name=p][value="${inp.dataset.custom}"]`);
        cb.checked = (toCents(inp.value) || 0) > 0;
      }));
      update();

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const v = formValues(form);
        const amount = toCents(v.amount);
        const personal = v.scope === 'personal';
        const payer = personal ? (isEdit ? exp.payer_id : m.id) : payerSel.value;
        const ok = await run(async () => {
          if (!(amount > 0)) throw new Error('Montant invalide');
          let built;
          if (personal) built = { shares: [{ member_id: payer, cents: amount }] };
          else if (v.split_mode === 'custom') {
            const custom = {};
            form.querySelectorAll('[data-custom]').forEach((i) => { const c = toCents(i.value); if (c) custom[i.dataset.custom] = c; });
            built = buildShares(amount, 'custom', null, custom);
          } else built = buildShares(amount, 'equal', [...form.querySelectorAll('[name=p]:checked')].map((c) => c.value));
          if (built.error) throw new Error(built.error);
          await saveExpense({
            id: isEdit ? exp.id : undefined, title: v.title, amount_cents: amount, spent_on: v.spent_on, payer_id: payer,
            category: v.category, description: v.description, scope: v.scope, split_mode: personal ? 'equal' : v.split_mode, shares: built.shares,
          });
        }, isEdit ? 'Dépense modifiée' : 'Dépense ajoutée');
        if (ok) close();
      });
      const del = form.querySelector('[data-del]');
      if (del) del.addEventListener('click', async () => {
        if (await confirmDialog({ title: 'Supprimer la dépense ?', text: `« ${exp.title} » (${fmt(exp.amount_cents)}) — les soldes seront recalculés.`, confirmLabel: 'Supprimer', danger: true })) {
          if (await run(() => deleteExpense(exp.id), 'Dépense supprimée')) close();
        }
      });
    },
  });
}
