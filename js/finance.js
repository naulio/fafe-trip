// Calculs financiers purs : dates, épargne, objectifs, simulateur, alertes.
import { sum, safeInt, ceilDiv, allocate, mulRate, pct, fmt, fmtPct } from './money.js';

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const pad = (n) => String(n).padStart(2, '0');

// ---------- Dates (arithmétique en jours UTC, sans fuseau ni heure d'été) ----------
export function isISODate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
export function dayNum(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}
export function isoFromDayNum(n) {
  return new Date(n * 86400000).toISOString().slice(0, 10);
}
export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
export function addDaysISO(iso, k) {
  return isoFromDayNum(dayNum(iso) + k);
}
export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export function addMonthsISO(iso, k) {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + k;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(d, daysInMonth(ny, nm)))}`;
}
export function daysBetween(aISO, bISO) {
  return dayNum(bISO) - dayNum(aISO);
}
export function formatDateFR(iso, opts = { day: 'numeric', month: 'long', year: 'numeric' }) {
  if (!isISODate(iso)) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('fr-FR', { ...opts, timeZone: 'UTC' });
}
export function monthLabel(y, m) {
  return `${MONTHS[m - 1]} ${y}`;
}

/** Dates du voyage à partir de l'année configurable. */
export function tripDates(trip) {
  const year = safeInt(trip.year) || new Date().getFullYear();
  const start = `${year}-${trip.startMonthDay || '07-16'}`;
  let end = `${year}-${trip.endMonthDay || '07-30'}`;
  if (isISODate(start) && isISODate(end) && dayNum(end) < dayNum(start)) end = `${year + 1}-${trip.endMonthDay}`;
  const nights = isISODate(start) && isISODate(end) ? Math.max(0, daysBetween(start, end)) : 0;
  return { year, start, end, nights, days: nights + 1 };
}

export function daysUntil(todayIso, targetIso) {
  return Math.max(0, daysBetween(todayIso, targetIso));
}

/**
 * Découpage calendaire de la fenêtre [aujourd'hui ; date cible[ par mois.
 * fraction = jours du mois couverts / jours du mois (ex. 15 jours de juillet = 15/31).
 */
export function monthBreakdown(todayIso, untilIso) {
  const out = [];
  const a = dayNum(todayIso);
  const b = dayNum(untilIso); // exclu
  if (b <= a) return out;
  let [y, m] = todayIso.split('-').map(Number);
  for (let guard = 0; guard < 240; guard++) {
    const mStart = Date.UTC(y, m - 1, 1) / 86400000;
    const dim = daysInMonth(y, m);
    const mEnd = mStart + dim; // exclu
    const from = Math.max(a, mStart);
    const to = Math.min(b, mEnd);
    if (from >= b) break;
    if (to > from) out.push({ year: y, month: m, label: monthLabel(y, m), days: to - from, daysInMonth: dim, fraction: (to - from) / dim });
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/** Montants à épargner par jour / semaine / mois (mois calendaires réels, arrondi supérieur). */
export function savingsNeeds(remainingCents, todayIso, untilIso) {
  const remaining = Math.max(0, safeInt(remainingCents));
  const breakdown = monthBreakdown(todayIso, untilIso);
  const days = breakdown.reduce((a, x) => a + x.days, 0);
  const months = breakdown.reduce((a, x) => a + x.fraction, 0);
  const weeks = days / 7;
  if (days <= 0) {
    return { remaining, days: 0, weeks: 0, months: 0, perDay: remaining, perWeek: remaining, perMonth: remaining, schedule: [], feasible: remaining === 0 };
  }
  const shares = allocate(remaining, breakdown.map((x) => x.fraction));
  return {
    remaining,
    days,
    weeks,
    months,
    perDay: ceilDiv(remaining, days),
    perWeek: ceilDiv(remaining, weeks),
    perMonth: ceilDiv(remaining, months),
    schedule: breakdown.map((x, i) => ({ ...x, cents: shares[i] })),
    feasible: true,
  };
}

// ---------- Fonds individuels ----------
/** Synthèse d'un participant. Seul l'argent « confirmé » compte comme disponible. */
export function memberFinance(member, funds) {
  const own = funds.filter((f) => f.member_id === member.id);
  const by = (status) => sum(own.filter((f) => f.status === status).map((f) => f.amount_cents));
  const confirmed = by('confirmed');
  const planned = by('planned');
  const hypothetical = by('hypothetical');
  const goal = Math.max(0, safeInt(member.goal_cents));
  return {
    member,
    goal,
    confirmed,
    planned,
    hypothetical,
    remaining: Math.max(0, goal - confirmed),
    remainingAfterPlanned: Math.max(0, goal - confirmed - planned),
    surplus: Math.max(0, confirmed - goal),
    progress: pct(confirmed, goal),
    projectedProgress: pct(confirmed + planned, goal),
    reached: goal > 0 && confirmed >= goal,
    entries: own,
  };
}

export function groupFinance(members, funds, budgetPerPersonCents) {
  const rows = members.map((m) => memberFinance(m, funds));
  const goal = sum(rows.map((r) => r.goal));
  const confirmed = sum(rows.map((r) => r.confirmed));
  const confirmedCapped = sum(rows.map((r) => Math.min(r.confirmed, r.goal)));
  return {
    rows,
    count: members.length,
    budgetMax: safeInt(budgetPerPersonCents) * members.length,
    goal,
    confirmed,
    planned: sum(rows.map((r) => r.planned)),
    hypothetical: sum(rows.map((r) => r.hypothetical)),
    remaining: sum(rows.map((r) => r.remaining)),
    remainingAfterPlanned: sum(rows.map((r) => r.remainingAfterPlanned)),
    progress: pct(confirmedCapped, goal),
    reachedCount: rows.filter((r) => r.reached).length,
  };
}

// ---------- Rythme d'épargne ----------
/**
 * Projection d'un rythme fixe (versement en fin de chaque période à partir d'aujourd'hui).
 * period : 'day' | 'week' | 'month'.
 */
export function ratePlan(rate, remainingCents, todayIso, untilIso) {
  const amount = Math.max(0, safeInt(rate && rate.amountCents));
  const period = (rate && rate.period) || 'month';
  const remaining = Math.max(0, safeInt(remainingCents));
  const days = Math.max(0, daysBetween(todayIso, untilIso));
  let occurrences = 0;
  if (period === 'day') occurrences = days;
  else if (period === 'week') occurrences = Math.floor(days / 7);
  else { while (dayNum(addMonthsISO(todayIso, occurrences + 1)) <= dayNum(untilIso)) occurrences++; }
  const projected = amount * occurrences;
  const needed = amount > 0 ? Math.ceil(remaining / amount) : Infinity;
  let reachDate = null;
  if (remaining === 0) reachDate = todayIso;
  else if (Number.isFinite(needed)) {
    reachDate = period === 'day' ? addDaysISO(todayIso, needed)
      : period === 'week' ? addDaysISO(todayIso, needed * 7)
        : addMonthsISO(todayIso, needed);
  }
  return {
    amount, period, occurrences, projected,
    reaches: remaining === 0 || projected >= remaining,
    shortfall: Math.max(0, remaining - projected),
    surplus: Math.max(0, projected - remaining),
    reachDate,
  };
}

export function rateToMonthly(rate) {
  const a = Math.max(0, safeInt(rate && rate.amountCents));
  if (!rate) return 0;
  if (rate.period === 'day') return Math.round((a * 365) / 12);
  if (rate.period === 'week') return Math.round((a * 52) / 12);
  return a;
}

/** Scénarios minimal / confortable / maximal : objectif atteint N mois avant le départ. */
export function savingsScenarios(remainingCents, todayIso, departureIso, scenarios) {
  return scenarios.map((s) => {
    const target = addMonthsISO(departureIso, -safeInt(s.monthsEarly));
    const feasible = dayNum(target) > dayNum(todayIso);
    const needs = feasible ? savingsNeeds(remainingCents, todayIso, target) : null;
    return { ...s, target, feasible, needs };
  });
}

// ---------- Simulateur de budget ----------
export const SIM_LINES = [
  { id: 'lodging', label: 'Logement', cat: 'logement' },
  { id: 'fuel', label: 'Carburant', cat: 'essence' },
  { id: 'tolls', label: 'Péages', cat: 'peages' },
  { id: 'parking', label: 'Parking & frais', cat: 'transport' },
  { id: 'flight', label: 'Avion + location', cat: 'transport' },
  { id: 'groceries', label: 'Courses', cat: 'courses' },
  { id: 'restaurants', label: 'Restaurants', cat: 'restaurants' },
  { id: 'cafes', label: 'Cafés', cat: 'restaurants' },
  { id: 'local', label: 'Déplacements locaux', cat: 'transport' },
  { id: 'activities', label: 'Activités', cat: 'activites' },
  { id: 'outings', label: 'Sorties', cat: 'sorties' },
];

/**
 * @param sc scénario (cf. defaults.budgetScenarios)
 * @param ext { distanceKm, car: {fuelCents,tollsCents,parkingCents}, plane: {totalCents} }
 */
export function simulateBudget(sc, ext = {}) {
  const n = Math.max(1, safeInt(sc.participants));
  const inc = sc.include || {};
  const on = (k) => inc[k] !== false;
  const v = {};
  v.lodging = Math.max(0, safeInt(sc.lodgingCents));
  if (sc.transportSource === 'car' && ext.car) {
    v.fuel = safeInt(ext.car.fuelCents);
    v.tolls = safeInt(ext.car.tollsCents);
    v.parking = on('parking') ? safeInt(ext.car.sharedCents ?? ext.car.parkingCents) : 0;
  } else if (sc.transportSource === 'plane' && ext.plane) {
    v.flight = safeInt(ext.plane.totalCents);
  } else {
    const km = Math.max(0, Number(ext.distanceKm) || 0);
    const liters = (Math.max(0, safeInt(sc.vehicles)) * km * Math.max(0, Number(sc.consumptionL100) || 0)) / 100;
    v.fuel = mulRate(liters, sc.fuelPricePerL);
    v.tolls = Math.max(0, safeInt(sc.tollsCents));
    v.parking = on('parking') ? Math.max(0, safeInt(sc.parkingCents)) : 0;
  }
  v.groceries = Math.max(0, safeInt(sc.groceriesPerPersonCents)) * n;
  v.restaurants = on('restaurants') ? Math.max(0, safeInt(sc.restaurantsCount)) * Math.max(0, safeInt(sc.restaurantAvgCents)) * n : 0;
  v.cafes = on('cafes') ? Math.max(0, safeInt(sc.cafesCount)) * Math.max(0, safeInt(sc.cafeAvgCents)) * n : 0;
  v.local = Math.max(0, safeInt(sc.localTransportPerPersonCents)) * n;
  v.activities = on('activities') ? Math.max(0, safeInt(sc.activitiesPerPersonCents)) * n : 0;
  v.outings = on('outings') ? Math.max(0, safeInt(sc.outingsPerPersonCents)) * n : 0;

  const lines = SIM_LINES.filter((l) => v[l.id] !== undefined).map((l) => ({ ...l, cents: v[l.id], perPerson: Math.round(v[l.id] / n) }));
  const estimated = sum(lines.map((l) => l.cents));
  const budget = Math.max(0, safeInt(sc.budgetPerPersonCents)) * n;
  const margin = budget - estimated;
  const reserve = Math.max(0, safeInt(sc.reservePerPersonCents)) * n;
  const byCategory = {};
  for (const l of lines) byCategory[l.cat] = (byCategory[l.cat] || 0) + l.cents;
  return {
    participants: n,
    lines,
    byCategory,
    estimated,
    estimatedPerPerson: Math.round(estimated / n),
    budget,
    budgetPerPerson: Math.round(budget / n),
    margin,
    marginPerPerson: Math.trunc(margin / n),
    reserve,
    status: margin < 0 ? 'over' : margin < reserve ? 'tight' : 'ok',
    extraPerPersonNeeded: margin < 0 ? ceilDiv(-margin, n) : 0,
  };
}

// ---------- Alertes dynamiques ----------
/**
 * Construit les alertes à partir de données réelles uniquement.
 * ctx: { group, sim, actualByCat, categories, daysLeft, me: { fin, monthlyNeeded, savedThisMonth } }
 */
export function buildAlerts(ctx) {
  const out = [];
  const { group, sim, actualByCat = {}, categories = [], daysLeft, me } = ctx;
  if (group && group.goal > 0) {
    out.push({ level: group.progress >= 1 ? 'success' : 'info', icon: 'target', text: `Objectif collectif atteint à ${fmtPct(group.progress)}.` });
    if (group.remaining > 0) out.push({ level: 'info', icon: 'piggy-bank', text: `Il reste ${fmt(group.remaining)} à économiser.` });
    if (group.reachedCount > 0 && group.reachedCount < group.count) {
      out.push({ level: 'success', icon: 'users', text: `${group.reachedCount} participant${group.reachedCount > 1 ? 's ont' : ' a'} atteint son objectif.` });
    }
  }
  if (sim && sim.extraPerPersonNeeded > 0) {
    out.push({ level: 'danger', icon: 'alert-triangle', text: `${fmt(sim.extraPerPersonNeeded)} supplémentaires par personne seraient nécessaires.` });
  } else if (sim && sim.status === 'tight') {
    out.push({ level: 'warning', icon: 'shield-alert', text: `Marge de sécurité faible : ${fmt(sim.margin)} pour le groupe.` });
  }
  if (sim) {
    for (const c of categories) {
      const planned = safeInt(sim.byCategory[c.id]);
      const actual = safeInt(actualByCat[c.id]);
      if (planned > 0 && actual > planned) {
        out.push({ level: 'warning', icon: 'trending-up', text: `Le budget ${c.label.toLowerCase()} dépasse les prévisions (+${fmt(actual - planned)}).` });
      }
    }
  }
  if (me && me.fin) {
    if (me.fin.reached) out.push({ level: 'success', icon: 'check-circle-2', text: 'Votre objectif est atteint.' });
    else if (me.monthlyNeeded > 0 && me.savedThisMonth >= me.monthlyNeeded) {
      out.push({ level: 'success', icon: 'check-circle-2', text: 'Votre objectif mensuel est atteint.' });
    }
  }
  if (group && Number.isFinite(daysLeft) && daysLeft <= 30 && daysLeft > 0 && group.remaining > 0) {
    out.push({ level: 'warning', icon: 'clock', text: `Départ dans ${daysLeft} jour${daysLeft > 1 ? 's' : ''} : ${fmt(group.remaining)} restent à réunir.` });
  }
  return out;
}

/** Somme des fonds confirmés « économie réalisée » ajoutés pendant le mois de todayIso. */
export function savedInMonth(entries, todayIso) {
  const ym = todayIso.slice(0, 7);
  return sum(entries.filter((f) => f.status === 'confirmed' && (f.kind === 'saving') && String(f.entry_date || '').slice(0, 7) === ym).map((f) => f.amount_cents));
}
