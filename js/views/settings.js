// Paramètres : voyage, participants & accès, sauvegarde, apparence, compte.
import {
  state, me, isAdmin, isOwner, settings, dates, editDoc, canEditMember, updateMember, renameGroup, regenerateCode,
  setRole, releaseMember, addSlot, removeSlot, setActingMember, exportSnapshot, importSnapshot, deleteGroup, prefs,
} from '../store.js';
import { validateSnapshot, expensesCSV } from '../snapshot.js';
import { fmt } from '../money.js';
import { formatDateFR } from '../finance.js';
import { esc, icon, avatar, run, confirmDialog, openModal, download, toast, segmented, bindSeg, tip } from '../ui.js';
import { docField, bindDocFields } from './common.js';

export const meta = { id: 'parametres', title: 'Paramètres', question: 'Voyage, participants et sauvegardes', icon: 'settings' };

const ROLE = { owner: 'Propriétaire', admin: 'Admin', member: 'Membre' };

export function render(ctx) {
  const s = settings();
  const d = dates();
  const admin = isAdmin();
  const owner = isOwner();
  const m = me();
  const local = state.mode === 'local';
  const code = state.group.join_code || '';
  const prettyCode = code.replace(/(.{5})(?=.)/g, '$1-');
  const inviteUrl = `${location.origin}${location.pathname}#join=${code}`;
  const theme = prefs.get('theme', 'auto');

  const html = `
  <div class="panes panes-3">
  <div class="col scroll">
  <section class="card">
    <header class="card-head"><h3>Voyage</h3>${admin ? '' : '<span class="chip">Modifiable par un admin</span>'}</header>
    <fieldset ${admin ? '' : 'disabled'} class="plain">
      <div class="grid-2 tight">
        <label class="field"><span>Nom du groupe</span><input class="input" data-group-name maxlength="80" value="${esc(state.group.name)}"></label>
        <label class="field"><span>Destination</span><input class="input" data-path="destination" data-type="text" maxlength="40" value="${esc(s.destination)}"></label>
      </div>
      <div class="grid-3 tight">
        <label class="field"><span>Départ</span><input class="input" type="date" data-date="start" value="${d.start}"></label>
        <label class="field"><span>Retour</span><input class="input" type="date" data-date="end" value="${d.end}"></label>
        <div class="field"><span>Durée</span><div class="static">${d.nights} nuits · année ${d.year}</div></div>
      </div>
      <div class="grid-2 tight">
        ${docField({ path: 'budgetPerPersonCents', type: 'cents', value: s.budgetPerPersonCents, label: 'Budget maximal par personne', unit: '€', step: 10 })}
        ${docField({ path: 'potTargetPerPersonCents', type: 'cents', value: s.potTargetPerPersonCents, label: 'Objectif cagnotte par personne', unit: '€', step: 5 })}
      </div>
      <p class="muted small">Budget collectif : ${fmt(s.budgetPerPersonCents * state.members.length)} pour ${state.members.length} participants. Hébergement déjà payé, hors budget.</p>
    </fieldset>
  </section>
  </div>

  <section class="card fill">
    <header class="card-head"><h3>Participants</h3>${admin ? `<button class="btn btn-sm" data-add-slot data-write>Ajouter une place</button>` : ''}</header>
    ${local ? `<div class="banner info"><span>Mode local : choisissez qui utilise l'appareil.</span>
      <select class="input" data-acting aria-label="Agir en tant que">${state.members.map((x) => `<option value="${x.id}" ${x.id === state.meId ? 'selected' : ''}>${esc(x.display_name)}</option>`).join('')}</select></div>` : `
    <div class="invite">
      <div><span class="eyebrow">Code du groupe</span><div class="code">${esc(prettyCode)}</div></div>
      <div class="row gap-s wrap">
        <button class="btn btn-sm" data-copy-link>Copier le lien d'invitation</button>
        ${admin ? `<button class="btn btn-sm btn-ghost" data-regen data-write>Nouveau code</button>` : ''}
      </div>
    </div>`}
    <div class="scroll"><ul class="list members">${state.members.map((x) => {
    const editable = canEditMember(x);
    const status = local ? '' : x.user_id ? (x.id === state.meId ? 'Vous' : 'Connecté') : 'Place libre';
    return `<li class="list-row">
        <span class="slot">${x.slot}</span>${avatar(x)}
        <div class="grow">${editable ? `<input class="input inline-input" data-name="${x.id}" value="${esc(x.display_name)}" maxlength="40" aria-label="Prénom" data-write>` : `<b>${esc(x.display_name)}</b>`}
          <span class="muted small">${status ? `${status} · ` : ''}${ROLE[x.role]}</span></div>
        ${owner && !local && x.role !== 'owner' && x.user_id ? `<select class="input xs" data-role="${x.id}" aria-label="Rôle" data-write><option value="member" ${x.role === 'member' ? 'selected' : ''}>Membre</option><option value="admin" ${x.role === 'admin' ? 'selected' : ''}>Admin</option></select>` : ''}
        ${admin && !local && x.user_id && x.role !== 'owner' && x.id !== state.meId ? `<button class="icon-btn sm" data-release="${x.id}" title="Libérer la place" data-write>${icon('user-minus')}</button>` : ''}
        ${admin && !x.user_id && x.role !== 'owner' ? `<button class="icon-btn sm" data-remove="${x.id}" title="Supprimer la place" data-write>${icon('trash-2')}</button>` : ''}
      </li>`;
  }).join('')}</ul></div>
  </section>

  <div class="col scroll">
    <section class="card">
      <header class="card-head"><h3>Sauvegarde ${tip('L\'import vérifie le fichier et demande confirmation avant de remplacer les données.')}</h3></header>
      <div class="stack">
        <button class="btn" data-export>Exporter tout (JSON)</button>
        <label class="btn ${owner ? '' : 'disabled'}" ${owner ? '' : 'title="Réservé au propriétaire"'}>Importer / restaurer<input type="file" accept="application/json,.json" data-import hidden ${owner ? '' : 'disabled'}></label>
        <button class="btn btn-ghost" data-csv>Exporter les dépenses (CSV)</button>
      </div>
    </section>

    <section class="card">
      <header class="card-head"><h3>Apparence</h3></header>
      <div data-theme-seg>${segmented('theme', [{ value: 'auto', label: 'Auto' }, { value: 'light', label: 'Clair' }, { value: 'dark', label: 'Sombre' }], theme)}</div>
      <header class="card-head mt"><h3>Compte</h3></header>
      <p class="muted small">${local ? 'Mode local : données sur cet appareil uniquement.' : esc(state.user ? state.user.email : '')}</p>
      <div class="stack">
        <button class="btn btn-ghost" data-switch>Changer de groupe</button>
        ${local ? `<button class="btn btn-ghost" data-exit-local>Quitter le mode local</button>` : `<button class="btn btn-ghost" data-signout>Se déconnecter</button>`}
        ${!local && m && m.role !== 'owner' ? `<button class="btn btn-ghost text-bad" data-leave>Quitter le groupe</button>` : ''}
        ${owner ? `<button class="btn btn-ghost text-bad" data-delete-group>Supprimer le groupe</button>` : ''}
      </div>
    </section>
    <p class="muted small center">Fafe Trip · ${local ? 'mode local' : 'synchronisé via Supabase'} · départ le ${formatDateFR(d.start)}</p>
  </div>
  </div>`;

  function mount(el) {
    bindDocFields(el, 'settings');
    bindSeg(el);
    const gname = el.querySelector('[data-group-name]');
    gname.addEventListener('change', () => run(() => renameGroup(gname.value), 'Nom du groupe mis à jour'));
    el.querySelectorAll('[data-date]').forEach((inp) => inp.addEventListener('change', () => {
      const start = el.querySelector('[data-date=start]').value;
      const end = el.querySelector('[data-date=end]').value;
      if (!start || !end || end <= start) { toast('Dates invalides : le retour doit suivre le départ', 'error'); return; }
      editDoc('settings', (docu) => {
        docu.year = Number(start.slice(0, 4));
        docu.startMonthDay = start.slice(5);
        docu.endMonthDay = end.slice(5);
      });
    }));
    el.querySelectorAll('[data-name]').forEach((inp) => inp.addEventListener('change', () => run(() => updateMember(inp.dataset.name, { display_name: inp.value }), 'Prénom enregistré')));
    el.querySelectorAll('[data-role]').forEach((sel) => sel.addEventListener('change', () => run(() => setRole(sel.dataset.role, sel.value), 'Rôle mis à jour')));
    el.querySelectorAll('[data-release]').forEach((b) => b.addEventListener('click', async () => {
      const x = state.members.find((z) => z.id === b.dataset.release);
      if (await confirmDialog({ title: `Libérer la place de ${x.display_name} ?`, text: 'Le compte perd l\'accès ; ses données restent et la place pourra être réclamée.', confirmLabel: 'Libérer', danger: true })) run(() => releaseMember(x.id), 'Place libérée');
    }));
    el.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', async () => {
      const x = state.members.find((z) => z.id === b.dataset.remove);
      if (await confirmDialog({ title: `Supprimer la place « ${x.display_name} » ?`, text: 'Possible uniquement si elle ne contient aucune donnée.', confirmLabel: 'Supprimer', danger: true })) run(() => removeSlot(x.id), 'Place supprimée');
    }));
    const addB = el.querySelector('[data-add-slot]');
    if (addB) addB.addEventListener('click', () => run(() => addSlot(''), 'Place ajoutée'));
    const acting = el.querySelector('[data-acting]');
    if (acting) acting.addEventListener('change', () => setActingMember(acting.value));
    const copy = el.querySelector('[data-copy-link]');
    if (copy) copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(`Rejoins « ${state.group.name} » sur Fafe Trip : ${inviteUrl} (code ${prettyCode})`); toast('Lien copié', 'success'); } catch { toast(inviteUrl, 'info'); }
    });
    const regen = el.querySelector('[data-regen]');
    if (regen) regen.addEventListener('click', async () => {
      if (await confirmDialog({ title: 'Générer un nouveau code ?', text: 'L\'ancien code et les anciens liens ne fonctionneront plus.', confirmLabel: 'Générer' })) run(() => regenerateCode(), 'Nouveau code généré');
    });

    el.querySelector('[data-export]').addEventListener('click', () => {
      const snap = exportSnapshot();
      download(`fafe-trip-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(snap, null, 2), 'application/json');
      toast('Sauvegarde téléchargée', 'success');
    });
    el.querySelector('[data-csv]').addEventListener('click', () => download(`fafe-trip-depenses-${new Date().toISOString().slice(0, 10)}.csv`, expensesCSV(state.expenses, state.members, state.defaults.expenseCategories), 'text/csv;charset=utf-8'));
    const imp = el.querySelector('[data-import]');
    imp.addEventListener('change', async () => {
      const file = imp.files[0];
      imp.value = '';
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) { toast('Fichier trop volumineux (5 Mo max)', 'error'); return; }
      let obj = null;
      try { obj = JSON.parse(await file.text()); } catch { toast('Fichier JSON illisible', 'error'); return; }
      importModal(obj, file.name);
    });

    el.querySelector('[data-theme-seg]').addEventListener('change', (e) => { if (e.target.name === 'theme') ctx.setTheme(e.target.value); });
    el.querySelector('[data-switch]').addEventListener('click', () => ctx.switchGroup());
    const so = el.querySelector('[data-signout]');
    if (so) so.addEventListener('click', () => ctx.signOut());
    const exitLocal = el.querySelector('[data-exit-local]');
    if (exitLocal) exitLocal.addEventListener('click', () => ctx.exitLocal());
    const leave = el.querySelector('[data-leave]');
    if (leave) leave.addEventListener('click', async () => {
      if (await confirmDialog({ title: 'Quitter le groupe ?', text: 'Votre place sera libérée (vos données restent dans le groupe).', confirmLabel: 'Quitter', danger: true })) {
        if (await run(() => releaseMember(state.meId))) ctx.switchGroup();
      }
    });
    const delG = el.querySelector('[data-delete-group]');
    if (delG) delG.addEventListener('click', async () => {
      if (await confirmDialog({ title: 'Supprimer définitivement le groupe ?', text: 'Toutes les données (fonds, dépenses, checklists, planning…) seront effacées pour tous. Action irréversible : exportez une sauvegarde avant.', confirmLabel: 'Supprimer', danger: true, requireText: 'SUPPRIMER' })) {
        if (await run(() => deleteGroup(), 'Groupe supprimé')) ctx.switchGroup();
      }
    });
  }
  return { html, mount };
}

function importModal(obj, filename) {
  const v = validateSnapshot(obj);
  const labels = { members: 'Participants', funds: 'Sommes', contributions: 'Versements cagnotte', expenses: 'Dépenses', checklist_items: 'Éléments de checklist', checklist_checks: 'Cases cochées', plan_items: 'Activités', docs: 'Documents (paramètres, transport…)' };
  const current = { members: state.members.length, funds: state.funds.length, contributions: state.contributions.length, expenses: state.expenses.length, checklist_items: state.checklist_items.length, checklist_checks: state.checklist_checks.length, plan_items: state.plan_items.length, docs: Object.keys(state.docs).length };
  const slotsMissing = v.ok ? (obj.members || []).filter((m) => !state.members.some((x) => x.slot === m.slot)).length : 0;
  openModal({
    title: 'Restaurer une sauvegarde',
    wide: true,
    body: `
      <p class="muted small">${icon('file-json')} ${esc(filename)}${obj && obj.exportedAt ? ` · exportée le ${new Date(obj.exportedAt).toLocaleString('fr-FR')}` : ''}</p>
      ${v.errors.length ? `<ul class="alerts">${v.errors.map((e) => `<li class="alert bad">${icon('x-circle')}<span>${esc(e)}</span></li>`).join('')}</ul>` : ''}
      ${v.warnings.length ? `<ul class="alerts">${v.warnings.map((e) => `<li class="alert warn">${icon('alert-triangle')}<span>${esc(e)}</span></li>`).join('')}</ul>` : ''}
      ${v.ok ? `
        <table class="tbl compact"><thead><tr><th></th><th class="r">Actuel</th><th class="r">Fichier</th></tr></thead>
          <tbody>${Object.keys(labels).map((k) => `<tr><td>${labels[k]}</td><td class="r">${current[k]}</td><td class="r"><b>${v.counts[k] ?? 0}</b></td></tr>`).join('')}</tbody></table>
        ${slotsMissing ? `<div class="banner warn">${icon('alert-triangle')}<span>${slotsMissing} participant(s) du fichier n'ont pas de place correspondante : leurs données seront ignorées. Ajoutez des places avant d'importer si besoin.</span></div>` : ''}
        <div class="banner warn">${icon('alert-triangle')}<span>Les données actuelles du groupe seront <b>remplacées</b> (les comptes connectés sont conservés, appariés par numéro de place).</span></div>
        <label class="toggle"><input type="checkbox" data-backup checked><span class="tg"></span>Télécharger d'abord une sauvegarde de l'état actuel</label>
        <label class="field"><span>Tapez <b>RESTAURER</b> pour confirmer</span><input class="input" data-req autocomplete="off"></label>` : ''}
      <div class="modal-actions"><span class="grow"></span><button class="btn btn-ghost" data-close>Annuler</button>
        ${v.ok ? '<button class="btn btn-danger" data-go disabled>Restaurer</button>' : ''}</div>`,
    onMount(el, close) {
      const go = el.querySelector('[data-go]');
      if (!go) return;
      const req = el.querySelector('[data-req]');
      req.addEventListener('input', () => { go.disabled = req.value.trim().toUpperCase() !== 'RESTAURER'; });
      go.addEventListener('click', async () => {
        if (el.querySelector('[data-backup]').checked) {
          download(`fafe-trip-avant-restauration-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`, JSON.stringify(exportSnapshot(), null, 2), 'application/json');
        }
        go.disabled = true;
        let res = null;
        const ok = await run(async () => { res = await importSnapshot(obj); });
        if (ok) {
          close();
          toast(`Sauvegarde restaurée${res.unmatched.length ? ` · ${res.unmatched.length} participant(s) ignoré(s)` : ''}${res.droppedExpenses ? ` · ${res.droppedExpenses} dépense(s) ignorée(s)` : ''}`, 'success');
        } else go.disabled = false;
      });
    },
  });
}
