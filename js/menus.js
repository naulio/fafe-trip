// Menus et liste de courses calculée pour N personnes.
import { sum, safeInt, mulRate } from './money.js';

const r3 = (x) => Math.round(x * 1000) / 1000;

/** Coût d'un repas (une occurrence) pour `people` personnes. */
export function recipeCost(recipe, people) {
  const n = Math.max(0, safeInt(people));
  const perMeal = sum((recipe.ingredients || []).map((i) => mulRate((Number(i.qtyPerPerson) || 0) * n, i.unitPrice)));
  const times = Math.max(0, safeInt(recipe.times));
  return {
    perMealCents: perMeal,
    perPersonPerMealCents: n ? Math.round(perMeal / n) : 0,
    totalCents: perMeal * times,
    times,
  };
}

/** Liste de courses agrégée par ingrédient (nom + unité). */
export function shoppingList(recipes, people) {
  const n = Math.max(0, safeInt(people));
  const map = new Map();
  for (const r of recipes) {
    const times = Math.max(0, safeInt(r.times));
    if (!times) continue;
    for (const i of r.ingredients || []) {
      const key = `${String(i.name).trim().toLowerCase()}|${i.unit}`;
      const qty = (Number(i.qtyPerPerson) || 0) * n * times;
      const cents = mulRate(qty, i.unitPrice);
      const cur = map.get(key) || { name: String(i.name).trim(), unit: i.unit, qty: 0, cents: 0, recipes: [] };
      cur.qty = r3(cur.qty + qty);
      cur.cents += cents;
      if (!cur.recipes.includes(r.name)) cur.recipes.push(r.name);
      map.set(key, cur);
    }
  }
  return [...map.values()].sort((a, b) => b.cents - a.cents);
}

export function menuTotals(menus) {
  const people = Math.max(0, safeInt(menus.people));
  const recipes = menus.recipes || [];
  const rows = recipes.map((r) => ({ recipe: r, ...recipeCost(r, people) }));
  const total = sum(rows.map((r) => r.totalCents));
  const meals = sum(rows.map((r) => r.times));
  const budget = Math.max(0, safeInt(menus.budgetCents));
  return {
    rows,
    total,
    meals,
    perPersonCents: people ? Math.round(total / people) : 0,
    perMealCents: meals ? Math.round(total / meals) : 0,
    perPersonPerMealCents: meals && people ? Math.round(total / meals / people) : 0,
    budget,
    remaining: budget - total,
    list: shoppingList(recipes, people),
  };
}

/** Arrondi d'achat lisible (ex. 1,63 kg → « 1,7 kg », 13 pièces → « 13 pièces »). */
export function formatQty(qty, unit) {
  const q = Number(qty) || 0;
  const pretty = unit === 'pièce' ? Math.ceil(q) : Math.ceil(q * 10) / 10;
  const label = unit === 'pièce' ? (pretty > 1 ? 'pièces' : 'pièce') : unit;
  return `${pretty.toLocaleString('fr-FR')} ${label}`;
}
