// Checklists interactives synchronisées (communes ou personnelles).
import { state, me, prefs, emit, addItem, updateItem, deleteItem, toggleCheck, resetList, isChecked, canDeleteItem, memberName, memberById } from '../store.js';
import { esc, icon, avatar, openModal, run, confirmDialog, empty, formValues } from '../ui.js';
import { fmtPct } from '../money.js';

function listProgress(listId) {
  const items = state.checklist_items.filter((i) => i.list_id === listId);
  const done = items.filter((i) => isChecked(i)).length;
  return { total: items.length, done, ratio: items.length ? done / items.length : 0 };
}

export function render() {
  const lists = state.defaults.checklists;
  let current = prefs.get('cl:list', lists[0].id);
  if (!lists.some((l) => l.id === current)) current = lists[0].id;
  const filter = prefs.get('cl:filter', 'all');
  const m = me();
  const items = state.checklist_items.filter((i) => i.list_id === current).sort((a, b) => a.position - b.position);
  const visible = items.filter((i) => {
    if (filter === 'todo') return !isChecked(i);
    if (filter === 'done') return isChecked(i);
    if (filter === 'mine') return m && i.assignee_id === m.id;
    return true;
  });
  const sections = [...new Set(items.map((i) => i.section))];
  const n = state.members.length;
  const p = listProgress(current);

  const html = `
  <div class="panes panes-side">
  <div class="cl-cards">${lists.map((l) => {
    const lp = listProgress(l.id);
    return `<button class="cl-card ${l.id === current ? 'on' : ''}" data-list="${l.id}">
      <span class="grow"><b>${esc(l.label)}</b><span class="muted small">${lp.done}/${lp.total}</span></span>
      <span class="ring" style="--p:${lp.ratio * 100}"><span>${Math.round(lp.ratio * 100)}</span></span></button>`;
  }).join('')}</div>

  <section class="card fill">
    <header class="card-head">
      <h3>${esc(lists.find((l) => l.id === current).label)} <span class="muted">${fmtPct(p.ratio)}</span></h3>
      <div class="row gap-s">
        <button class="btn btn-sm btn-ghost" data-reset data-write>Réinitialiser</button>
        <button class="btn btn-sm btn-primary" data-add data-write>Ajouter</button>
      </div>
    </header>
    <div class="pbar slim"><span class="pbar-c" style="width:${p.ratio * 100}%"></span></div>
    <div class="chips">
      ${[['all', 'Tout'], ['todo', 'À faire'], ['done', 'Fait'], ['mine', 'Mes tâches']].map(([v, l]) => `<button class="chip-btn ${filter === v ? 'on' : ''}" data-filter="${v}">${l}</button>`).join('')}
    </div>
    <div class="scroll">${visible.length ? sections.map((sec) => {
    const rows = visible.filter((i) => i.section === sec);
    if (!rows.length) return '';
    return `<div class="cl-section"><span class="day-label">${esc(sec)}</span><ul class="cl-list">${rows.map((i) => {
      const on = isChecked(i);
      const count = i.personal ? new Set(state.checklist_checks.filter((c) => c.item_id === i.id).map((c) => c.member_id)).size : 0;
      const by = !i.personal && on ? state.checklist_checks.find((c) => c.item_id === i.id) : null;
      return `<li class="${on ? 'done' : ''}">
          <label class="check"><input type="checkbox" data-check="${i.id}" ${on ? 'checked' : ''} data-write><span class="box">${icon('check')}</span></label>
          <span class="grow cl-label">${esc(i.label)}
            ${i.personal ? `<span class="tag" title="Chacun coche pour soi">perso · ${count}/${n}</span>` : by ? `<span class="muted small">par ${esc(memberName(by.member_id))}</span>` : ''}
          </span>
          ${i.assignee_id ? `<span class="assignee" title="Responsable">${avatar(memberById(i.assignee_id), 'sm')}</span>` : ''}
          <button class="icon-btn sm" data-edit="${i.id}" aria-label="Modifier" data-write>${icon('more-horizontal')}</button>
        </li>`;
    }).join('')}</ul></div>`;
  }).join('') : empty('list-checks', filter === 'all' ? 'Liste vide.' : 'Rien ici.')}</div>
  </section>
  </div>`;

  function mount(el) {
    el.querySelectorAll('[data-list]').forEach((b) => b.addEventListener('click', () => { prefs.set('cl:list', b.dataset.list); emit(); }));
    el.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { prefs.set('cl:filter', b.dataset.filter); emit(); }));
    el.querySelectorAll('[data-check]').forEach((cb) => cb.addEventListener('change', () => {
      const item = state.checklist_items.find((i) => i.id === cb.dataset.check);
      run(() => toggleCheck(item));
    }));
    el.querySelector('[data-add]').addEventListener('click', () => itemModal({ list_id: current, section: sections[0] || 'Divers', personal: false }, sections));
    el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => itemModal(state.checklist_items.find((i) => i.id === b.dataset.edit), sections)));
    el.querySelector('[data-reset]').addEventListener('click', async () => {
      const label = lists.find((l) => l.id === current).label;
      if (await confirmDialog({ title: `Réinitialiser « ${label} » ?`, text: 'Toutes les cases communes seront décochées pour tout le monde, et vos cases personnelles pour vous.', confirmLabel: 'Réinitialiser', danger: true })) {
        run(() => resetList(current), 'Liste réinitialisée');
      }
    });
  }
  return { html, mount };
}

