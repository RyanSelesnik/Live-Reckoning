#!/usr/bin/env python3
"""Build inertial-data.js from completed OpenVINS runs (the batch behind the reported 72.8%).

Two things come out of seed 00:
  split   the joint 1-sigma uncertainty of forward tilt and forward accelerometer bias, both in
          mm/s^2 of apparent acceleration (tilt times g), as [var_tilt, cov, var_bias] over time
  coast   positions if the camera were switched off at t = 8 s: the IMU signal implied by the true
          motion, with the run's true biases and the configured noise, integrated from the
          estimate the filter held at that moment

Usage: build_inertial_data.py --results <Live-Reckoning-Code>/motion_experiment/results_before/monocular_10
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

RUNS = {"straight": "nominal_cruise", "weave": "lateral_oscillation", "weave_3d": "three_dimensional_oscillation"}
START_S, END_S, G = 8.0, 41.3, 9.81
TILT, ACCEL_BIAS = 1, 12  # pitch error and forward bias in the 15-state covariance
SIGMA_A, SIGMA_G, COAST_HZ = 2.0e-3, 1.6968e-4, 100
DRAWS = 24


def table(path: Path) -> np.ndarray:
    return np.loadtxt(path, comments="#")


def body_to_world(q: np.ndarray) -> np.ndarray:
    """OpenVINS stores the JPL quaternion of world-to-body, so its transpose is the Hamilton rotation."""
    x, y, z, w = q / np.linalg.norm(q)
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def exp_so3(v: np.ndarray) -> np.ndarray:
    angle = np.linalg.norm(v)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K if angle < 1e-9 else np.eye(3) + np.sin(angle) / angle * K + (1 - np.cos(angle)) / angle**2 * K @ K


def split(run: Path) -> list[list[float]]:
    rows = []
    for c in table(run / "cov.txt"):
        if START_S - 1e-6 <= c[0] <= END_S + 1e-6:
            n = int(c[1])
            P = c[2 : 2 + n * n].reshape(n, n)
            a, b = TILT, ACCEL_BIAS
            # The filter's pitch error enters the reading as -g * error, so the cross term flips sign
            # once tilt is expressed as the push it adds: tilt part + bias part = reading.
            rows.append([round(float(v) * 1e6, 2) for v in (P[a, a] * G * G, -P[a, b] * G, P[b, b])])
    return rows


def coast(run: Path) -> dict:
    truth, estimate, covariance = (table(run / f) for f in ("state_gt.txt", "state_est.txt", "cov.txt"))
    pick = lambda rows, t: rows[np.argmin(np.abs(rows[:, 0] - t))]
    rng, dt, held = np.random.default_rng(0), 1 / COAST_HZ, pick(estimate, START_S)
    c = pick(covariance, START_S)
    n = int(c[1])
    P = c[2 : 2 + n * n].reshape(n, n)
    times = np.arange(START_S, END_S + 1e-9, dt)
    column = lambda i: np.interp(times, truth[:, 0], truth[:, i])
    velocity = np.stack([column(i) for i in (8, 9, 10)], 1)
    acceleration = np.gradient(velocity, dt, axis=0)
    quaternion = np.stack([column(i) for i in (1, 2, 3, 4)], 1)
    R_true = np.array([body_to_world(q) for q in quaternion])
    ba_true = np.stack([column(i) for i in (14, 15, 16)], 1)
    bg_true = np.stack([column(i) for i in (11, 12, 13)], 1)
    up = np.array([0, 0, G])

    def integrate(p, v, R, bg, ba, noisy):
        path = []
        for k in range(len(times)):
            if k % (COAST_HZ // 10) == 0:
                path.append([round(float(x), 3) for x in p])
            turn = R_true[k].T @ R_true[min(k + 1, len(times) - 1)]
            rate = np.array([turn[2, 1] - turn[1, 2], turn[0, 2] - turn[2, 0], turn[1, 0] - turn[0, 1]]) / 2 / dt
            gyro = rate + bg_true[k] + noisy * SIGMA_G / np.sqrt(dt) * rng.standard_normal(3)
            accel = R_true[k].T @ (acceleration[k] + up) + ba_true[k] + noisy * SIGMA_A / np.sqrt(dt) * rng.standard_normal(3)
            a = R @ (accel - ba) - up
            p, v, R = p + v * dt + 0.5 * a * dt * dt, v + a * dt, R @ exp_so3((gyro - bg) * dt)
        return path

    start = lambda row: (row[5:8].copy(), row[8:11].copy(), body_to_world(row[1:5]), row[11:14].copy(), row[14:17].copy())
    walk, ba_true = ba_true, np.repeat(ba_true[:1], len(times), 0)  # exact start, constant bias, no noise: must follow the truth
    gyro_walk, bg_true = bg_true, np.repeat(bg_true[:1], len(times), 0)
    check = np.linalg.norm(np.array(integrate(*start(pick(truth, START_S)), 0.0)[-1]) - truth[np.argmin(np.abs(truth[:, 0] - END_S)), 5:8])
    ba_true, bg_true = walk, gyro_walk
    main = integrate(*start(held), 1.0)
    # Other starts the filter considered equally plausible at t = 8 s.
    others = []
    for e in rng.multivariate_normal(np.zeros(n), P, DRAWS):
        p, v, R, bg, ba = start(held)
        others.append(integrate(p + e[3:6], v + e[6:9], R @ exp_so3(e[0:3]), bg + e[9:12], ba + e[12:15], 1.0)[:161:4])
    return {"path": main, "others": others, "check": float(check)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--results", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "inertial-data.js")
    args = parser.parse_args()
    data = {"meta": {"start": START_S, "end": END_S, "source": "OpenVINS seed 00, monocular, 10 landmarks per frame"}}
    data["split"] = {k: split(args.results / m / "seed_00") for k, m in RUNS.items()}
    # Average final forward-bias uncertainty over all 20 paired runs.
    data["bias"] = {}
    for k, m in RUNS.items():
        ends = [split(args.results / m / f"seed_{s:02d}") for s in range(20)]
        data["bias"][k] = [round(float(np.mean([np.sqrt(e[i][2]) for e in ends])), 2) for i in (0, -1)]
        tangled = [np.mean([e[i][1] / np.sqrt(e[i][0] * e[i][2]) for e in ends]) for i in (0, -1)]
        print(k, "bias 1-sigma start/end [mm/s^2]", data["bias"][k], "tilt-bias correlation", np.round(tangled, 3))
    c = coast(args.results / RUNS["straight"] / "seed_00")
    print("integrator check: final error in metres with an exact start and no noise", c.pop("check"))
    data["coast"] = c
    args.output.write_text("window.INERTIAL_DATA=" + json.dumps(data, separators=(",", ":")) + ";\n")
    print(args.output, args.output.stat().st_size)


if __name__ == "__main__":
    main()
