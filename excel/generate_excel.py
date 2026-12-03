#!/usr/bin/env python3
"""
Fafe Trip — génération du classeur Excel FAFE_TRIP_BUDGET.xlsx (openpyxl).

Usage :
    python excel/generate_excel.py                        # valeurs par défaut (data/defaults.json)
    python excel/generate_excel.py --from sauvegarde.json # données réelles exportées depuis l'application
    python excel/generate_excel.py --out chemin/fichier.xlsx

Toutes les valeurs par défaut proviennent de data/defaults.json (source unique partagée avec l'application).
Tous les calculs du classeur sont des formules Excel réelles : modifier une cellule jaune met tout à jour.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import BarChart, PieChart, Reference
from openpyxl.chart.label import DataLabelList
from openpyxl.formatting.rule import CellIsRule, ColorScaleRule, DataBarRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter as col
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parent.parent
DEFAULTS = ROOT / "data" / "defaults.json"

# ---------------------------------------------------------------- styles
BLUE = "2251C9"
INK = "14171F"
F_TITLE = Font(name="Calibri", size=16, bold=True, color="FFFFFF")
F_SUB = Font(name="Calibri", size=10, italic=True, color="687083")
F_HEAD = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
F_SECTION = Font(name="Calibri", size=12, bold=True, color=BLUE)
F_INPUT = Font(name="Calibri", size=11, color="1F3FA8")
F_BOLD = Font(name="Calibri", size=11, bold=True, color=INK)
F_KPI = Font(name="Calibri", size=14, bold=True, color=INK)
FILL_TITLE = PatternFill("solid", fgColor=BLUE)
FILL_HEAD = PatternFill("solid", fgColor="3A62C9")
FILL_INPUT = PatternFill("solid", fgColor="FFF4CC")
FILL_TOTAL = PatternFill("solid", fgColor="E8EEFC")
FILL_KPI = PatternFill("solid", fgColor="F2EFE8")
FILL_OK = PatternFill("solid", fgColor="D9F2E4")
FILL_BAD = PatternFill("solid", fgColor="FBE0DD")
FILL_WARN = PatternFill("solid", fgColor="FDEBC8")
THIN = Side(style="thin", color="D9D4C8")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
TOP = Border(top=Side(style="medium", color=BLUE))
EUR = '#,##0.00 "€";[Red]-#,##0.00 "€"'
EUR0 = '#,##0 "€";[Red]-#,##0 "€"'
PCT = "0%"
DATE = "dd/mm/yyyy"
NUM1 = "0.0"
NUM2 = "0.00"
NUM3 = "0.000"

CAT_LABELS = None  # rempli depuis defaults.json


def load_json(path: Path) -> dict:
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


# ---------------------------------------------------------------- helpers
def title(ws, text: str, sub: str, width: int):
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=width)
    c = ws.cell(1, 1, text)
    c.font, c.fill = F_TITLE, FILL_TITLE
    c.alignment = Alignment(vertical="center", indent=1)
    ws.row_dimensions[1].height = 30
    for i in range(2, width + 1):
        ws.cell(1, i).fill = FILL_TITLE
    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=width)
    s = ws.cell(2, 1, sub)
    s.font = F_SUB
    s.alignment = Alignment(indent=1)


def section(ws, row: int, column: int, text: str):
    c = ws.cell(row, column, text)
    c.font = F_SECTION
    return c


def header(ws, row: int, column: int, labels: list[str]):
    for i, label in enumerate(labels):
        c = ws.cell(row, column + i, label)
        c.font, c.fill, c.border = F_HEAD, FILL_HEAD, BORDER
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[row].height = 32


def inp(ws, row: int, column: int, value, fmt: str | None = None):
    """Cellule de saisie (jaune, texte bleu)."""
    c = ws.cell(row, column, value)
    c.font, c.fill, c.border = F_INPUT, FILL_INPUT, BORDER
    if fmt:
        c.number_format = fmt
    return c


def calc(ws, row: int, column: int, formula, fmt: str | None = None, bold: bool = False):
    """Cellule calculée (formule)."""
    c = ws.cell(row, column, formula)
    c.border = BORDER
    if bold:
        c.font = F_BOLD
    if fmt:
        c.number_format = fmt
    return c


def label(ws, row: int, column: int, text: str, bold: bool = False):
    c = ws.cell(row, column, text)
    c.font = F_BOLD if bold else Font(name="Calibri", size=11, color=INK)
    return c


def total_row(ws, row: int, c1: int, c2: int):
    for i in range(c1, c2 + 1):
        cell = ws.cell(row, i)
        cell.fill, cell.font = FILL_TOTAL, F_BOLD
        cell.border = BORDER


def widths(ws, mapping: dict[str, float]):
    for letter, w in mapping.items():
        ws.column_dimensions[letter].width = w


def define(wb, name: str, ref: str):
    wb.defined_names[name] = DefinedName(name, attr_text=ref)


def sumifs(sum_rng: str, *pairs) -> str:
    """Équivalent SUMPRODUCT de SUMIFS (compatible Excel, LibreOffice, Google Sheets).
    pairs : (plage, critère) ; un critère texte commençant par « <> » exprime une différence."""
    conds = []
    for rng, crit in pairs:
        if isinstance(crit, str) and crit.startswith('"<>'):
            conds.append(f'({rng}<>"{crit[3:]})')
        else:
            conds.append(f"({rng}={crit})")
    return f"SUMPRODUCT({'*'.join(conds)}*1,{sum_rng})"  # *1 : convertit VRAI/FAUX en 1/0


def euros(cents) -> float:
    return round((cents or 0) / 100, 2)


# ---------------------------------------------------------------- données
def build_model(defaults: dict, export: dict | None) -> dict:
    """Prépare les données à écrire (valeurs par défaut ou sauvegarde exportée)."""
    docs = (export or {}).get("docs", {}) or {}

    def merged(key, base):
        stored = docs.get(key)
        if not isinstance(stored, dict):
            return base
        out = dict(base)
        out.update(stored)
        return out

    trip = merged("settings", defaults["trip"])
    transport = merged("transport", defaults["transport"])
    budget_doc = merged("budget", {"scenarios": defaults["budgetScenarios"], "active": defaults["activeBudgetScenario"]})
    scenario = budget_doc["scenarios"].get(budget_doc.get("active"), defaults["budgetScenarios"]["balanced"])
    menus = merged("menus", defaults["menus"])
    planning_titles = (docs.get("planning") or {}).get("dayTitles") or [p["title"] for p in defaults["planning"]]

    if export and export.get("members"):
        members = sorted(export["members"], key=lambda m: m.get("slot", 0))
    else:
        members = [{"id": f"slot{i}", "slot": i, "display_name": f"Participant {i}", "goal_cents": trip["budgetPerPersonCents"]}
                   for i in range(1, int(trip["participants"]) + 1)]
    names = {m["id"]: m["display_name"] for m in members}

    savings = []
    for m in members:
        funds = [f for f in (export or {}).get("funds", []) if f.get("member_id") == m["id"]]
        conf_saving = sum(f["amount_cents"] for f in funds if f["status"] == "confirmed" and f["kind"] == "saving")
        conf_other = sum(f["amount_cents"] for f in funds if f["status"] == "confirmed" and f["kind"] != "saving")
        planned = sum(f["amount_cents"] for f in funds if f["status"] == "planned")
        hypo = sum(f["amount_cents"] for f in funds if f["status"] == "hypothetical")
        savings.append({"name": m["display_name"], "goal": euros(m.get("goal_cents", trip["budgetPerPersonCents"])),
                        "available": euros(conf_other), "saved": euros(conf_saving), "planned": euros(planned), "hypo": euros(hypo)})

    cat_label = {c["id"]: c["label"] for c in defaults["expenseCategories"]}
    cat_label["remboursement"] = "Remboursement"
    expenses = []
    for e in sorted((export or {}).get("expenses", []), key=lambda x: x.get("spent_on", "")):
        expenses.append({
            "date": e.get("spent_on"),
            "title": e.get("title", ""),
            "amount": euros(e.get("amount_cents")),
            "payer": names.get(e.get("payer_id"), ""),
            "category": cat_label.get(e.get("category"), "Autres"),
            "type": "Personnelle" if e.get("scope") == "personal" else "Collective",
            # Poids = parts en centimes : reproduit exactement les répartitions personnalisées
            # Parts égales → 1 par personne ; sinon parts en centimes (reproduit exactement l'arrondi de l'application)
            "weights": {names.get(s["member_id"]): (1 if len({x["cents"] for x in e.get("shares", [])}) == 1 else s["cents"])
                        for s in e.get("shares", []) if names.get(s["member_id"])},
        })

    plan_rows = []
    days = (dt.date.fromisoformat(f"{trip['year']}-{trip['endMonthDay']}") - dt.date.fromisoformat(f"{trip['year']}-{trip['startMonthDay']}")).days + 1
    items = (export or {}).get("plan_items")
    if items is None:
        items = [{"day": i + 1, **p["activity"], "budget_cents": p["activity"].get("budgetCents", 0)}
                 for i, p in enumerate(defaults["planning"]) if p.get("activity")]
    for d in range(1, max(days, 1) + 1):
        day_items = sorted([i for i in items if i.get("day") == d], key=lambda i: (i.get("position", 0), i.get("time") or "99"))
        theme = planning_titles[d - 1] if d - 1 < len(planning_titles) else ""
        if not day_items:
            plan_rows.append({"day": d, "theme": theme, "time": "", "title": "", "place": "", "budget": 0, "notes": ""})
        for i in day_items:
            plan_rows.append({"day": d, "theme": theme, "time": i.get("time") or "", "title": i.get("title", ""),
                              "place": i.get("place") or "", "budget": euros(i.get("budget_cents", 0)), "notes": i.get("notes") or ""})

    return {"trip": trip, "transport": transport, "scenario": scenario, "menus": menus, "savings": savings,
            "expenses": expenses, "plan": plan_rows, "names": [m["display_name"] for m in members],
            "seats": {str(m.get("slot")): m["display_name"] for m in members}}


# ---------------------------------------------------------------- feuilles
def sheet_epargne(wb, model) -> dict:
    ws = wb.create_sheet("ÉPARGNE")
    trip = model["trip"]
    n = len(model["savings"])
    title(ws, "ÉPARGNE — objectifs individuels", "Cellules jaunes : à saisir. Seules les sommes confirmées comptent comme disponibles ; le reste est calculé.", 13)

    label(ws, 4, 1, "Date du jour")
    calc(ws, 4, 2, "=TODAY()", DATE)
    label(ws, 5, 1, "Date de départ")
    y, m, d = (int(x) for x in f"{trip['year']}-{trip['startMonthDay']}".split("-"))
    inp(ws, 5, 2, dt.date(y, m, d), DATE)
    label(ws, 6, 1, "Jours restants")
    calc(ws, 6, 2, "=MAX(0,B5-B4)", "0")
    label(ws, 7, 1, "Mois restants (calendaires)")
    calc(ws, 7, 2, "=SUM(T11:T34)", NUM2)
    label(ws, 8, 1, "Semaines restantes")
    calc(ws, 8, 2, "=B6/7", NUM1)

    first, last = 11, 10 + n
    tot = last + 1
    header(ws, 10, 1, ["Participant", "Objectif", "Argent disponible (confirmé)", "Économies réalisées (confirmé)", "Prévu (non confirmé)",
                       "Hypothétique (non compté)", "Sommes confirmées", "Reste à économiser", "Épargne / mois", "Épargne / semaine",
                       "Épargne / jour", "Progression", "Statut"])
    for i, s in enumerate(model["savings"]):
        r = first + i
        inp(ws, r, 1, s["name"])
        inp(ws, r, 2, s["goal"], EUR)
        inp(ws, r, 3, s["available"], EUR)
        inp(ws, r, 4, s["saved"], EUR)
        inp(ws, r, 5, s["planned"], EUR)
        inp(ws, r, 6, s["hypo"], EUR)
        calc(ws, r, 7, f"=C{r}+D{r}", EUR)
        calc(ws, r, 8, f"=MAX(0,B{r}-G{r})", EUR, bold=True)
        calc(ws, r, 9, f"=IF($B$7>0,H{r}/$B$7,H{r})", EUR)
        calc(ws, r, 10, f"=IF($B$8>0,H{r}/$B$8,H{r})", EUR)
        calc(ws, r, 11, f"=IF($B$6>0,H{r}/$B$6,H{r})", EUR)
        calc(ws, r, 12, f"=IF(B{r}>0,MIN(1,G{r}/B{r}),0)", PCT)
        calc(ws, r, 13, f'=IF(B{r}=0,"—",IF(G{r}>=B{r},"Atteint",IF(G{r}+E{r}>=B{r},"Couvert si prévu confirmé","À épargner")))')
    label(ws, tot, 1, "TOTAL GROUPE", bold=True)
    for c in range(2, 12):
        L = col(c)
        calc(ws, tot, c, f"=SUM({L}{first}:{L}{last})", EUR)
    calc(ws, tot, 12, f"=IF(B{tot}>0,SUMPRODUCT((G{first}:G{last}>B{first}:B{last})*B{first}:B{last}+(G{first}:G{last}<=B{first}:B{last})*G{first}:G{last})/B{tot},0)", PCT)
    calc(ws, tot, 13, f'=COUNTIF(M{first}:M{last},"Atteint")&" / "&COUNTA(A{first}:A{last})&" à l\'objectif"')
    total_row(ws, tot, 1, 13)

    # Calendrier : fraction de chaque mois restant (même méthode que l'application)
    section(ws, 9, 16, "Calendrier d'épargne (groupe)")
    header(ws, 10, 16, ["Mois", "Début", "Fin", "Jours couverts", "Fraction du mois", "À épargner (groupe)"])
    for i in range(24):
        r = 11 + i
        calc(ws, r, 17, f"=DATE(YEAR($B$4),MONTH($B$4)+{i},1)", DATE)
        calc(ws, r, 16, f"=Q{r}", "mmmm yyyy")
        calc(ws, r, 18, f"=DATE(YEAR(Q{r}),MONTH(Q{r})+1,0)", DATE)
        calc(ws, r, 19, f"=MAX(0,MIN(R{r}+1,$B$5)-MAX(Q{r},$B$4))", "0")
        calc(ws, r, 20, f"=S{r}/DAY(R{r})", NUM3)
        calc(ws, r, 21, f"=IF($B$7>0,$H${tot}*T{r}/$B$7,0)", EUR)

    # Mises en forme conditionnelles et validations
    rng = f"L{first}:L{last}"
    ws.conditional_formatting.add(rng, DataBarRule(start_type="num", start_value=0, end_type="num", end_value=1, color="2251C9"))
    ws.conditional_formatting.add(f"H{first}:H{last}", CellIsRule(operator="greaterThan", formula=["0"], fill=FILL_WARN))
    ws.conditional_formatting.add(f"H{first}:H{last}", CellIsRule(operator="equal", formula=["0"], fill=FILL_OK))
    ws.conditional_formatting.add(f"B{first}:B{last}", FormulaRule(formula=[f"B{first}>DASHBOARD!$B$5"], fill=FILL_BAD))
    ws.conditional_formatting.add(f"M{first}:M{last}", FormulaRule(formula=[f'M{first}="Atteint"'], fill=FILL_OK))
    ws.conditional_formatting.add("S11:U34", FormulaRule(formula=["$S11=0"], font=Font(color="B5B0A5")))
    dv = DataValidation(type="decimal", operator="greaterThanOrEqual", formula1="0", allow_blank=True,
                        error="Montant positif attendu", errorTitle="Montant invalide", showErrorMessage=True)
    ws.add_data_validation(dv)
    dv.add(f"B{first}:F{last}")
    dvd = DataValidation(type="date", operator="greaterThan", formula1="DATE(2024,1,1)", showErrorMessage=True, error="Date invalide")
    ws.add_data_validation(dvd)
    dvd.add("B5")
    ws.auto_filter.ref = f"A10:M{last}"
    ws.freeze_panes = "B11"
    widths(ws, {"A": 26, "B": 14, "C": 16, "D": 16, "E": 15, "F": 15, "G": 15, "H": 15, "I": 14, "J": 14, "K": 13, "L": 12, "M": 24,
                "N": 3, "O": 3, "P": 16, "Q": 12, "R": 12, "S": 10, "T": 10, "U": 16})
    define(wb, "PARTICIPANTS", f"'ÉPARGNE'!$A${first}:$A${last}")
    return {"first": first, "last": last, "tot": tot, "n": n}


def sheet_transport(wb, model, ep) -> dict:
    ws = wb.create_sheet("TRANSPORT")
    t = model["transport"]
    title(ws, "TRANSPORT — voitures personnelles vs avion + location", "Estimations modifiables, prix non garantis. Cellules jaunes : à saisir.", 18)

    section(ws, 3, 1, "Trajet (aller)")
    legs = t["legsKmOneWay"]
    for i, (k, lab) in enumerate([("fr", "France (km)"), ("es", "Espagne (km)"), ("pt", "Portugal (km)")]):
        label(ws, 4 + i, 1, lab)
        inp(ws, 4 + i, 2, legs[k], "0")
    label(ws, 7, 1, "Km sur place / véhicule")
    inp(ws, 7, 2, t["localKmPerVehicle"], "0")
    label(ws, 8, 1, "Distance A/R (km)", bold=True)
    calc(ws, 8, 2, "=2*(B4+B5+B6)", "#,##0", bold=True)

    section(ws, 3, 4, "Prix du carburant (€/L)")
    header(ws, 3, 5, ["Diesel", "Essence"])
    for i, (k, lab) in enumerate([("fr", "France"), ("es", "Espagne"), ("pt", "Portugal")]):
        label(ws, 4 + i, 4, lab)
        inp(ws, 4 + i, 5, t["fuelPrices"][k]["diesel"], NUM3)
        inp(ws, 4 + i, 6, t["fuelPrices"][k]["petrol"], NUM3)

    section(ws, 3, 8, "Options")
    label(ws, 4, 8, "Pleins optimisés en Espagne")
    inp(ws, 4, 9, "Oui" if t.get("fuelStrategy") == "spain" else "Non")
    label(ws, 5, 8, "Répartition des frais")
    inp(ws, 5, 9, "Mutualisé" if t.get("splitMode") == "pooled" else "Par voiture")
    label(ws, 6, 8, "Parkings (groupe)")
    inp(ws, 6, 9, euros(t["parkingCents"]), EUR)
    label(ws, 7, 8, "Frais supplémentaires")
    inp(ws, 7, 9, euros(t.get("extraCents", 0)), EUR)
    label(ws, 8, 8, "Durée trajet aller (h)")
    inp(ws, 8, 9, t.get("carHoursOneWay", 15), NUM1)
    dv_yn = DataValidation(type="list", formula1='"Oui,Non"', allow_blank=False)
    dv_split = DataValidation(type="list", formula1='"Par voiture,Mutualisé"', allow_blank=False)
    ws.add_data_validation(dv_yn)
    ws.add_data_validation(dv_split)
    dv_yn.add("I4")
    dv_split.add("I5")

    vehicles = t["vehicles"]
    vf, vl = 12, 11 + len(vehicles)
    vt = vl + 1
    ah = vt + 11  # en-tête du tableau des passagers (sous la synthèse)
    af, al = ah + 1, ah + ep["n"]
    header(ws, 11, 1, ["Véhicule", "Carburant", "Conso (L/100)", "Réservoir (L)", "Péage FR (aller)", "Péage ES (aller)", "Péage PT (aller)",
                       "Passagers", "Litres France", "Litres Espagne", "Litres Portugal", "Coût France", "Coût Espagne", "Coût Portugal",
                       "Carburant total", "Péages A/R", "Total véhicule", "Par passager"])
    dv_fuel = DataValidation(type="list", formula1='"Diesel,Essence"', allow_blank=False)
    ws.add_data_validation(dv_fuel)
    for i, v in enumerate(vehicles):
        r = vf + i
        inp(ws, r, 1, v["name"])
        inp(ws, r, 2, "Diesel" if v["fuel"] == "diesel" else "Essence")
        dv_fuel.add(f"B{r}")
        inp(ws, r, 3, v["consumptionL100"], NUM1)
        inp(ws, r, 4, v.get("tankL", 80), "0")
        tolls = v.get("tollsOneWayCents", {})
        inp(ws, r, 5, euros(tolls.get("fr", 0)), EUR)
        inp(ws, r, 6, euros(tolls.get("es", 0)), EUR)
        inp(ws, r, 7, euros(tolls.get("pt", 0)), EUR)
        calc(ws, r, 8, f"=COUNTIF($B${af}:$B${al},A{r})", "0")
        calc(ws, r, 9, f'=2*$B$4*C{r}/100-IF($I$4="Oui",MIN($B$4*C{r}/100,D{r}),0)', NUM1)
        calc(ws, r, 10, f'=2*$B$5*C{r}/100+IF($I$4="Oui",MIN($B$6*C{r}/100,D{r})+MIN($B$4*C{r}/100,D{r}),0)', NUM1)
        calc(ws, r, 11, f'=(2*$B$6+$B$7)*C{r}/100-IF($I$4="Oui",MIN($B$6*C{r}/100,D{r}),0)', NUM1)
        calc(ws, r, 12, f'=ROUND(I{r}*IF(B{r}="Diesel",$E$4,$F$4),2)', EUR)
        calc(ws, r, 13, f'=ROUND(J{r}*IF(B{r}="Diesel",$E$5,$F$5),2)', EUR)
        calc(ws, r, 14, f'=ROUND(K{r}*IF(B{r}="Diesel",$E$6,$F$6),2)', EUR)
        calc(ws, r, 15, f"=L{r}+M{r}+N{r}", EUR)
        calc(ws, r, 16, f"=2*(E{r}+F{r}+G{r})", EUR)
        calc(ws, r, 17, f"=O{r}+P{r}", EUR, bold=True)
        calc(ws, r, 18, f"=IF(H{r}>0,Q{r}/H{r},0)", EUR)
    label(ws, vt, 1, "TOTAL", bold=True)
    for c in range(8, 18):
        L = col(c)
        calc(ws, vt, c, f"=SUM({L}{vf}:{L}{vl})", EUR if c >= 12 else NUM1)
    ws.cell(vt, 8).number_format = "0"
    total_row(ws, vt, 1, 18)
    ws.conditional_formatting.add(f"H{vf}:H{vl}", CellIsRule(operator="greaterThan", formula=["7"], fill=FILL_BAD))
    ws.conditional_formatting.add(f"H{vf}:H{vl}", CellIsRule(operator="equal", formula=["0"], fill=FILL_WARN))

    s0 = vt + 2
    section(ws, s0, 1, "Synthèse voitures")
    rows = [("Total carburant", f"=O{vt}"), ("Total péages", f"=P{vt}"), ("Parkings & frais", "=I6+I7"),
            ("Total voitures", f"=B{s0 + 1}+B{s0 + 2}+B{s0 + 3}"), ("Participants", "=DASHBOARD!$B$4"),
            ("Coût / personne", f"=IF(B{s0 + 5}>0,B{s0 + 4}/B{s0 + 5},0)"), ("Personnes placées", f"=H{vt}")]
    for i, (lab, f) in enumerate(rows):
        label(ws, s0 + 1 + i, 1, lab, bold=lab in ("Total voitures", "Coût / personne"))
        calc(ws, s0 + 1 + i, 2, f, "0" if lab in ("Participants", "Personnes placées") else EUR, bold=lab in ("Total voitures", "Coût / personne"))
    car_total, car_pp, placed = f"B{s0 + 4}", f"B{s0 + 6}", f"B{s0 + 7}"

    header(ws, ah, 1, ["Participant", "Véhicule", "Contribution"])
    dv_veh = DataValidation(type="list", formula1=f"$A${vf}:$A${vl}", allow_blank=True)
    ws.add_data_validation(dv_veh)
    vehicle_ids = {v["id"]: v["name"] for v in vehicles}
    assign = t.get("seatAssignmentBySlot", {})
    for i in range(ep["n"]):
        r = af + i
        calc(ws, r, 1, f"='ÉPARGNE'!A{ep['first'] + i}")
        inp(ws, r, 2, vehicle_ids.get(assign.get(str(i + 1)), ""))
        dv_veh.add(f"B{r}")
        calc(ws, r, 3, f'=IF($I$5="Mutualisé",{car_pp},IF(COUNTIF($A${vf}:$A${vl},B{r})=0,0,'
                        f'VLOOKUP(B{r},$A${vf}:$R${vl},18,FALSE)+IF({placed}>0,($I$6+$I$7+SUMIF($H${vf}:$H${vl},0,$Q${vf}:$Q${vl}))/{placed},0)))', EUR)
    at = al + 1
    label(ws, at, 1, "TOTAL", bold=True)
    calc(ws, at, 3, f"=SUM(C{af}:C{al})", EUR)
    total_row(ws, at, 1, 3)
    ws.conditional_formatting.add(f"B{af}:B{al}", FormulaRule(formula=[f'B{af}=""'], fill=FILL_BAD))

    p = t["plane"]
    opt = p["rentalOptions"][p["rentalType"]]
    p0 = 3
    PL, PV, LL, LV = 20, 21, 23, 24  # colonnes T, U, W, X
    section(ws, p0, PL, "Option avion (Paris → Porto)")
    plane_rows = [
        ("Billet A/R / personne", euros(p["ticketCents"]), EUR, True),
        ("Participants", "=DASHBOARD!$B$4", "0", False),
        ("Valises en soute", p["checkedBags"], "0", True),
        ("Prix par valise (A/R)", euros(p["bagPriceCents"]), EUR, True),
        (f"Location ({opt['label']})", euros(p["rentalCents"]), EUR, True),
        ("Véhicules loués", opt["vehicles"], "0", True),
        ("Conso location (L/100)", opt["consumptionL100"], NUM1, True),
        ("Km aéroport ↔ Fafe (A/R)", p["airportKmRoundTrip"], "0", True),
        ("Péages locaux", euros(p["localTollsCents"]), EUR, True),
        ("Parkings", euros(p["parkingCents"]), EUR, True),
        ("Transfert aéroport Paris / pers.", euros(p["airportTransferPerPersonCents"]), EUR, True),
        ("Durée porte à porte (h)", p.get("doorToDoorHours", 7), NUM1, True),
    ]
    for i, (lab, v, fmt, is_input) in enumerate(plane_rows):
        r = p0 + 1 + i
        label(ws, r, PL, lab)
        (inp if is_input else calc)(ws, r, PV, v, fmt)
    r = p0 + 1 + len(plane_rows)
    pr = {k: f"{col(PV)}{p0 + 1 + i}" for i, k in enumerate(["ticket", "n", "bags", "bagp", "rental", "veh", "cons", "airkm", "tolls", "park", "transfer", "hours"])}
    lines = [("Billets", f"={pr['ticket']}*{pr['n']}"), ("Bagages", f"={pr['bags']}*{pr['bagp']}"), ("Location", f"={pr['rental']}"),
             ("Carburant local", f"=ROUND({pr['veh']}*($B$7+{pr['airkm']})*{pr['cons']}/100*$E$6,2)"), ("Péages", f"={pr['tolls']}"),
             ("Parkings", f"={pr['park']}"), ("Transferts aéroport", f"={pr['transfer']}*{pr['n']}")]
    for i, (lab, f) in enumerate(lines):
        label(ws, r + i, LL, lab)
        calc(ws, r + i, LV, f, EUR)
    header(ws, r - 1, LL, ["Poste", "Montant"])
    pt = r + len(lines)
    X = col(LV)
    label(ws, pt, LL, "TOTAL AVION", bold=True)
    calc(ws, pt, LV, f"=SUM({X}{r}:{X}{pt - 1})", EUR, bold=True)
    total_row(ws, pt, LL, LV)
    label(ws, pt + 1, LL, "Avion / personne", bold=True)
    calc(ws, pt + 1, LV, f"=IF({pr['n']}>0,{X}{pt}/{pr['n']},0)", EUR, bold=True)
    plane_pp = f"{X}{pt + 1}"

    widths(ws, {"A": 26, "B": 13, "C": 13, "D": 12, "E": 13, "F": 13, "G": 13, "H": 24, "I": 13, "J": 13, "K": 13, "L": 13,
                "M": 13, "N": 13, "O": 15, "P": 13, "Q": 15, "R": 13, "S": 3, "T": 30, "U": 13, "V": 3, "W": 22, "X": 14})
    ws.freeze_panes = "A3"
    return {"car_total": car_total, "car_pp": car_pp, "plane_pp": plane_pp, "plane_total": f"{X}{pt}", "fuel": f"O{vt}", "tolls": f"P{vt}",
            "car_hours": "I8", "plane_hours": pr["hours"]}


def sheet_depenses(wb, model, ep, categories) -> dict:
    ws = wb.create_sheet("DÉPENSES")
    n = ep["n"]
    rows = 200
    first, last = 5, 4 + rows
    pc1 = 8  # première colonne de parts
    pcl = pc1 + n - 1
    mpp = pcl + 1
    title(ws, "DÉPENSES — qui a payé quoi ?", "Parts : 1 = participe, vide/0 = ne participe pas, 2 = part double… Les dépenses « Personnelle » n'entrent pas dans les soldes.", pcl)

    header(ws, 4, 1, ["Date", "Nom", "Montant", "Payeur", "Catégorie", "Type", "Total parts"])
    for j in range(n):
        c = ws.cell(4, pc1 + j, f"='ÉPARGNE'!A{ep['first'] + j}")
        c.font, c.fill, c.border = F_HEAD, FILL_HEAD, BORDER
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True, text_rotation=0)
    header(ws, 4, mpp, ["Montant / part"])
    ws.row_dimensions[4].height = 42

    dv_amount = DataValidation(type="decimal", operator="greaterThan", formula1="0", allow_blank=True, showErrorMessage=True, error="Montant > 0")
    dv_payer = DataValidation(type="list", formula1="PARTICIPANTS", allow_blank=True)
    dv_cat = DataValidation(type="list", formula1='"' + ",".join([c["label"] for c in categories] + ["Remboursement"]) + '"', allow_blank=True)
    dv_type = DataValidation(type="list", formula1='"Collective,Personnelle"', allow_blank=True)
    dv_w = DataValidation(type="decimal", operator="greaterThanOrEqual", formula1="0", allow_blank=True)
    dv_date = DataValidation(type="date", operator="greaterThan", formula1="DATE(2024,1,1)", allow_blank=True)
    for dv in (dv_amount, dv_payer, dv_cat, dv_type, dv_w, dv_date):
        ws.add_data_validation(dv)
    dv_date.add(f"A{first}:A{last}")
    dv_amount.add(f"C{first}:C{last}")
    dv_payer.add(f"D{first}:D{last}")
    dv_cat.add(f"E{first}:E{last}")
    dv_type.add(f"F{first}:F{last}")
    dv_w.add(f"{col(pc1)}{first}:{col(pcl)}{last}")

    names = model["names"]
    for i in range(rows):
        r = first + i
        e = model["expenses"][i] if i < len(model["expenses"]) else None
        inp(ws, r, 1, dt.date.fromisoformat(e["date"]) if e and e["date"] else None, DATE)
        inp(ws, r, 2, e["title"] if e else None)
        inp(ws, r, 3, e["amount"] if e else None, EUR)
        inp(ws, r, 4, e["payer"] if e else None)
        inp(ws, r, 5, e["category"] if e else None)
        inp(ws, r, 6, e["type"] if e else None)
        calc(ws, r, 7, f'=IF(C{r}="","",SUM({col(pc1)}{r}:{col(pcl)}{r}))', "0.##")
        for j in range(n):
            w = e["weights"].get(names[j]) if e else None
            inp(ws, r, pc1 + j, w, "0.##")
        calc(ws, r, mpp, f'=IF(OR(C{r}="",F{r}<>"Collective"),0,IF(G{r}=0,0,C{r}/G{r}))', "0.0000")
    ws.conditional_formatting.add(f"G{first}:G{last}", FormulaRule(formula=[f'AND($C{first}<>"",$G{first}=0)'], fill=FILL_BAD))

    # Soldes
    b0 = mpp + 2
    bc = {k: col(b0 + i) for i, k in enumerate(["name", "paid", "owed", "bal"])}
    section(ws, 3, b0, "Soldes (dépenses collectives)")
    header(ws, 4, b0, ["Participant", "Payé", "Dû", "Solde"])
    for j in range(n):
        r = first + j
        calc(ws, r, b0, f"='ÉPARGNE'!A{ep['first'] + j}")
        calc(ws, r, b0 + 1, "=" + sumifs(f"$C${first}:$C${last}", (f"$D${first}:$D${last}", f"{bc['name']}{r}"), (f"$F${first}:$F${last}", '"Collective"')), EUR)
        calc(ws, r, b0 + 2, f"=SUMPRODUCT(${col(mpp)}${first}:${col(mpp)}${last},{col(pc1 + j)}${first}:{col(pc1 + j)}${last})", EUR)
        calc(ws, r, b0 + 3, f"=ROUND({bc['paid']}{r}-{bc['owed']}{r},2)", EUR, bold=True)
    bl = first + n - 1
    bt = bl + 1
    label(ws, bt, b0, "Contrôle (doit être 0)", bold=True)
    calc(ws, bt, b0 + 3, f"=ROUND(SUM({bc['bal']}{first}:{bc['bal']}{bl}),2)", EUR, bold=True)
    total_row(ws, bt, b0, b0 + 3)
    ws.conditional_formatting.add(f"{bc['bal']}{first}:{bc['bal']}{bl}", CellIsRule(operator="greaterThan", formula=["0.004"], fill=FILL_OK))
    ws.conditional_formatting.add(f"{bc['bal']}{first}:{bc['bal']}{bl}", CellIsRule(operator="lessThan", formula=["-0.004"], fill=FILL_BAD))

    # Équilibrage automatique : algorithme glouton (plus gros débiteur → plus gros créancier), au plus n−1 virements
    m0 = b0 + 6
    steps = max(1, n - 1)
    section(ws, 3, m0, "Calcul de l'équilibrage (automatique)")
    info_r = bl + 2  # lignes débiteur / créancier / montant par étape
    for k in range(steps + 1):
        cc = col(m0 + k)
        ws.cell(4, m0 + k, f"Étape {k}").font = F_BOLD
        for j in range(n):
            r = first + j
            if k == 0:
                calc(ws, r, m0, f"={bc['bal']}{r}", EUR)
            else:
                pc = col(m0 + k - 1)
                calc(ws, r, m0 + k, f"=ROUND({pc}{r}+IF({j + 1}={cc}${info_r},{cc}${info_r + 2},0)-IF({j + 1}={cc}${info_r + 1},{cc}${info_r + 2},0),2)", EUR)
        if k > 0:
            pc = col(m0 + k - 1)
            prev = f"{pc}${first}:{pc}${bl}"
            calc(ws, info_r, m0 + k, f"=MATCH(MIN({prev}),{prev},0)", "0")
            calc(ws, info_r + 1, m0 + k, f"=MATCH(MAX({prev}),{prev},0)", "0")
            calc(ws, info_r + 2, m0 + k, f"=IF(MIN(-MIN({prev}),MAX({prev}))<0.01,0,ROUND(MIN(-MIN({prev}),MAX({prev})),2))", EUR)
    label(ws, info_r, m0 - 1, "Débiteur n°")
    label(ws, info_r + 1, m0 - 1, "Créancier n°")
    label(ws, info_r + 2, m0 - 1, "Montant")

    r0 = bt + 3
    section(ws, r0 - 1, b0, "Remboursements à effectuer")
    header(ws, r0, b0, ["De", "À", "Montant", "Étape"])
    for k in range(1, steps + 1):
        r = r0 + k
        cc = col(m0 + k)
        names_rng = f"${bc['name']}${first}:${bc['name']}${bl}"
        calc(ws, r, b0, f'=IF({cc}${info_r + 2}>0,INDEX({names_rng},{cc}${info_r}),"")')
        calc(ws, r, b0 + 1, f'=IF({cc}${info_r + 2}>0,INDEX({names_rng},{cc}${info_r + 1}),"")')
        calc(ws, r, b0 + 2, f'=IF({cc}${info_r + 2}>0,{cc}${info_r + 2},"")', EUR, bold=True)
        calc(ws, r, b0 + 3, f'=IF({cc}${info_r + 2}>0,{k},"")', "0")
    rl = r0 + steps
    label(ws, rl + 1, b0, "Nombre de virements", bold=True)
    calc(ws, rl + 1, b0 + 2, f"=COUNTIF({col(b0 + 2)}{r0 + 1}:{col(b0 + 2)}{rl},\">0\")", "0", bold=True)

    # Totaux par catégorie
    c0 = rl + 4
    section(ws, c0 - 1, b0, "Totaux par catégorie")
    header(ws, c0, b0, ["Catégorie", "Total"])
    for i, c in enumerate(categories):
        r = c0 + 1 + i
        calc(ws, r, b0, c["label"])
        calc(ws, r, b0 + 1, "=" + sumifs(f"$C${first}:$C${last}", (f"$E${first}:$E${last}", f"{bc['name']}{r}")), EUR)
    ct = c0 + 1 + len(categories)
    label(ws, ct, b0, "Total dépenses", bold=True)
    calc(ws, ct, b0 + 1, f"=SUM({bc['paid']}{c0 + 1}:{bc['paid']}{ct - 1})", EUR, bold=True)
    total_row(ws, ct, b0, b0 + 1)
    label(ws, ct + 1, b0, "dont collectives")
    calc(ws, ct + 1, b0 + 1, "=" + sumifs(f"$C${first}:$C${last}", (f"$F${first}:$F${last}", '"Collective"'), (f"$E${first}:$E${last}", '"<>Remboursement"')), EUR)
    label(ws, ct + 2, b0, "dont personnelles")
    calc(ws, ct + 2, b0 + 1, "=" + sumifs(f"$C${first}:$C${last}", (f"$F${first}:$F${last}", '"Personnelle"'), (f"$E${first}:$E${last}", '"<>Remboursement"')), EUR)

    ws.auto_filter.ref = f"A4:{col(pcl)}{last}"
    ws.freeze_panes = "C5"
    widths(ws, {"A": 12, "B": 26, "C": 12, "D": 18, "E": 14, "F": 13, "G": 9})
    for j in range(n):
        ws.column_dimensions[col(pc1 + j)].width = 10
    ws.column_dimensions[col(mpp)].width = 11
    for i in range(4):
        ws.column_dimensions[col(b0 + i)].width = 18 if i == 0 else 13
    for k in range(steps + 2):
        ws.column_dimensions[col(m0 - 1 + k)].width = 11
    return {"cat_first": c0 + 1, "cat_last": ct - 1, "cat_label_col": bc["name"], "cat_val_col": bc["paid"], "total": f"{bc['paid']}{ct}",
            "first": first, "last": last}


def sheet_planning(wb, model, ep) -> dict:
    ws = wb.create_sheet("PLANNING & COURSES")
    menus = model["menus"]
    title(ws, "PLANNING & COURSES", "Planning modifiable des jours du séjour, menus pour le groupe et liste de courses calculée.", 9)

    section(ws, 3, 1, "Planning")
    header(ws, 4, 1, ["Jour", "Date", "Thème du jour", "Heure", "Activité", "Lieu", "Budget / pers.", "Notes"])
    r = 5
    for p in model["plan"]:
        calc(ws, r, 1, p["day"], "0")
        calc(ws, r, 2, f"='ÉPARGNE'!$B$5+A{r}-1", "ddd dd/mm")
        inp(ws, r, 3, p["theme"])
        inp(ws, r, 4, p["time"])
        inp(ws, r, 5, p["title"])
        inp(ws, r, 6, p["place"])
        inp(ws, r, 7, p["budget"], EUR)
        inp(ws, r, 8, p["notes"])
        r += 1
    pl = r - 1
    label(ws, r, 6, "Total / pers.", bold=True)
    calc(ws, r, 7, f"=SUM(G5:G{pl})", EUR, bold=True)
    total_row(ws, r, 1, 8)

    m0 = r + 3
    section(ws, m0, 1, "Menus")
    label(ws, m0 + 1, 1, "Personnes")
    inp(ws, m0 + 1, 2, menus.get("people", ep["n"]), "0")
    label(ws, m0 + 2, 1, "Budget courses")
    inp(ws, m0 + 2, 2, euros(menus.get("budgetCents", 0)), EUR)
    persons = f"$B${m0 + 1}"
    types = {t["id"]: t["label"] for t in menus["mealTypes"]}

    rh = m0 + 4
    header(ws, rh, 1, ["Recette", "Type", "Nombre de fois", "Coût par repas", "Coût / pers. / repas", "Coût total"])
    recipes = menus["recipes"]
    rf, rl = rh + 1, rh + len(recipes)
    ih = rl + 9
    inf = ih + 1
    ingredients = [(rc["name"], ing) for rc in recipes for ing in rc.get("ingredients", [])]
    il = ih + len(ingredients) + 30  # lignes libres pour de nouveaux ingrédients
    dv_type = DataValidation(type="list", formula1='"' + ",".join(types.values()) + '"', allow_blank=True)
    ws.add_data_validation(dv_type)
    for i, rc in enumerate(recipes):
        rr = rf + i
        inp(ws, rr, 1, rc["name"])
        inp(ws, rr, 2, types.get(rc["type"], rc["type"]))
        dv_type.add(f"B{rr}")
        inp(ws, rr, 3, rc.get("times", 0), "0")
        calc(ws, rr, 4, "=" + sumifs(f"$F${inf}:$F${il}", (f"$A${inf}:$A${il}", f"A{rr}")), EUR)
        calc(ws, rr, 5, f"=IF({persons}>0,D{rr}/{persons},0)", EUR)
        calc(ws, rr, 6, f"=C{rr}*D{rr}", EUR, bold=True)
    rt = rl + 1
    label(ws, rt, 1, "TOTAL", bold=True)
    calc(ws, rt, 3, f"=SUM(C{rf}:C{rl})", "0")
    calc(ws, rt, 6, f"=SUM(F{rf}:F{rl})", EUR)
    total_row(ws, rt, 1, 6)
    label(ws, rt + 1, 1, "Coût par personne (séjour)")
    calc(ws, rt + 1, 6, f"=IF({persons}>0,F{rt}/{persons},0)", EUR, bold=True)
    label(ws, rt + 2, 1, "Coût moyen par repas")
    calc(ws, rt + 2, 6, f"=IF(C{rt}>0,F{rt}/C{rt},0)", EUR)
    label(ws, rt + 3, 1, "Coût par personne et par repas")
    calc(ws, rt + 3, 6, f"=IF(AND(C{rt}>0,{persons}>0),F{rt}/C{rt}/{persons},0)", EUR)
    label(ws, rt + 4, 1, "Reste sur le budget courses")
    calc(ws, rt + 4, 6, f"=B{m0 + 2}-F{rt}", EUR, bold=True)
    ws.conditional_formatting.add(f"F{rt + 4}", CellIsRule(operator="lessThan", formula=["0"], fill=FILL_BAD))
    ws.conditional_formatting.add(f"F{rt + 4}", CellIsRule(operator="greaterThanOrEqual", formula=["0"], fill=FILL_OK))

    section(ws, ih - 1, 1, "Ingrédients (quantité par personne et par repas)")
    header(ws, ih, 1, ["Recette", "Ingrédient", "Unité", "Qté / pers.", "Prix unitaire", "Coût par repas", "Nombre de fois", "Quantité totale", "Coût total"])
    dv_unit = DataValidation(type="list", formula1='"kg,L,pièce,lot"', allow_blank=True)
    ws.add_data_validation(dv_unit)
    for i in range(il - ih):
        rr = inf + i
        rec, ing = ingredients[i] if i < len(ingredients) else (None, None)
        inp(ws, rr, 1, rec)
        inp(ws, rr, 2, ing["name"] if ing else None)
        inp(ws, rr, 3, ing["unit"] if ing else None)
        dv_unit.add(f"C{rr}")
        inp(ws, rr, 4, ing["qtyPerPerson"] if ing else None, NUM3)
        inp(ws, rr, 5, ing["unitPrice"] if ing else None, EUR)
        calc(ws, rr, 6, f'=IF(A{rr}="",0,ROUND(D{rr}*{persons}*E{rr},2))', EUR)
        calc(ws, rr, 7, f'=IF(A{rr}="",0,IFERROR(VLOOKUP(A{rr},$A${rf}:$C${rl},3,FALSE),0))', "0")
        calc(ws, rr, 8, f'=IF(A{rr}="",0,D{rr}*{persons}*G{rr})', NUM2)
        calc(ws, rr, 9, f"=F{rr}*G{rr}", EUR)

    s0 = 3
    section(ws, s0, 11, "Liste de courses (calculée)")
    header(ws, s0 + 1, 11, ["Ingrédient", "Unité", "Quantité", "Coût estimé"])
    unique = []
    for _, ing in ingredients:
        key = (ing["name"].strip(), ing["unit"])
        if key not in unique:
            unique.append(key)
    for i, (name, unit) in enumerate(unique):
        rr = s0 + 2 + i
        calc(ws, rr, 11, name)
        calc(ws, rr, 12, unit)
        calc(ws, rr, 13, "=" + sumifs(f"$H${inf}:$H${il}", (f"$B${inf}:$B${il}", f"K{rr}"), (f"$C${inf}:$C${il}", f"L{rr}")), NUM2)
        calc(ws, rr, 14, "=" + sumifs(f"$I${inf}:$I${il}", (f"$B${inf}:$B${il}", f"K{rr}"), (f"$C${inf}:$C${il}", f"L{rr}")), EUR)
    st = s0 + 2 + len(unique)
    label(ws, st, 11, "TOTAL", bold=True)
    calc(ws, st, 14, f"=SUM(N{s0 + 2}:N{st - 1})", EUR, bold=True)
    total_row(ws, st, 11, 14)
    label(ws, st + 1, 11, "Contrôle = total menus")
    calc(ws, st + 1, 14, f'=IF(ROUND(N{st}-F{rt},2)=0,"OK","Ingrédient hors liste : voir tableau")')

    widths(ws, {"A": 26, "B": 13, "C": 22, "D": 12, "E": 32, "F": 18, "G": 13, "H": 16, "I": 12, "J": 3, "K": 24, "L": 8, "M": 11, "N": 13})
    ws.freeze_panes = "A5"
    return {"menus_total": f"F{rt}", "budget": f"B{m0 + 2}"}


def sheet_dashboard(wb, model, ep, tr, dep, plan, categories):
    ws = wb["DASHBOARD"]
    trip = model["trip"]
    sc = model["scenario"]
    title(ws, f"FAFE TRIP {trip['year']} — DASHBOARD", "Où en sommes-nous ? Cellules jaunes : hypothèses modifiables. Tout le reste est calculé à partir des autres onglets.", 12)
    tot = ep["tot"]
    tot_r = 17 + len(categories)  # ligne TOTAL du tableau prévu / réel

    section(ws, 3, 1, "Paramètres")
    params = [
        ("Participants", f"=COUNTA('ÉPARGNE'!A{ep['first']}:A{ep['last']})", "0", False),
        ("Budget max / personne", euros(trip["budgetPerPersonCents"]), EUR0, True),
        ("Budget total", "=B4*B5", EUR0, False),
        ("Date de départ", "='ÉPARGNE'!B5", DATE, False),
        ("Jours avant le départ", "='ÉPARGNE'!B6", "0", False),
        ("Réserve imprévus / pers.", euros(sc.get("reservePerPersonCents", 5000)), EUR, True),
    ]
    for i, (lab, v, fmt, is_inp) in enumerate(params):
        label(ws, 4 + i, 1, lab)
        (inp if is_inp else calc)(ws, 4 + i, 2, v, fmt)

    section(ws, 3, 4, "Indicateurs")
    kpis = [
        ("Total confirmé", f"='ÉPARGNE'!G{tot}", EUR),
        ("Total prévu (non confirmé)", f"='ÉPARGNE'!E{tot}", EUR),
        ("Reste à économiser", f"='ÉPARGNE'!H{tot}", EUR),
        ("Progression des économies", f"='ÉPARGNE'!L{tot}", PCT),
        ("Dépenses prévues", f"=B{tot_r}", EUR),
        ("Dépenses réelles", f"=C{tot_r}", EUR),
        ("Reste à vivre (confirmé − réel)", "=E4-E9", EUR),
        ("Marge de sécurité (budget − prévu)", "=B6-E8", EUR),
        ("Marge / personne", "=IF(B4>0,E11/B4,0)", EUR),
    ]
    for i, (lab, f, fmt) in enumerate(kpis):
        r = 4 + i
        label(ws, r, 4, lab)
        c = calc(ws, r, 5, f, fmt)
        c.font, c.fill = F_KPI, FILL_KPI
    ws.conditional_formatting.add("E7", DataBarRule(start_type="num", start_value=0, end_type="num", end_value=1, color="2251C9"))
    ws.conditional_formatting.add("E11", FormulaRule(formula=["E11<$B$9*$B$4"], fill=FILL_BAD))
    ws.conditional_formatting.add("E11", FormulaRule(formula=["E11>=$B$9*$B$4"], fill=FILL_OK))
    ws.conditional_formatting.add("E12", CellIsRule(operator="lessThan", formula=["0"], fill=FILL_BAD))
    ws.conditional_formatting.add("E10", CellIsRule(operator="lessThan", formula=["0"], fill=FILL_BAD))

    section(ws, 3, 7, "Hypothèses sur place (par personne)")
    hyp = [
        ("Courses", euros(sc["groceriesPerPersonCents"]), EUR),
        ("Nombre de restaurants", sc["restaurantsCount"], "0"),
        ("Prix moyen restaurant", euros(sc["restaurantAvgCents"]), EUR),
        ("Nombre de cafés", sc["cafesCount"], "0"),
        ("Prix moyen café", euros(sc["cafeAvgCents"]), EUR),
        ("Déplacements locaux", euros(sc["localTransportPerPersonCents"]), EUR),
        ("Activités", euros(sc["activitiesPerPersonCents"]), EUR),
        ("Sorties", euros(sc["outingsPerPersonCents"]), EUR),
        ("Logement (total groupe)", euros(sc.get("lodgingCents", 0)), EUR),
    ]
    for i, (lab, v, fmt) in enumerate(hyp):
        label(ws, 4 + i, 7, lab)
        inp(ws, 4 + i, 8, v, fmt)
    dv = DataValidation(type="decimal", operator="greaterThanOrEqual", formula1="0", showErrorMessage=True, error="Valeur positive attendue")
    ws.add_data_validation(dv)
    dv.add("H4:H12")
    dv.add("B5")
    dv.add("B9")

    section(ws, 15, 1, "Budget prévu / réel (groupe)")
    header(ws, 16, 1, ["Catégorie", "Prévu", "Réel", "Écart", "% consommé"])
    plan_f = {
        "logement": "=H12",
        "courses": "=H4*$B$4",
        "restaurants": "=(H5*H6+H7*H8)*$B$4",
        "transport": "=TRANSPORT!I6+TRANSPORT!I7+H9*$B$4",
        "essence": f"=TRANSPORT!{tr['fuel']}",
        "peages": f"=TRANSPORT!{tr['tolls']}",
        "activites": "=H10*$B$4",
        "sorties": "=H11*$B$4",
        "autres": 0,
    }
    for i, c in enumerate(categories):
        r = 17 + i
        label(ws, r, 1, c["label"])
        v = plan_f.get(c["id"], 0)
        (inp if c["id"] == "autres" else calc)(ws, r, 2, v, EUR)
        calc(ws, r, 3, "=" + sumifs(f"'DÉPENSES'!$C${dep['first']}:$C${dep['last']}", (f"'DÉPENSES'!$E${dep['first']}:$E${dep['last']}", f"A{r}")), EUR)
        calc(ws, r, 4, f"=C{r}-B{r}", EUR)
        calc(ws, r, 5, f"=IF(B{r}>0,C{r}/B{r},0)", PCT)
    last = 16 + len(categories)
    assert last + 1 == tot_r
    label(ws, tot_r, 1, "TOTAL", bold=True)
    for c in range(2, 5):
        L = col(c)
        calc(ws, tot_r, c, f"=SUM({L}17:{L}{last})", EUR)
    calc(ws, tot_r, 5, f"=IF(B{tot_r}>0,C{tot_r}/B{tot_r},0)", PCT)
    total_row(ws, tot_r, 1, 5)
    ws.conditional_formatting.add(f"C17:C{last}", FormulaRule(formula=["AND(B17>0,C17>B17)"], fill=FILL_BAD))
    ws.conditional_formatting.add(f"E17:E{last}", ColorScaleRule(start_type="num", start_value=0, start_color="D9F2E4",
                                                                 mid_type="num", mid_value=0.8, mid_color="FDEBC8",
                                                                 end_type="num", end_value=1.2, end_color="F4B9B2"))

    section(ws, 27, 1, "Comparateur transport (par personne)")
    header(ws, 28, 1, ["Option", "Coût / pers.", "Reste sur budget", "Durée aller (h)"])
    label(ws, 29, 1, "Voitures personnelles")
    calc(ws, 29, 2, f"=TRANSPORT!{tr['car_pp']}", EUR)
    calc(ws, 29, 3, "=$B$5-B29", EUR)
    calc(ws, 29, 4, f"=TRANSPORT!{tr['car_hours']}", NUM1)
    label(ws, 30, 1, "Avion + location")
    calc(ws, 30, 2, f"=TRANSPORT!{tr['plane_pp']}", EUR)
    calc(ws, 30, 3, "=$B$5-B30", EUR)
    calc(ws, 30, 4, f"=TRANSPORT!{tr['plane_hours']}", NUM1)
    label(ws, 31, 1, "Recommandation", bold=True)
    c = calc(ws, 31, 2, '=IF(OR(B29<=0,B30<=0),"Données incomplètes",IF(ABS(B29-B30)/MIN(B29,B30)<0.05,"Équivalent",IF(B29<B30,"Voitures","Avion")&" (−"&ROUND(ABS(B29-B30),2)&" €/pers.)"))', bold=True)
    ws.merge_cells("B31:D31")
    c.fill = FILL_KPI
    ws.conditional_formatting.add("C29:C30", CellIsRule(operator="lessThan", formula=["0"], fill=FILL_BAD))

    # Graphiques
    ch = BarChart()
    ch.type = "col"
    ch.title = "Budget prévu / réel"
    ch.y_axis.title = "€"
    ch.y_axis.numFmt = '#,##0'
    data = Reference(ws, min_col=2, max_col=3, min_row=16, max_row=last)
    cats = Reference(ws, min_col=1, min_row=17, max_row=last)
    ch.add_data(data, titles_from_data=True)
    ch.set_categories(cats)
    ch.height, ch.width = 8, 16
    ws.add_chart(ch, "G15")

    pie = PieChart()
    pie.title = "Répartition des dépenses réelles"
    pie.add_data(Reference(ws, min_col=3, min_row=16, max_row=last), titles_from_data=True)
    pie.set_categories(Reference(ws, min_col=1, min_row=17, max_row=last))
    pie.dataLabels = DataLabelList()
    pie.dataLabels.showPercent = True
    pie.height, pie.width = 8, 12
    ws.add_chart(pie, "G32")

    epw = wb["ÉPARGNE"]
    prog = BarChart()
    prog.type = "bar"
    prog.grouping = "clustered"
    prog.title = "Progression individuelle (confirmé / objectif)"
    prog.add_data(Reference(epw, min_col=2, min_row=10, max_row=ep["last"]), titles_from_data=True)
    prog.add_data(Reference(epw, min_col=7, min_row=10, max_row=ep["last"]), titles_from_data=True)
    prog.set_categories(Reference(epw, min_col=1, min_row=ep["first"], max_row=ep["last"]))
    prog.height, prog.width = 10, 16
    ws.add_chart(prog, "A33")

    tc = BarChart()
    tc.type = "col"
    tc.title = "Transport : coût par personne"
    tc.add_data(Reference(ws, min_col=2, min_row=28, max_row=30), titles_from_data=True)
    tc.set_categories(Reference(ws, min_col=1, min_row=29, max_row=30))
    tc.height, tc.width = 7, 10
    tc.legend = None
    ws.add_chart(tc, "N15")

    widths(ws, {"A": 30, "B": 16, "C": 15, "D": 34, "E": 18, "F": 3, "G": 26, "H": 13})
    ws.freeze_panes = "A3"


def build_workbook(defaults: dict, export: dict | None) -> Workbook:
    model = build_model(defaults, export)
    categories = defaults["expenseCategories"]
    wb = Workbook()
    wb.active.title = "DASHBOARD"
    ep = sheet_epargne(wb, model)
    tr = sheet_transport(wb, model, ep)
    dep = sheet_depenses(wb, model, ep, categories)
    plan = sheet_planning(wb, model, ep)
    sheet_dashboard(wb, model, ep, tr, dep, plan, categories)
    wb.move_sheet("TRANSPORT", offset=-(wb.sheetnames.index("TRANSPORT") - 1))
    wb.move_sheet("DÉPENSES", offset=-(wb.sheetnames.index("DÉPENSES") - 2))
    wb.move_sheet("PLANNING & COURSES", offset=-(wb.sheetnames.index("PLANNING & COURSES") - 3))
    for ws in wb.worksheets:
        ws.sheet_view.showGridLines = False
        ws.sheet_properties.tabColor = {"DASHBOARD": BLUE, "TRANSPORT": "D9822B", "DÉPENSES": "2F7D5B",
                                        "PLANNING & COURSES": "7A5AC8", "ÉPARGNE": "C2477A"}[ws.title]
    wb.calculation.fullCalcOnLoad = True
    wb.active = 0
    return wb


def main(argv=None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    ap = argparse.ArgumentParser(description="Génère FAFE_TRIP_BUDGET.xlsx")
    ap.add_argument("--from", dest="source", help="Sauvegarde JSON exportée depuis l'application")
    ap.add_argument("--out", default=str(Path(__file__).resolve().parent / "FAFE_TRIP_BUDGET.xlsx"))
    args = ap.parse_args(argv)
    defaults = load_json(DEFAULTS)
    export = None
    if args.source:
        export = load_json(Path(args.source))
        if export.get("app") != "fafe-trip":
            print("Fichier invalide : ce n'est pas une sauvegarde Fafe Trip.", file=sys.stderr)
            return 2
    wb = build_workbook(defaults, export)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    print(f"Classeur généré : {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