function itemModal(item, sections) {
  const isEdit = !!item.id;
  openModal({
    title: isEdit ? 'Modifier l\'élément' : 'Ajouter un élément',
    body: `<form class="form" data-f>
      <label class="field"><span>Libellé</span><input class="input" name="label" required maxlength="80" value="${esc(item.label || '')}"></label>
      <div class="grid-2 tight">
        <label class="field"><span>Section</span><input class="input" name="section" list="sections-dl" maxlength="40" value="${esc(item.section || '')}">
          <datalist id="sections-dl">${sections.map((s) => `<option value="${esc(s)}">`).join('')}</datalist></label>
        <label class="field"><span>Responsable</span><select class="input" name="assignee_id"><option value="">—</option>${state.members.map((m) => `<option value="${m.id}" ${item.assignee_id === m.id ? 'selected' : ''}>${esc(m.display_name)}</option>`).join('')}</select></label>
      </div>
      <label class="toggle"><input type="checkbox" name="personal" ${item.personal ? 'checked' : ''}><span class="tg"></span>Personnel (chacun coche pour soi)</label>
      <div class="modal-actions">
        ${isEdit && canDeleteItem(item) ? `<button type="button" class="btn btn-ghost text-bad" data-del>Supprimer</button>` : ''}
        <span class="grow"></span>
        <button type="button" class="btn btn-ghost" data-close>Annuler</button>
        <button class="btn btn-primary">${isEdit ? 'Enregistrer' : 'Ajouter'}</button>
      </div></form>`,
    onMount(el, close) {
      const form = el.querySelector('[data-f]');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const v = formValues(form);
        const row = { label: (v.label || '').trim(), section: (v.section || 'Divers').trim() || 'Divers', assignee_id: v.assignee_id || null, personal: !!v.personal };
        const ok = await run(async () => {
          if (!row.label) throw new Error('Libellé requis');
          if (isEdit) await updateItem(item.id, row);
          else await addItem({ ...row, list_id: item.list_id });
        }, isEdit ? 'Enregistré' : 'Ajouté');
        if (ok) close();
      });
      const del = form.querySelector('[data-del]');
      if (del) del.addEventListener('click', async () => {
        if (await confirmDialog({ title: 'Supprimer cet élément ?', text: `« ${item.label} » sera retiré pour tout le groupe.`, confirmLabel: 'Supprimer', danger: true })) {
          if (await run(() => deleteItem(item.id), 'Supprimé')) close();
        }
      });
    },
  });
}
