// The short version: five pictures, each a loop that plays on its own, one scroll step apart.
// Pictures 1–3 replay the recorded flights; 4–5 replay the saved plans and their 200 trials.
(() => {
  "use strict";
  const S = window.Scene3D, F = window.FlightScene, K = window.StoryKit;
  const runs = window.CHASE_DATA, experiment = window.EXPERIMENT_DATA, plans = window.OPTIMIZATION_DATA, trials = window.MONTE_CARLO_DATA;
  const section = document.querySelector("#summary");
  if (!S || !F || !K || !runs || !experiment || !plans || !trials || !section) return;
  const { key, clamp, lerp, still } = K, C = S.colours;

  // Which picture is showing: whole numbers at each caption's resting place, blends in between.
  const beat = key([[0.14, 0], [0.31, 1], [0.36, 1], [0.53, 2], [0.58, 2], [0.75, 3], [0.8, 3], [0.97, 4]]);
  const loop = (clock, play, rest) => still ? 1 : clamp((clock % (play + rest)) / play);
  const pulse = (clock, play, rest) => still ? 1 : clamp((clock % (play + rest)) / 250) * clamp((play + rest - clock % (play + rest)) / 250);

  // ---- Recorded flights ----
  const FROM = 8, TO = 41, LANE = 6, BEAD = 35;
  const truth = Object.fromEntries(["straight", "weave_3d"].map((run) => [run, runs.cases[run].map((f) => f[1].slice(0, 3))]));
  const estimate = Object.fromEntries(["straight", "weave_3d"].map((run) => [run, runs.cases[run].map((f) => f[2].slice(0, 3))]));
  const errorOf = (now) => Math.hypot(...now.truth.p.map((v, k) => v - now.estimate.p[k]));

  function flight(stage, run, time, colour, { lane = 0, beads = true, oval = true, guess = false, label = "", below = false, alpha = 1, size = 2.6 }) {
    const { view, ctx, text } = stage, now = F.sample(run, time), { i } = now, shift = ([x, y, z]) => [x, y + lane, z];
    K.faded(ctx, alpha, () => {
      view.line(truth[run].slice(i).map(shift), { color: S.rgba(C.ink, 0.2), width: 1.1, dash: [4, 4] });
      view.line([...truth[run].slice(0, i + 1), now.truth.p].map(shift), { color: C.ink, width: 1.8 });
      if (guess) view.line([...estimate[run].slice(0, i + 1), now.estimate.p].map(shift), { color: colour, width: 1.8, dash: [5, 4] });
      if (beads) for (let n = 0; n <= i; n += BEAD) { const f = runs.cases[run][n]; view.ellipsoid(shift(f[2].slice(0, 3)), f[3], f[4], colour); }
      if (oval) view.ellipsoid(shift(now.estimate.p), now.frame[3], now.frame[4], colour);
    });
    K.faded(ctx, alpha, () => stage.drawModel({ p: shift(now.truth.p), R: now.truth.R }, size, 0, { amount: 0 }, stage.spin));
    if (label) text(shift(now.truth.p), label, { color: colour, weight: 600, align: "center", dy: below ? 46 : -40, alpha });
    return { now, shift };
  }

  // Two moments on the weave that both see one nearby landmark, from angles far apart.
  const look = (() => {
    const at = (t) => F.sample("weave_3d", t), best = { score: 0 };
    for (let t = 12; t < 34; t += 0.5) for (let dt = 1; dt <= 5; dt += 0.5) {
      const A = at(t), B = at(t + dt), seen = new Set((B.features || []).map((f) => f[0]));
      (A.features || []).forEach((f) => {
        const L = experiment.landmarks[f[0]]; if (!L || !seen.has(f[0])) return;
        const u = L.map((v, i) => v - A.truth.p[i]), w = L.map((v, i) => v - B.truth.p[i]), du = Math.hypot(...u), dw = Math.hypot(...w);
        if (du > 7 || dw > 7) return;
        const angle = Math.acos(clamp(u.reduce((s, v, i) => s + v * w[i], 0) / du / dw, -1, 1)), score = angle;
        if (score > best.score) Object.assign(best, { score, t, dt, L, angle });
      });
    }
    return best;
  })();

  // ---- Saved plans and their trials ----
  const ALT = plans.planner.altitude, cases = plans.geometries.centre.cases, landmark = plans.geometries.centre.landmark;
  const cheapest = cases[0], best = cases[cases.length - 1];
  const at = (rows, t) => {
    const s = clamp(t / plans.horizon) * (rows.length - 1), i = Math.min(rows.length - 2, Math.floor(s));
    return rows[i].map((v, k) => lerp(v, rows[i + 1][k], s - i));
  };
  const spatial = (row) => [row[1], row[2], ALT];
  const ring = (p, r) => Array.from({ length: 48 }, (_, n) => [p[0] + r * Math.cos(n / 24 * Math.PI), p[1] + r * Math.sin(n / 24 * Math.PI), p[2]]);
  const spread = (plan, t) => Math.sqrt(at(plan.covariance, t)[1]);
  const poseOf = (plan, t) => {
    const T = plan.trajectory, h = plans.horizon / (T.length - 1), i = clamp(Math.round(t / h), 1, T.length - 2);
    const acc = [1, 2].map((k) => (T[i + 1][k] - 2 * T[i][k] + T[i - 1][k]) / h ** 2), row = at(T, t);
    const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
    const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const z = unit([acc[0], acc[1], 9.81]), y = unit(cross(z, [Math.cos(row[3]), Math.sin(row[3]), 0])), x = cross(y, z);
    return { p: spatial(row), R: [0, 1, 2].map((k) => [x[k], y[k], z[k]]) };
  };
  const saved = 100 * (1 - best.savedMeanCovariance / cheapest.savedMeanCovariance);
  const byBudget = [0, 3].map((e) => trials.cases.find((c) => c.epsilon === e));
  const realError = (c, t) => Math.sqrt(at(c.empiricalMse.map((v) => [v]), t)[0]);
  const predicted = (c, t) => Math.sqrt(at(c.predictedCovariance.map((v) => [v]), t)[0]);

  function plannedFlight(stage, plan, t, colour, { alpha = 1, sight = true, rings = true, size = 1.2, model = 1 }) {
    const { view, ctx } = stage, pose = poseOf(plan, t);
    K.faded(ctx, alpha, () => {
      view.line(plan.trajectory.map(spatial), { color: S.rgba(colour, 0.35), width: 1.3 });
      view.line([...plan.trajectory.filter((r) => r[0] < t).map(spatial), pose.p], { color: colour, width: 2.6 });
      if (rings) for (let s = 0.5; s <= t + 1e-6; s += 0.5) view.line(ring(spatial(at(plan.trajectory, s)), spread(plan, s)), { color: S.rgba(colour, 0.35), width: 1, close: true });
      if (sight) view.line([pose.p, landmark], { color: S.rgba(C.amber, 0.8), width: 1.4 });
    });
    K.faded(ctx, alpha * model, () => stage.drawModel(pose, size, 0, { amount: 0 }, stage.spin));
    return pose;
  }
  function planWorld(stage, alpha) {
    const { view, ctx, text } = stage;
    K.faded(ctx, alpha, () => {
      view.grid({ x: [0, 12, 1], y: [-2, 2, 1] });
      view.dot([0, 0, ALT], 3.6, "#FFFFFF", C.ink); view.dot([10, 0, ALT], 3.6, C.ink);
      view.line([landmark, [landmark[0], landmark[1], 0]], { color: S.rgba(C.amber, 0.5), dash: [2, 3] });
      view.dot(landmark, 5.5, C.amber, "#FFFFFF");
    });
    text(landmark, "landmark", { color: "#86683A", dx: 8, dy: -12, weight: 600, alpha });
    text([0, 0, ALT], "start", { color: C.soft, dy: 20, align: "center", alpha });
    text([10, 0, ALT], "goal", { color: C.soft, dy: 20, align: "center", alpha });
  }

  // Camera for each picture; between two pictures both fade out, so the jump is not seen.
  const views = [
    { azim: -84, elev: 58, dist: 29, target: [15.2, -0.6, 1], phone: { dist: 27, target: [15, 3, 2] } },
    { azim: -80, elev: 68, dist: 3.4, target: null },
    { azim: -100, elev: 62, dist: 11, target: null },
    { azim: -96, elev: 48, dist: 10, target: [5.4, 0, 0.6] },
    { azim: -100, elev: 52, dist: 8, target: [7.6, 0, 0.6] }
  ];

  // Each picture starts its loop when it comes on screen.
  let shown = -1, since = 0;
  K.createStage(section, (stage, p, now) => {
    const { view, text } = stage, phone = stage.isPhone(), b = beat(p), k = Math.round(b);
    if (k !== shown) { shown = k; since = now; }
    const clock = now - since;
    const show = (n) => clamp(1 - Math.abs(b - n) * 2.4);
    stage.spin = K.spinAt(clock);
    const flightTime = (play, rest) => lerp(FROM, TO, loop(clock, play, rest));

    // Weave camera follows the drone, so work out where it is first.
    const weaveNow = F.sample("weave_3d", lerp(14, 30, loop(clock, 9000, 1500))), straightNow = F.sample("straight", flightTime(7500, 2500));
    const mid = look.L ? [0, 1, 2].map((i) => (F.sample("weave_3d", look.t).truth.p[i] + F.sample("weave_3d", look.t + look.dt).truth.p[i] + look.L[i]) / 3) : weaveNow.truth.p;
    const follow = { 1: straightNow.truth.p, 2: mid };
    const pick = (v, n) => ({ ...v, ...(phone && v.phone ? v.phone : {}), target: v.target || follow[n] });
    const a = pick(views[Math.floor(b)], Math.floor(b)), c = pick(views[Math.min(4, Math.ceil(b))], Math.min(4, Math.ceil(b))), m = b - Math.floor(b);
    stage.camera({
      azim: lerp(a.azim, c.azim, m), elev: lerp(a.elev, c.elev, m), clock,
      dist: lerp(a.dist, c.dist, m) * (phone && k > 0 ? 1.35 : 1), target: a.target.map((v, i) => lerp(v, c.target[i], m))
    });

    // 1. The surprise: same estimator, two motions.
    if (show(0) > 0.01) {
      const alpha = show(0) * pulse(clock, 7500, 3200), time = flightTime(7500, 3200), done = loop(clock, 7500, 3200) >= 1;
      view.grid({ x: [0, 36, 4], y: [-8, 8, 4] });
      [["straight", C.alert, "flying straight", LANE, false], ["weave_3d", C.teal, "weaving", 0, true]].forEach(([run, colour, name, lane, below]) => {
        const { now } = flight(stage, run, time, colour, { lane, alpha });
        text(now.truth.p.map((v, i) => v + [0, lane, 0][i]), done ? `${name}: ${errorOf(now).toFixed(2)} m off` : name, { color: colour, weight: 600, align: "center", dy: below ? 46 : -40, alpha });
      });
    }

    // 2. Why straight fails: every reading is a little wrong, and the errors add up.
    if (show(1) > 0.01) {
      const alpha = show(1) * pulse(clock, 7500, 2500);
      view.grid({ x: [0, 36, 4], y: [-8, 8, 4] });
      const { now } = flight(stage, "straight", flightTime(7500, 2500), C.alert, { guess: true, beads: false, oval: false, alpha, size: 0.4 });
      K.faded(stage.ctx, alpha, () => { view.line([now.truth.p, now.estimate.p], { color: C.alert, width: 1.4 }); view.dot(now.estimate.p, 4, C.alert, "#FFFFFF"); });
      text(now.truth.p, "where it is", { color: C.ink, weight: 600, align: "center", dy: -30, alpha });
      text(now.estimate.p, `where it thinks it is: ${errorOf(now).toFixed(2)} m off`, { color: C.alert, weight: 600, align: "right", dx: -14, dy: 34, alpha });
    }

    // 3. Why weaving helps: one sighting gives a line; a second, from the side, crosses it at the landmark.
    if (show(2) > 0.01 && look.L) {
      const alpha = show(2) * pulse(clock, 8000, 2500), u = loop(clock, 8000, 2500), L = look.L;
      const fly = clamp((u - 0.28) / 0.3), A = F.sample("weave_3d", look.t), B = F.sample("weave_3d", look.t + look.dt), now = F.sample("weave_3d", look.t + look.dt * fly);
      const ray = (from, grow, colour, label) => {
        const d = L.map((v, i) => v - from[i]), far = from.map((v, i) => v + d[i] * 2.2), tip = from.map((v, i) => v + d[i] * 2.2 * grow);
        view.line([from, tip], { color: colour, width: 1.6 });
        if (grow > 0.98) view.line([from, far], { color: S.rgba(colour, 0.35), width: 1, dash: [4, 4] });
      };
      view.grid({ x: [0, 36, 4], y: [-8, 8, 4] });
      K.faded(stage.ctx, alpha, () => {
        view.line(truth.weave_3d.slice(Math.round((look.t - runs.meta.start) * 10) - 10, now.i + 1), { color: C.teal, width: 2 });
        ray(A.truth.p, clamp(u / 0.2), C.amber);
        if (u > 0.6) ray(B.truth.p, clamp((u - 0.6) / 0.15), C.amber);
      });
      const found = clamp((u - 0.78) / 0.08);
      K.faded(stage.ctx, alpha * found, () => { view.dot(L, 6, C.amber, "#FFFFFF"); view.line(ring(L, 0.25), { color: C.amber, width: 1.6, close: true }); });
      K.faded(stage.ctx, alpha, () => stage.drawModel(now.truth, 1.2, 0, { amount: 0 }, stage.spin));
      const lineAt = A.truth.p.map((v, i) => v + (L[i] - v) * 1.7);
      text(lineAt, "one look: somewhere on this line", { color: "#86683A", weight: 600, align: "center", dy: -12, alpha: alpha * clamp(u / 0.2) * (1 - clamp((u - 0.56) / 0.05)) });
      text(L, "two looks: only here", { color: "#86683A", weight: 600, align: "center", dy: -24, alpha: alpha * found });
    }

    // 4. So plan for it: the cheapest path, then the planned one with its small detour.
    if (show(3) > 0.01) {
      const alpha = show(3) * pulse(clock, 6500, 2200), t = loop(clock, 6500, 2200) * plans.horizon;
      planWorld(stage, alpha);
      plannedFlight(stage, cheapest, t, C.alert, { alpha: alpha * 0.85, sight: false });
      const pose = plannedFlight(stage, best, t, C.teal, { alpha }), r = spread(best, t), r0 = spread(cheapest, t);
      K.faded(stage.ctx, alpha, () => { view.line(ring(pose.p, r), { color: C.teal, width: 2, close: true }); view.line(ring(poseOf(cheapest, t).p, r0), { color: C.alert, width: 1.6, close: true }); });
      text([pose.p[0], pose.p[1] + Math.max(0.5, r), ALT], "planned", { color: C.teal, weight: 600, align: "center", dy: -12, alpha });
      text([poseOf(cheapest, t).p[0], -Math.max(0.5, r0), ALT], "shortest", { color: C.alert, weight: 600, align: "center", dy: 22, alpha });
    }

    // 5. The proof: 200 simulated flights of each path. Real error at every moment; forecast dashed.
    // On arrival the drones fade, so the small ring is not hidden under its drone.
    if (show(4) > 0.01) {
      const alpha = show(4) * pulse(clock, 5500, 3500), t = loop(clock, 5500, 3500) * plans.horizon, there = clamp((t - plans.horizon + 0.25) / 0.25);
      planWorld(stage, alpha);
      const flown = [[cheapest, byBudget[0], C.alert, "shortest path", 1], [best, byBudget[1], C.teal, "planned path", -1]]
        .map(([plan, trial, colour, name, side]) => ({ pose: plannedFlight(stage, plan, t, colour, { alpha, rings: false, sight: false, size: 0.7, model: 1 - 0.9 * there }), real: realError(trial, t), forecast: predicted(trial, t), colour, name, side }));
      flown.forEach(({ pose, real, forecast, colour, name, side }) => {
        K.faded(stage.ctx, alpha, () => {
          view.fill(ring(pose.p, real), S.rgba(colour, 0.12)); view.line(ring(pose.p, real), { color: colour, width: 2 + there, close: true });
          view.line(ring(pose.p, forecast), { color: S.rgba(colour, 0.75), width: 1.3, dash: [5, 4], close: true });
        });
        text([pose.p[0], pose.p[1] + side * Math.max(0.3, real), ALT], `${name}: ${real.toFixed(2)} m (forecast ${forecast.toFixed(2)})`, { color: colour, weight: 600, align: "center", dy: side > 0 ? -12 : 24, alpha: alpha * there });
      });
    }
    const out = section.querySelector("[data-live=saved]"); if (out) out.textContent = `${saved.toFixed(1)}%`;
  });
})();
