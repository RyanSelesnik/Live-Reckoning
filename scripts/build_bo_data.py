"""Trim the estimation paper's BO-vs-Sobol ablation (BoTorch qLogNEHVI vs Sobol, Mono 250) for Step 08.

Reads only. Usage:
  python3 scripts/build_bo_data.py /path/to/estimation-paper /path/to/matched_mono_250/summary.csv
Writes bo-data.js (window.BO_DATA) next to index.html.
"""
import csv, json, statistics, sys
from pathlib import Path
import numpy as np
from scipy.interpolate import BSpline

paper, bench_csv = Path(sys.argv[1]), Path(sys.argv[2])
d = json.loads((paper / "bo_experiment/results/ablation_bo_vs_sobol/ablation_summary.json").read_text())
T, DEG, N = 33.6, 5, 24
inner = np.linspace(0, T, N - DEG + 1)[1:-1]
knots = np.concatenate([np.zeros(DEG + 1), inner, np.full(DEG + 1, T)])
t = np.linspace(0, T, 121)

def path(ctrl):
    spl = BSpline(knots, np.array(ctrl), DEG)
    p, v = spl(t), spl.derivative(1)(t)
    return {"p": np.round(p, 3).tolist(), "speed": np.round(np.linalg.norm(v, axis=1), 3).tolist()}

def trial(r):
    return {"i": r["trial"], "arm": r["arm"], "ate": round(r["median_ate"] * 100, 2),
            "ja": round(r["costs"]["integrated_accel_sq"], 3), "hv": round(r["hypervolume"], 4),
            "yaw": round(r["costs"]["max_yaw_rate_rads"], 2), **path(r["ctrl_world"])}

bench = {}
with bench_csv.open() as f:
    for row in csv.DictReader(f):
        b = bench.setdefault(row["trajectory"], {"ate": [], "ja": float(row["integrated_accel_sq"])})
        b["ate"].append(float(row["ATE_m"]))
bench = {k: {"ate": round(statistics.median(v["ate"]) * 100, 2), "ja": round(v["ja"], 3)} for k, v in bench.items()}

# BoTorch's guess of error against shaking alone (SingleTaskGP on -log10 error vs log10(effort + 0.1)),
# refit on the first k answers, from the paper's explorable export (gp_data.js). Only guess and ±2σ band.
gp_js = (paper / "explorable/gp_data.js").read_text()
g = json.loads(gp_js[gp_js.index("{"):gp_js.rstrip().rstrip(";").rindex("}") + 1])["bspline"]["gp1d"]
guess = {"u": g["u_grid"], "fits": [{"k": q["k"], "mid": q["ate_med_cm"], "lo": q["ate_lo_cm"], "hi": q["ate_hi_cm"]} for q in g["snapshots"]]}

out = {"guess": guess, "n_init": d["n_init"], "bo": [trial(r) for r in d["bo_trials"]], "sobol": [trial(r) for r in d["sobol_trials"]],
       "bench": bench, "hv": {k: round(d[k], 3) for k in d if k.startswith(("bo_hv", "sobol_hv"))}, "T": T}
dst = Path(__file__).resolve().parent.parent / "bo-data.js"
dst.write_text("window.BO_DATA=" + json.dumps(out, separators=(",", ":")) + ";\n")
print(dst, dst.stat().st_size // 1024, "KiB", list(bench))
