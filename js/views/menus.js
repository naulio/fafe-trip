// Menus économiques et liste de courses calculée.
import { state, doc, editDoc } from '../store.js';
import { menuTotals, formatQty } from '../menus.js';
import { fmt, toCents } from '../money.js';
import { esc, icon, openModal, run, confirmDialog, centsToInput, toast, empty, tip } from '../ui.js';

export function render() {
  const menus = doc('menus');
  const t = menuTotals(menus);
  const types = new Map(menus.mealTypes.map((m) => [m.id, m.label]));

  const html = `
  <div class="panes panes-rows">
  <div class="kpis">
    <div class="kpi"><div class="kpi-label">Personnes</div>
      <div class="stepper inline"><button class="icon-btn sm" data-people="-1" aria-label="Moins" data-write>${icon('minus')}</button><b class="kpi-value">${menus.people}</b><button class="icon-btn sm" data-people="1" aria-label="Plus" data-write>${icon('plus')}</button></div></div>
    <div class="kpi"><div class="kpi-label">Total courses</div><div class="kpi-value">${fmt(t.total)}</div><div class="kpi-sub">${t.meals} repas · ${fmt(t.perPersonCents)} par personne</div></div>
    <div class="kpi"><div class="kpi-label">Par repas</div><div class="kpi-value">${fmt(t.perPersonPerMealCents)}</div><div class="kpi-sub">par personne · ${fmt(t.perMealCents)} le repas</div></div>
    <div class="kpi"><div class="kpi-label">Budget courses</div>
      <div class="input-money inline"><input class="input num" inputmode="decimal" data-budget value="${centsToInput(menus.budgetCents)}" aria-label="Budget courses"><span>€</span></div>
      <div class="kpi-sub ${t.remaining < 0 ? 'text-bad' : 'text-ok'}">${t.remaining < 0 ? `Dépassé de ${fmt(-t.remaining)}` : `${fmt(t.remaining)} pour le reste (boissons, extras)`}</div></div>
  </div>

  <div class="panes panes-2 menus-panes">
    <section class="card fill">
      <header class="card-head"><h3>Menus</h3><button class="btn btn-sm btn-primary" data-add data-write>Ajouter une recette</button></header>
      <div class="scroll"><table class="tbl menu-tbl">
        <thead><tr><th>Recette</th><th class="c">Fois</th><th class="r">Repas</th><th class="r">Par pers.</th><th class="r">Total</th><th></th></tr></thead>
        <tbody>${t.rows.map((r, i) => `
          <tr class="${r.times ? '' : 'off'}">
            <td><b>${esc(r.recipe.name)}</b><span class="tag">${esc(types.get(r.recipe.type) || r.recipe.type)}</span></td>
            <td class="c"><div class="stepper inline"><button class="icon-btn xs" data-times="${i}:-1" aria-label="Moins" data-write>${icon('minus')}</button><span>${r.times}</span><button class="icon-btn xs" data-times="${i}:1" aria-label="Plus" data-write>${icon('plus')}</button></div></td>
            <td class="r">${fmt(r.perMealCents)}</td>
            <td class="r">${fmt(r.perPersonPerMealCents)}</td>
            <td class="r"><b>${fmt(r.totalCents)}</b></td>
            <td><button class="icon-btn sm" data-edit="${i}" aria-label="Modifier" data-write>${icon('pencil')}</button></td>
          </tr>`).join('')}</tbody>
      </table></div>
    </section>

    <section class="card fill">
      <header class="card-head"><h3>Liste de courses ${tip('Prix estimés (Pingo Doce, Continente, Lidl), modifiables dans chaque recette.')}</h3><button class="btn btn-sm btn-ghost" data-copy>Copier</button></header>
      ${t.list.length ? `<div class="scroll"><ul class="shop">${t.list.map((i) => `<li><span class="grow"><b>${esc(i.name)}</b><span class="muted small" title="${esc(i.recipes.join(', '))}">${esc(formatQty(i.qty, i.unit))}</span></span><b>${fmt(i.cents)}</b></li>`).join('')}</ul></div>
        <div class="total-line"><span>Total estimé</span><b>${fmt(t.total)}</b></div>` : empty('shopping-cart', 'Aucun repas planifié.')}
    </section>
  </div>
  </div>`;

  function mount(el) {
    el.querySelectorAll('[data-people]').forEach((b) => b.addEventListener('click', () => editDoc('menus', (d) => { d.people = Math.max(1, Math.min(60, (d.people || 0) + Number(b.dataset.people))); })));
    el.querySelectorAll('[data-times]').forEach((b) => b.addEventListener('click', () => {
      const [i, delta] = b.dataset.times.split(':').map(Number);
      editDoc('menus', (d) => { d.recipes[i].times = Math.max(0, Math.min(60, (d.recipes[i].times || 0) + delta)); });
    }));
    const bud = el.querySelector('[data-budget]');
    bud.addEventListener('change', () => {
      const c = toCents(bud.value);
      if (c === null || c < 0) { toast('Budget invalide', 'error'); return; }
      editDoc('menus', (d) => { d.budgetCents = c; });
    });
    el.querySelector('[data-add]').addEventListener('click', () => recipeModal(null, menus));
    el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => recipeModal(Number(b.dataset.edit), menus)));
    el.querySelector('[data-copy]').addEventListener('click', async () => {
      const text = t.list.map((i) => `- ${i.name} : ${formatQty(i.qty, i.unit)} (~${fmt(i.cents)})`).join('\n');
      try { await navigator.clipboard.writeText(`Courses (${menus.people} pers.)\n${text}\nTotal ~${fmt(t.total)}`); toast('Liste copiée', 'success'); } catch { toast('Copie impossible sur cet appareil', 'error'); }
    });
  }
  return { html, mount };
}

