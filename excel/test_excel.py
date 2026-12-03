#!/usr/bin/env python3
"""
Vérifie que le classeur Excel calcule exactement les mêmes résultats que l'application web.

1. `node tests/excel-expected.mjs` produit une sauvegarde de test + les résultats des modules JS.
2. Le classeur est généré à partir de cette sauvegarde.
3. Les formules sont recalculées par le moteur `formulas` puis comparées aux résultats JS.

Usage : python excel/test_excel.py      (nécessite Node.js et `pip install -r excel/requirements-dev.txt`)
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))

import generate_excel  # noqa: E402

TOL = 0.011


def run_node(today: str | None = None) -> dict:
    cmd = ["node", str(ROOT / "tests" / "excel-expected.mjs")] + ([today] if today else [])
    out = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", check=True, cwd=ROOT)
    return json.loads(out.stdout)


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    try:
        import formulas
    except ImportError:
        print("Module 'formulas' manquant : pip install -r excel/requirements-dev.txt", file=sys.stderr)
        return 2

    import datetime as dt
    data = run_node(dt.date.today().isoformat())
    exp = data["expected"]
    tmp = Path(tempfile.mkdtemp())
    fixture = tmp / "export.json"
    fixture.write_text(json.dumps(data["fixture"]), encoding="utf-8")
    out = tmp / "FAFE_TRIP_TEST.xlsx"
    assert generate_excel.main(["--from", str(fixture), "--out", str(out)]) == 0

    model = formulas.ExcelModel().loads(str(out)).finish()
    sol = model.calculate()
    book = f"[{out.name.upper()}]"
    values = {}
    for key, val in sol.items():
        k = key.upper().replace("'", "")
        try:
            v = val.value[0][0]
        except (AttributeError, IndexError, TypeError):
            continue
        values[k] = v

    def cell(sheet: str, ref: str):
        k = f"{book}{sheet}!{ref}".upper()
        if k not in values:
            raise KeyError(k)
        v = values[k]
        return float(v) if isinstance(v, (int, float)) else v

    failures = []

    def check(name, got, want, tol=TOL):
        ok = abs(float(got) - float(want)) <= tol if isinstance(want, (int, float)) else got == want
        print(f"{'OK ' if ok else 'ERR'} {name}: excel={got} attendu={want}")
        if not ok:
            failures.append(name)

    import openpyxl
    wb = openpyxl.load_workbook(out)
    ep = wb["ÉPARGNE"]
    tot = next(r for r in range(11, 80) if ep.cell(r, 1).value == "TOTAL GROUPE")
    check("Épargne : objectif total", cell("ÉPARGNE", f"B{tot}"), exp["savings"]["goal"])
    check("Épargne : confirmé total", cell("ÉPARGNE", f"G{tot}"), exp["savings"]["confirmed"])
    check("Épargne : prévu total", cell("ÉPARGNE", f"E{tot}"), exp["savings"]["planned"])
    check("Épargne : reste à économiser", cell("ÉPARGNE", f"H{tot}"), exp["savings"]["remaining"])
    check("Épargne : progression", cell("ÉPARGNE", f"L{tot}"), exp["savings"]["progress"], 1e-6)
    check("Épargne : jours restants", cell("ÉPARGNE", "B6"), exp["savings"]["days"], 0)
    check("Épargne : mois calendaires", cell("ÉPARGNE", "B7"), exp["savings"]["months"], 1e-9)

    tr = wb["TRANSPORT"]
    vt = next(r for r in range(12, 30) if tr.cell(r, 1).value == "TOTAL")
    check("Transport : carburant", cell("TRANSPORT", f"O{vt}"), exp["car"]["fuel"])
    check("Transport : péages", cell("TRANSPORT", f"P{vt}"), exp["car"]["tolls"])
    syn = next(r for r in range(vt, vt + 12) if tr.cell(r, 1).value == "Total voitures")
    check("Transport : total voitures", cell("TRANSPORT", f"B{syn}"), exp["car"]["total"])
    check("Transport : voiture / pers.", cell("TRANSPORT", f"B{syn + 2}"), exp["car"]["perPerson"])
    ah = next(r for r in range(syn, syn + 15) if tr.cell(r, 1).value == "Participant")
    for i, name in enumerate(exp["car"]["perMember"]):
        if i in (0, 5, 12):
            check(f"Transport : contribution {name}", cell("TRANSPORT", f"C{ah + 1 + i}"), exp["car"]["perMember"][name], 0.02)
    pt = next(r for r in range(3, 40) if tr.cell(r, 23).value == "TOTAL AVION")
    check("Avion : total", cell("TRANSPORT", f"X{pt}"), exp["plane"]["total"])
    check("Avion : par personne", cell("TRANSPORT", f"X{pt + 1}"), exp["plane"]["perPerson"])

    de = wb["DÉPENSES"]
    bcol = next(c for c in range(10, 60) if de.cell(4, c).value == "Participant")
    from openpyxl.utils import get_column_letter as L
    for j, name in enumerate(exp["balances"]):
        check(f"Solde {name}", cell("DÉPENSES", f"{L(bcol + 3)}{5 + j}"), exp["balances"][name])
    n = len(exp["balances"])
    check("Soldes : contrôle = 0", cell("DÉPENSES", f"{L(bcol + 3)}{5 + n}"), 0)
    rh = next(r for r in range(5 + n, 80) if de.cell(r, bcol).value == "De")
    amounts = [cell("DÉPENSES", f"{L(bcol + 2)}{r}") for r in range(rh + 1, rh + n)]
    amounts = [a for a in amounts if isinstance(a, float) and a > 0]
    check("Remboursements : nombre", len(amounts), exp["transfers"]["count"], 0)
    check("Remboursements : somme", sum(amounts), exp["transfers"]["sum"])

    dash = wb["DASHBOARD"]
    cats = {c["id"]: c["label"] for c in generate_excel.load_json(generate_excel.DEFAULTS)["expenseCategories"]}
    tot_r = 17 + len(cats)
    for r in range(17, tot_r):
        lab = dash.cell(r, 1).value
        cid = next(k for k, v in cats.items() if v == lab)
        check(f"Prévu {lab}", cell("DASHBOARD", f"B{r}"), exp["planned"].get(cid, 0))
        check(f"Réel {lab}", cell("DASHBOARD", f"C{r}"), exp["spending"]["byCategory"].get(cid, 0))
    check("Dashboard : dépenses réelles", cell("DASHBOARD", f"C{tot_r}"), exp["spending"]["total"])

    pc = wb["PLANNING & COURSES"]
    mt = next(r for r in range(20, 200) if pc.cell(r, 1).value == "TOTAL")
    check("Menus : total", cell("PLANNING & COURSES", f"F{mt}"), exp["menus"]["total"])
    check("Menus : par personne", cell("PLANNING & COURSES", f"F{mt + 1}"), exp["menus"]["perPerson"])
    shop_tot = next(r for r in range(5, 120) if pc.cell(r, 11).value == "TOTAL")
    check("Liste de courses = total menus", cell("PLANNING & COURSES", f"N{shop_tot}"), exp["menus"]["total"], 0.05)

    errors = [k for k, v in values.items() if isinstance(v, str) and v.startswith("#") and v not in ("#N/A",)]
    real_errors = [k for k in errors if values[k] not in ("#EMPTY",)]
    if real_errors:
        print(f"ERR {len(real_errors)} cellule(s) en erreur, ex. : {real_errors[:5]}")
        failures.append("cellules en erreur")
    print(f"\n{'ÉCHEC' if failures else 'SUCCÈS'} : {len(failures)} écart(s).")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
