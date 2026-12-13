// Planner and validation scenes: saved plans flown in 3D. Scroll sets the flight time,
// the motion budget and the landmark. Between saved plans the display blends neighbours.
(() => {
  "use strict";
  const S = window.Scene3D, K = window.StoryKit, data = window.OPTIMIZATION_DATA, trials = window.MONTE_CARLO_DATA;
  if (!S || !K || !data) return;
  const { key, clamp, lerp } = K, C = S.colours, ALTITUDE = data.planner.altitude;

  const mixRows = (a, b, k) => a.map((row, i) => row.map((v, j) => lerp(v, b[i][j], k)));
  const mixPlans = (a, b, k) => k <= 0 ? a : k >= 1 ? b : {
    epsilon: lerp(a.epsilon ?? 0, b.epsilon ?? 0, k), savedMeanCovariance: lerp(a.savedMeanCovariance, b.savedMeanCovariance, k),
    trajectory: mixRows(a.trajectory, b.trajectory, k), covariance: mixRows(a.covariance, b.covariance, k)
  };
  // budget ∈ [0, 1] runs along the saved plans on the same log axis as the trade-off chart.
  const axis = data.geometries.centre.cases.map((c) => Math.log10(1 + 100 * (c.epsilon ?? 0)));
  function planAt(geometry, budget) {
    const cases = data.geometries[geometry].cases, x = budget * axis[axis.length - 1];
    const n = axis.findIndex((v) => v >= x - 1e-9);
    return n <= 0 ? cases[0] : mixPlans(cases[n - 1], cases[n], (x - axis[n - 1]) / (axis[n] - axis[n - 1]));
  }
  const budgetOf = (epsilon) => Math.log10(1 + 100 * epsilon) / axis[axis.length - 1];
  const at = (rows, t) => {
    const s = clamp(t / data.horizon) * (rows.length - 1), i = Math.min(rows.length - 2, Math.floor(s));
    return rows[i].map((v, k) => lerp(v, rows[i + 1][k], s - i));
  };
  const spatial = (row) => [row[1], row[2], ALTITUDE];
  // Attitude from the flat outputs: thrust balances gravity plus planar acceleration.
  function poseAt(plan, t) {
    const T = plan.trajectory, h = data.horizon / (T.length - 1), i = clamp(Math.round(t / h), 1, T.length - 2);
    const acc = [1, 2].map((k) => (T[i + 1][k] - 2 * T[i][k] + T[i - 1][k]) / h ** 2), row = at(T, t);
    const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
    const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const z = unit([acc[0], acc[1], 9.81]), y = unit(cross(z, [Math.cos(row[3]), Math.sin(row[3]), 0])), x = cross(y, z);
    return { p: spatial(row), R: [0, 1, 2].map((k) => [x[k], y[k], z[k]]) };
  }
  const ring = (p, r) => Array.from({ length: 48 }, (_, n) => [p[0] + r * Math.cos(n / 24 * Math.PI), p[1] + r * Math.sin(n / 24 * Math.PI), p[2]]);
  const spread = (plan, t) => Math.sqrt(at(plan.covariance, t)[1]);

  function drawWorld(stage, landmark) {
    const { view, text } = stage;
    view.grid({ x: [0, 12, 1], y: [-2, 2, 1] });
    [0, 5, 10].forEach((x) => text([x, -2, 0], `${x} m`, { color: C.faint, dy: 18, align: "center" }));
    view.line([landmark, [landmark[0], landmark[1], 0]], { color: S.rgba(C.amber, 0.5), dash: [2, 3] });
    view.line([[10, 0, ALTITUDE], [10, 0, 0]], { color: S.rgba(C.ink, 0.35), dash: [2, 3] });
    view.dot([10, 0, ALTITUDE], 3.6, C.ink); view.dot([0, 0, ALTITUDE], 3.6, "#FFFFFF", C.ink);
  }
  function drawFlight(stage, plan, t, landmark, spin, sight = 1) {
    const { view, ctx } = stage, pose = poseAt(plan, t), points = plan.trajectory.map(spatial);
    view.line(points.map((q) => [q[0], q[1], 0]), { color: S.rgba(C.ink, 0.13), width: 1.4 });
    for (let s = 0; s < t; s += 0.5) view.line([spatial(at(plan.trajectory, s)), landmark], { color: S.rgba(C.amber, 0.28 * sight), width: 1 });
    view.line(points, { color: S.rgba(C.teal, 0.45), width: 1.3 });
    view.line([...plan.trajectory.filter((r) => r[0] < t).map(spatial), pose.p], { color: C.teal, width: 2.8 });
    K.faded(ctx, sight, () => { view.line([pose.p, landmark], { color: C.amber, width: 1.8 }); });
    view.dot(landmark, 5.5, C.amber, "#FFFFFF");
    stage.drawModel(pose, 1.25, 0, { amount: 0 }, spin);
    return pose;
  }

  // ---- Planner ----
  const planner = document.querySelector("#experiment");
  if (planner) {
    const left = data.geometries.image_left.landmark, centre = data.geometries.centre.landmark, cheapest = data.geometries.centre.cases[0];
    const out = Object.fromEntries([...planner.querySelectorAll("[data-live]")].map((n) => [n.dataset.live, n]));
    const track = {
      time: key([[0.03, 0], [0.24, 5], [0.54, 5], [0.6, 0], [0.8, 5]]),
      budget: key([[0.28, 0], [0.52, 1]]), side: key([[0.83, 0], [0.92, 1]]), old: key([[0.28, 0], [0.34, 1], [0.56, 1], [0.6, 0]]),
      azim: key([[0, -128], [0.25, -104], [0.52, -90], [0.62, -120], [0.82, -100], [0.95, -90]]),
      elev: key([[0, 22], [0.25, 34], [0.5, 62], [0.62, 24], [0.82, 40], [0.95, 62]]),
      dist: key([[0, 11], [0.25, 12.5], [0.52, 13], [0.62, 11.5], [0.82, 13]])
    };
    K.createStage(planner, (stage, p, clock) => {
      const { view, text } = stage, t = track.time(p), budget = track.budget(p), side = track.side(p), old = track.old(p);
      const plan = mixPlans(planAt("centre", budget), planAt("image_left", budget), side);
      const landmark = centre.map((v, i) => lerp(v, left[i], side)), follow = poseAt(plan, t).p[0];
      stage.camera({ azim: track.azim(p), elev: track.elev(p), dist: track.dist(p) * (stage.isPhone() ? 1.4 : 1), target: [lerp(stage.isPhone() ? 5.6 : 4.4, follow, 0.1), 0, 0.6], clock });
      drawWorld(stage, landmark);
      // Uncertainty at true scale, every half second: radius is the square root of Pxx + Pyy.
      for (let s = 0.5; s <= t + 1e-6; s += 0.5) {
        const q = spatial(at(plan.trajectory, s)), r = ring(q, spread(plan, s));
        view.fill(r, S.rgba(C.teal, 0.05)); view.line(r, { color: S.rgba(C.teal, 0.35), width: 1, close: true });
      }
      if (old > 0.02) view.line(ring([10, 0, ALTITUDE], spread(cheapest, 5)), { color: S.rgba(C.soft, 0.8 * old), width: 1.4, dash: [4, 4], close: true });
      const pose = drawFlight(stage, plan, t, landmark, K.spinAt(clock)), radius = spread(plan, t), now = ring(pose.p, radius);
      view.fill(now, S.rgba(C.teal, 0.14)); view.line(now, { color: C.teal, width: 1.8, close: true });
      text(landmark, "landmark", { color: "#86683A", dx: 8, dy: -12, weight: 600 });
      text([pose.p[0], pose.p[1] - Math.max(0.42, radius), ALTITUDE], `${radius.toFixed(2)} m uncertainty`, { color: C.teal, dy: 20, align: "center", weight: 600 });
      if (old > 0.02) text([10, spread(cheapest, 5), ALTITUDE], `cheapest path: ${spread(cheapest, 5).toFixed(2)} m`, { color: C.soft, alpha: old, dy: -10, align: "center" });
      if (out.epsilon) out.epsilon.textContent = `ε = ${(planAt("centre", budget).epsilon ?? 0).toFixed(2)}`;
      if (out.reduction) out.reduction.textContent = `${(100 * (1 - planAt("centre", budget).savedMeanCovariance / cheapest.savedMeanCovariance)).toFixed(1)}%`;
    });
  }

  // ---- Validation: predicted spread against the realised error of the simulated trials. ----
  const validation = document.querySelector("#results");
  if (validation && trials) {
    const landmark = data.geometries.centre.landmark, byBudget = [0, 0.1, 3].map((e) => trials.cases.find((c) => c.epsilon === e));
    const error = (c, t) => Math.sqrt(at(c.empiricalMse.map((v) => [v]), t)[0]);
    const track = {
      time: key([[0.03, 0], [0.3, 5]]), small: key([[0.36, 0], [0.5, 1]]), large: key([[0.66, 0], [0.8, 1]]),
      azim: key([[0, -122], [0.3, -104], [0.5, -92], [0.8, -100]]), elev: key([[0, 24], [0.3, 46], [0.5, 60], [0.8, 52]]),
      dist: key([[0, 9], [0.3, 8], [0.5, 5.6], [0.8, 5]]), close: key([[0.1, 0], [0.42, 1]])
    };
    K.createStage(validation, (stage, p, clock) => {
      const { view, text } = stage, t = track.time(p), small = track.small(p), large = track.large(p);
      const budget = lerp(lerp(0, budgetOf(0.1), small), 1, large), plan = planAt("centre", budget), close = track.close(p);
      stage.camera({ azim: track.azim(p), elev: track.elev(p), dist: track.dist(p) * (stage.isPhone() ? 1.45 : 1), target: [lerp(5.6, 9.6, close), 0, lerp(0.6, 0.9, close)], clock });
      drawWorld(stage, landmark);
      // Between the evaluated budgets these rings only animate the change; they are labelled when at rest.
      const actualAt = (s) => lerp(lerp(error(byBudget[0], s), error(byBudget[1], s), small), error(byBudget[2], s), large);
      const predictedAt = (s) => Math.sqrt(lerp(lerp(at(byBudget[0].predictedCovariance.map((v) => [v]), s)[0], at(byBudget[1].predictedCovariance.map((v) => [v]), s)[0], small), at(byBudget[2].predictedCovariance.map((v) => [v]), s)[0], large));
      for (let s = 0.5; s < t - 0.2; s += 0.5) {
        const q = spatial(at(plan.trajectory, s));
        view.line(ring(q, actualAt(s)), { color: S.rgba(C.alert, 0.28), width: 1, close: true });
        view.line(ring(q, predictedAt(s)), { color: S.rgba(C.teal, 0.35), width: 1, dash: [4, 4], close: true });
      }
      const pose = drawFlight(stage, plan, t, landmark, K.spinAt(clock), 0.7), actual = actualAt(t), predicted = predictedAt(t);
      const real = ring(pose.p, actual);
      view.fill(real, S.rgba(C.alert, 0.12)); view.line(real, { color: C.alert, width: 2, close: true });
      view.line(ring(pose.p, predicted), { color: C.teal, width: 2, dash: [6, 4], close: true });
      const rest = [small, large].every((v) => v < 0.02 || v > 0.98) ? 1 : 0.25;
      text([pose.p[0], pose.p[1] + Math.max(0.42, actual, predicted), ALTITUDE], `predicted ${predicted.toFixed(2)} m`, { color: C.teal, alpha: rest, dy: -12, align: "center", weight: 600 });
      text([pose.p[0], pose.p[1] - Math.max(0.42, actual, predicted), ALTITUDE], `200 trials ${actual.toFixed(2)} m`, { color: C.alert, alpha: rest, dy: 22, align: "center", weight: 600 });
      text(landmark, "landmark", { color: "#86683A", dx: 8, dy: -12, weight: 600 });
    });
  }
})();