function recipeModal(index, menus) {
  const isEdit = index !== null;
  const r = isEdit ? JSON.parse(JSON.stringify(menus.recipes[index])) : { id: `r-${Date.now().toString(36)}`, name: '', type: 'dinner', times: 1, ingredients: [{ name: '', unit: 'kg', qtyPerPerson: 0.1, unitPrice: 1 }] };
  const units = ['kg', 'L', 'pièce', 'lot'];
  const ingRow = (g) => `<li class="ing">
      <input class="input" data-k="name" value="${esc(g.name)}" placeholder="Ingrédient" maxlength="40" aria-label="Ingrédient">
      <div class="input-unit"><input class="input num" data-k="qtyPerPerson" type="number" step="0.005" min="0" value="${g.qtyPerPerson}" aria-label="Quantité par personne"><span>/pers.</span></div>
      <select class="input" data-k="unit" aria-label="Unité">${units.map((u) => `<option ${g.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select>
      <div class="input-unit"><input class="input num" data-k="unitPrice" type="number" step="0.01" min="0" value="${g.unitPrice}" aria-label="Prix unitaire"><span>€/u</span></div>
      <button type="button" class="icon-btn sm" data-rm aria-label="Retirer">${icon('x')}</button></li>`;
  openModal({
    title: isEdit ? 'Modifier la recette' : 'Nouvelle recette',
    wide: true,
    body: `<form class="form" data-f>
      <div class="grid-3 tight">
        <label class="field"><span>Nom</span><input class="input" name="name" required maxlength="60" value="${esc(r.name)}"></label>
        <label class="field"><span>Type</span><select class="input" name="type">${menus.mealTypes.map((m) => `<option value="${m.id}" ${r.type === m.id ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></label>
        <label class="field"><span>Nombre de fois</span><input class="input num" type="number" min="0" max="60" name="times" value="${r.times}"></label>
      </div>
      <span class="field-label">Ingrédients (quantité par personne)</span>
      <ul class="ing-list" data-ings>${r.ingredients.map(ingRow).join('')}</ul>
      <button type="button" class="btn btn-sm btn-ghost" data-add-ing>Ingrédient</button>
      <div class="modal-actions">
        ${isEdit ? `<button type="button" class="btn btn-ghost text-bad" data-del>Supprimer</button>` : ''}
        <span class="grow"></span>
        <button type="button" class="btn btn-ghost" data-close>Annuler</button>
        <button class="btn btn-primary">${isEdit ? 'Enregistrer' : 'Ajouter'}</button>
      </div></form>`,
    onMount(el, close) {
      const form = el.querySelector('[data-f]');
      const list = form.querySelector('[data-ings]');
      form.querySelector('[data-add-ing]').addEventListener('click', () => {
        list.insertAdjacentHTML('beforeend', ingRow({ name: '', unit: 'kg', qtyPerPerson: 0.1, unitPrice: 1 }));
        window.lucide && window.lucide.createIcons({ root: list });
      });
      list.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) e.target.closest('li').remove(); });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const ings = [...list.querySelectorAll('li')].map((li) => ({
          name: li.querySelector('[data-k=name]').value.trim(),
          unit: li.querySelector('[data-k=unit]').value,
          qtyPerPerson: Math.max(0, Number(li.querySelector('[data-k=qtyPerPerson]').value) || 0),
          unitPrice: Math.max(0, Number(li.querySelector('[data-k=unitPrice]').value) || 0),
        })).filter((g) => g.name);
        const name = form.querySelector('[name=name]').value.trim();
        if (!name) { toast('Nom requis', 'error'); return; }
        const next = { ...r, name, type: form.querySelector('[name=type]').value, times: Math.max(0, Math.min(60, Math.round(Number(form.querySelector('[name=times]').value) || 0))), ingredients: ings };
        run(async () => {
          editDoc('menus', (d) => { if (isEdit) d.recipes[index] = next; else d.recipes.push(next); });
        }, 'Recette enregistrée').then((ok) => ok && close());
      });
      const del = form.querySelector('[data-del]');
      if (del) del.addEventListener('click', async () => {
        if (await confirmDialog({ title: 'Supprimer la recette ?', text: `« ${r.name} »`, confirmLabel: 'Supprimer', danger: true })) {
          editDoc('menus', (d) => { d.recipes.splice(index, 1); });
          close();
        }
      });
    },
  });
}
