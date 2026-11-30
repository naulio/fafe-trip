// Arithmétique monétaire en centimes entiers (aucun flottant pour les montants stockés).

/** Convertit une saisie (« 12,50 », « 12.5 », 12.5, « 1 200 € ») en centimes. null si invalide. */
export function toCents(input) {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(Number((input * 100).toFixed(6)));
  }
  const raw = String(input).replace(/[\s  €]/g, '').replace(',', '.');
  if (raw === '' || raw === '-' || raw === '.') return null;
  if (!/^-?\d*(\.\d*)?$/.test(raw)) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.round(Number((n * 100).toFixed(6)));
}

/** Centimes → euros (nombre), pour l'affichage dans un champ. */
export function toEuros(cents) {
  return safeInt(cents) / 100;
}

/** Valeur entière sûre : null/undefined/NaN → 0. */
export function safeInt(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

export function sum(values) {
  let t = 0;
  for (const v of values) t += safeInt(v);
  return t;
}

/** Quantité × prix unitaire (€) → centimes, arrondi au centime. */
export function mulRate(quantity, unitPriceEuros) {
  const q = Number(quantity) || 0;
  const p = Number(unitPriceEuros) || 0;
  return Math.round(Number((q * p * 100).toFixed(6)));
}

/** Répartit total en n parts entières dont la somme est exactement total (reste aux premiers). */
export function splitEqual(totalCents, n) {
  const total = safeInt(totalCents);
  if (!Number.isInteger(n) || n <= 0) return [];
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const base = Math.floor(abs / n);
  let rest = abs - base * n;
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(sign * (base + (rest > 0 ? 1 : 0)));
    if (rest > 0) rest--;
  }
  return out;
}

/** Répartition proportionnelle à des poids (méthode du plus fort reste). Somme exacte garantie. */
export function allocate(totalCents, weights) {
  const total = safeInt(totalCents);
  const w = weights.map((x) => Math.max(0, Number(x) || 0));
  const wSum = w.reduce((a, b) => a + b, 0);
  if (w.length === 0) return [];
  if (wSum === 0) return splitEqual(total, w.length);
  const raw = w.map((x) => (total * x) / wSum);
  const floors = raw.map((x) => Math.floor(x));
  let rest = total - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) floors[order[k].i] += 1;
  return floors;
}

/** Division arrondie au centime supérieur (pour des montants à épargner : on ne sous-estime jamais). */
export function ceilDiv(cents, divisor) {
  if (!(divisor > 0)) return 0;
  return Math.ceil(safeInt(cents) / divisor - 1e-9);
}

const fmtCache = new Map();
function formatter(decimals) {
  if (!fmtCache.has(decimals)) {
    fmtCache.set(decimals, new Intl.NumberFormat('fr-FR', {
      style: 'currency', currency: 'EUR', minimumFractionDigits: decimals, maximumFractionDigits: decimals,
    }));
  }
  return fmtCache.get(decimals);
}

/** Format « 1 234,50 € ». Par défaut, masque « ,00 ». */
export function fmt(cents, { decimals = 'auto', sign = false } = {}) {
  const c = safeInt(cents);
  const d = decimals === 'auto' ? (c % 100 === 0 ? 0 : 2) : decimals;
  const s = formatter(d).format(c / 100);
  return sign && c > 0 ? `+${s}` : s;
}

/** Format compact pour graphiques : « 1,2 k€ ». */
export function fmtShort(cents) {
  const e = safeInt(cents) / 100;
  if (Math.abs(e) >= 10000) return `${(e / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k€`;
  return `${Math.round(e).toLocaleString('fr-FR')} €`;
}

export function pct(part, whole) {
  if (!(whole > 0)) return 0;
  return Math.max(0, Math.min(1, part / whole));
}

export function fmtPct(ratio, digits = 0) {
  return `${(Math.max(0, ratio) * 100).toLocaleString('fr-FR', { maximumFractionDigits: digits })} %`;
}
