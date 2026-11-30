// Comparateur transport : voitures personnelles vs avion + location.
import { sum, safeInt, mulRate, splitEqual, allocate } from './money.js';

export const COUNTRIES = [
  { id: 'fr', label: 'France', code: 'FR' },
  { id: 'es', label: 'Espagne', code: 'ES' },
  { id: 'pt', label: 'Portugal', code: 'PT' },
];
export const FUEL_LABELS = { diesel: 'Diesel', petrol: 'Essence' };
const r2 = (x) => Math.round(x * 100) / 100;

/** Distance aller-retour totale par véhicule (hors km sur place). */
export function roundTripKm(t) {
  const l = t.legsKmOneWay || {};
  return 2 * (safeInt(l.fr) + safeInt(l.es) + safeInt(l.pt));
}

/**
 * Litres achetés par pays selon la stratégie.
 *  - distance : achat là où le carburant est consommé.
 *  - spain    : plein complet en Espagne (aller : couvre la partie portugaise ; retour : couvre jusqu'à un réservoir en France).
 *  - manual   : litres saisis ; un manque éventuel est valorisé au prix France (hypothèse affichée).
 */
export function litersPlan(t, v) {
  const l = t.legsKmOneWay || {};
  const c = Math.max(0, Number(v.consumptionL100) || 0) / 100;
  const tank = Math.max(0, Number(v.tankL) || 0);
  const need = {
    fr: 2 * safeInt(l.fr) * c,
    es: 2 * safeInt(l.es) * c,
    pt: (2 * safeInt(l.pt) + Math.max(0, safeInt(t.localKmPerVehicle))) * c,
  };
  const needed = need.fr + need.es + need.pt;
  let bought;
  let shortfall = 0;
  if (t.fuelStrategy === 'spain') {
    const ptOneWay = safeInt(l.pt) * c;
    const frOneWay = safeInt(l.fr) * c;
    const outPt = Math.min(ptOneWay, tank); // aller : partie portugaise couverte par le plein espagnol
    const backFr = Math.min(frOneWay, tank); // retour : un réservoir plein couvre la France
    bought = { fr: need.fr - backFr, es: need.es + outPt + backFr, pt: need.pt - outPt };
  } else if (t.fuelStrategy === 'manual') {
    const m = v.manualLiters || {};
    bought = { fr: Math.max(0, Number(m.fr) || 0), es: Math.max(0, Number(m.es) || 0), pt: Math.max(0, Number(m.pt) || 0) };
    shortfall = Math.max(0, needed - (bought.fr + bought.es + bought.pt));
  } else {
    bought = { ...need };
  }
  return { need, needed, bought, shortfall };
}

/** Calcul complet de l'option voitures. members : [{id, slot, display_name}] */
export function computeCar(t, members) {
  const prices = t.fuelPrices || {};
  const assign = t.seatAssignmentBySlot || {};
  const vehicles = (t.vehicles || []).map((v) => {
    const plan = litersPlan(t, v);
    const fuelByCountry = {};
    for (const c of COUNTRIES) fuelByCountry[c.id] = mulRate(plan.bought[c.id], (prices[c.id] || {})[v.fuel]);
    const shortfallCents = mulRate(plan.shortfall, (prices.fr || {})[v.fuel]);
    const fuelCents = sum(Object.values(fuelByCountry)) + shortfallCents;
    const tolls = v.tollsOneWayCents || {};
    const tollsCents = 2 * (safeInt(tolls.fr) + safeInt(tolls.es) + safeInt(tolls.pt));
    const passengers = members.filter((m) => assign[String(m.slot)] === v.id);
    return {
      ...v,
      liters: r2(plan.needed),
      litersBought: { fr: r2(plan.bought.fr), es: r2(plan.bought.es), pt: r2(plan.bought.pt) },
      shortfallLiters: r2(plan.shortfall),
      shortfallCents,
      fuelByCountry,
      fuelCents,
      tollsCents,
      totalCents: fuelCents + tollsCents,
      passengers,
      km: roundTripKm(t) + Math.max(0, safeInt(t.localKmPerVehicle)),
    };
  });
  const sharedCents = Math.max(0, safeInt(t.parkingCents)) + Math.max(0, safeInt(t.extraCents));
  const fuelCents = sum(vehicles.map((v) => v.fuelCents));
  const tollsCents = sum(vehicles.map((v) => v.tollsCents));
  const totalCents = fuelCents + tollsCents + sharedCents;
  const vehicleIds = new Set(vehicles.map((v) => v.id));
  const unassigned = members.filter((m) => !vehicleIds.has(assign[String(m.slot)]));
  const assigned = members.filter((m) => vehicleIds.has(assign[String(m.slot)]));

  // Contribution de chaque participant
  const perMember = new Map(members.map((m) => [m.id, 0]));
  if (t.splitMode === 'pooled' || assigned.length === 0) {
    const payers = members.length ? members : [];
    splitEqual(totalCents, payers.length).forEach((c, i) => perMember.set(payers[i].id, c));
  } else {
    for (const v of vehicles) {
      if (!v.passengers.length) continue;
      splitEqual(v.totalCents, v.passengers.length).forEach((c, i) => perMember.set(v.passengers[i].id, perMember.get(v.passengers[i].id) + c));
    }
    // Véhicules sans passager : leur coût est réparti sur les participants placés
    const orphan = sum(vehicles.filter((v) => !v.passengers.length).map((v) => v.totalCents));
    splitEqual(sharedCents + orphan, assigned.length).forEach((c, i) => perMember.set(assigned[i].id, perMember.get(assigned[i].id) + c));
  }

  const warnings = [];
  if (unassigned.length) warnings.push(`${unassigned.length} participant(s) sans véhicule.`);
  for (const v of vehicles) {
    if (v.passengers.length > 7) warnings.push(`${v.name} : ${v.passengers.length} passagers pour 7 places.`);
    if (!v.passengers.length) warnings.push(`${v.name} : aucun passager.`);
    if (v.shortfallLiters > 0) warnings.push(`${v.name} : ${v.shortfallLiters.toLocaleString('fr-FR')} L manquants (comptés au prix France).`);
    const tankRangeKm = (Number(v.tankL) || 0) / ((Number(v.consumptionL100) || 1) / 100);
    if (t.fuelStrategy === 'spain' && safeInt((t.legsKmOneWay || {}).pt) > tankRangeKm) warnings.push(`${v.name} : réservoir insuffisant pour couvrir le Portugal.`);
  }
  const n = members.length || 1;
  return {
    vehicles, fuelCents, tollsCents, sharedCents, totalCents,
    perPersonCents: Math.round(totalCents / n),
    perMember, unassigned, warnings,
    hoursOneWay: Number(t.carHoursOneWay) || null,
    complete: unassigned.length === 0 && vehicles.length > 0 && vehicles.every((v) => (Number(v.consumptionL100) || 0) > 0),
  };
}

/** Calcul de l'option avion + location. */
export function computePlane(t, participants) {
  const p = t.plane || {};
  const n = Math.max(0, safeInt(participants));
  const opt = (p.rentalOptions || {})[p.rentalType] || { vehicles: 3, consumptionL100: 6.5, fuel: 'diesel', label: '' };
  const kmPerVehicle = Math.max(0, safeInt(t.localKmPerVehicle)) + Math.max(0, safeInt(p.airportKmRoundTrip));
  const liters = (safeInt(opt.vehicles) * kmPerVehicle * (Number(opt.consumptionL100) || 0)) / 100;
  const ptPrice = ((t.fuelPrices || {}).pt || {})[opt.fuel || 'diesel'];
  const items = [
    { id: 'tickets', label: 'Billets', cents: Math.max(0, safeInt(p.ticketCents)) * n },
    { id: 'bags', label: 'Bagages soute', cents: Math.max(0, safeInt(p.checkedBags)) * Math.max(0, safeInt(p.bagPriceCents)) },
    { id: 'rental', label: `Location (${opt.label || p.rentalType})`, cents: Math.max(0, safeInt(p.rentalCents)) },
    { id: 'fuel', label: 'Carburant local', cents: mulRate(liters, ptPrice) },
    { id: 'tolls', label: 'Péages', cents: Math.max(0, safeInt(p.localTollsCents)) },
    { id: 'parking', label: 'Parkings', cents: Math.max(0, safeInt(p.parkingCents)) },
    { id: 'transfer', label: 'Transferts aéroport', cents: Math.max(0, safeInt(p.airportTransferPerPersonCents)) * n },
  ];
  const totalCents = sum(items.map((i) => i.cents));
  return {
    items, totalCents,
    perPersonCents: n ? Math.round(totalCents / n) : 0,
    liters: r2(liters),
    vehicles: safeInt(opt.vehicles),
    hours: Number(p.doorToDoorHours) || null,
    complete: safeInt(p.ticketCents) > 0 && safeInt(p.rentalCents) > 0 && n > 0,
  };
}

/** Recommandation : jamais définitive si les données sont incomplètes. */
export function compareTransport(car, plane, budgetPerPersonCents) {
  const diff = plane.perPersonCents - car.perPersonCents;
  const cheaper = diff > 0 ? 'car' : diff < 0 ? 'plane' : 'equal';
  const base = Math.max(1, Math.min(car.perPersonCents, plane.perPersonCents));
  const close = Math.abs(diff) / base < 0.05;
  const provisional = !car.complete || !plane.complete;
  const missing = [];
  if (!car.complete) missing.push('répartition ou consommation des voitures');
  if (!plane.complete) missing.push('prix des billets ou de la location');
  return {
    cheaper: close ? 'equal' : cheaper,
    diffPerPersonCents: Math.abs(diff),
    provisional,
    missing,
    remaining: {
      car: safeInt(budgetPerPersonCents) - car.perPersonCents,
      plane: safeInt(budgetPerPersonCents) - plane.perPersonCents,
    },
  };
}

/** Répartition par défaut d'une liste de places sur N véhicules (le plus équilibré possible). */
export function autoAssign(members, vehicles) {
  const out = {};
  if (!vehicles.length) return out;
  const counts = allocate(members.length, vehicles.map(() => 1));
  let k = 0;
  vehicles.forEach((v, i) => {
    for (let j = 0; j < counts[i]; j++, k++) out[String(members[k].slot)] = v.id;
  });
  return out;
}
