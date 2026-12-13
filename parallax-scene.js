// Parallax scene: the same landmark, tracked for the same two seconds by both recorded runs.
// The ellipsoid is the landmark's position uncertainty from its pixels alone, assuming one
// pixel of noise per view and known camera poses. It is computed here from the recorded poses.
(() => {
  "use strict";
  const S = window.Scene3D, F = window.FlightScene, K = window.StoryKit;
  const runs = window.CHASE_DATA, experiment = window.EXPERIMENT_DATA, story = document.querySelector("#viewpoint");
  if (!S || !F || !K || !story) return;
  const { key, clamp, lerp } = K, C = S.colours;
  const START = 17.3, END = 19.4, LANDMARK = experiment.landmarks[1965];
  const first = Math.round((START - runs.meta.start) * 10), count = Math.round((END - START) * 10) + 1;

  // ---- Two-view geometry, accumulated over every camera frame so far. ----
  const times = (A, B) => A.map((row) => B[0].map((_, j) => row.reduce((t, v, k) => t + v * B[k][j], 0)));
  const flip = (A) => A[0].map((_, j) => A.map((row) => row[j]));
  function information(frame) {
    const R = times(S.CAM.R, flip(S.quatToRot(frame[1].slice(3))));
    const d = LANDMARK.map((v, i) => v - frame[1][i]);
    const c = R.map((row, i) => row[0] * d[0] + row[1] * d[1] + row[2] * d[2] + S.CAM.t[i]);
    const J = times([[S.CAM.fx / c[2], 0, -S.CAM.fx * c[0] / c[2] ** 2], [0, S.CAM.fy / c[2], -S.CAM.fy * c[1] / c[2] ** 2]], R);
    return times(flip(J), J);
  }
  function inverse(M) {
    const [[a, b, c], [d, e, f], [g, h, i]] = M;
    const A = e * i - f * h, B = c * h - b * i, D = b * f - c * e, det = a * A + d * B + g * D;
    return [[A, B, D], [f * g - d * i, a * i - c * g, c * d - a * f], [d * h - e * g, b * g - a * h, a * e - b * d]].map((r) => r.map((v) => v / det));
  }
  function longAxis(P) {
    let v = [1, 0, 0], size = 0;
    for (let n = 0; n < 60; n++) {
      const w = P.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
      size = Math.hypot(...w); v = w.map((x) => x / size);
    }
    return { v, sigma: Math.sqrt(size) };
  }
  // history[run][n]: uncertainty after n + 1 views. A single view leaves depth open, so it starts at n = 1.
  const history = Object.fromEntries(["straight", "weave_3d"].map((run) => {
    let sum = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    return [run, Array.from({ length: count }, (_, n) => {
      const extra = information(runs.cases[run][first + n]);
      sum = sum.map((row, i) => row.map((v, j) => v + extra[i][j]));
      return n ? longAxis(inverse(sum)) : null;
    })];
  }));

  const CAP = 3.2, THICK = 0.1; // length is to scale; the true width is under a centimetre, so it is drawn thicker
  // Fixed standard-normal draws: places the landmark could still be. They collapse with the estimate.
  const draws = Array.from({ length: 90 }, (_, i) => {
    const u = (i + 0.5) / 90, v = (i * 0.618034) % 1, r = Math.sqrt(-2 * Math.log(1 - u * 0.97)); return [r * Math.cos(2 * Math.PI * v), r * Math.sin(2 * Math.PI * v)];
  });
  const track = {
    one: key([[0.18, 1], [0.24, 0]]),
    straight: key([[0.2, 0], [0.36, 1]]), weave: key([[0.54, 0], [0.7, 1]]),
    near: key([[0.35, 0], [0.43, 1], [0.49, 1], [0.55, 0], [0.69, 0], [0.78, 1]]),
    showStraight: key([[0, 1], [0.48, 1], [0.54, 0]]),
    showWeave: key([[0.49, 0], [0.55, 1]]),
    azim: key([[0, -78], [0.5, -84], [0.9, -100]]), elev: key([[0, 30], [0.5, 44], [0.85, 56]]),
    dist: key([[0, 14], [0.24, 13], [0.5, 12.5], [0.9, 13]])
  };
  const meters = Object.fromEntries([...story.querySelectorAll("[data-meter]")].map((n) => [n.dataset.meter, { bar: n.querySelector("i"), value: n.querySelector("b") }]));
  Object.entries(meters).forEach(([run, m]) => {
    const { sigma } = history[run][count - 1];
    m.value.textContent = `±${sigma.toFixed(2)} m`; m.bar.style.width = `${sigma / 0.6 * 100}%`;
  });

  function drawRun(stage, run, progress, alpha, spin, name) {
    const { view, ctx, text, drawModel } = stage;
    if (alpha < 0.02) return;
    const at = progress * (count - 1), n = Math.floor(at), frames = runs.cases[run];
    const now = F.sample(run, START + at / 10), path = frames.slice(first - 12, first + count + 12).map((f) => f[1].slice(0, 3));
    K.faded(ctx, alpha, () => {
      view.line(path, { color: S.rgba(C.ink, 0.25), width: 1.1, dash: [4, 4] });
      view.line([...frames.slice(first, first + n + 1).map((f) => f[1].slice(0, 3)), now.truth.p], { color: C.ink, width: 2.2 });
      for (let i = 0; i <= n; i += 2) view.line([frames[first + i][1].slice(0, 3), LANDMARK], { color: S.rgba(C.amber, 0.3), width: 1 });
      view.line([now.truth.p, LANDMARK], { color: C.amber, width: 1.6 + 1.2 * stage.sight });
    });
    const a = history[run][Math.max(1, n)], b = history[run][Math.min(count - 1, Math.max(1, n) + 1)], k = n < 1 ? 0 : at - n;
    const sigma = lerp(a.sigma, b.sigma, k), long = Math.min(CAP, sigma);
    const colour = run === "straight" ? C.alert : C.teal, v = a.v;
    const level = Math.hypot(v[0], v[1]), side = [-v[1] / level, v[0] / level, 0];
    const up = [v[1] * side[2] - v[2] * side[1], v[2] * side[0] - v[0] * side[2], v[0] * side[1] - v[1] * side[0]];
    K.faded(ctx, alpha, () => drawModel(now.truth, 1.5, 0, { amount: 0 }, spin));
    cloud(stage, { v, side, sigma: long, colour, alpha, label: sigma < CAP ? sigma : null });
    text(now.truth.p, name, { alpha, dy: run === "straight" ? -30 : 42, align: "center", weight: 600 });
    return { sigma, colour };
  }

  // Solid 1σ body, soft 2σ halo, the remaining candidate positions, and a dimension line.
  function cloud(stage, { v, side, sigma, colour, alpha, label, ghost = false, lift = 1 }) {
    const { view, ctx, text } = stage;
    const at = (a, b) => LANDMARK.map((x, i) => x + v[i] * a + side[i] * b), thick = Math.min(THICK, Math.max(0.05, sigma * 0.6));
    const ring = (k) => Array.from({ length: 56 }, (_, i) => at(k * sigma * Math.cos(i / 28 * Math.PI), k * thick * Math.sin(i / 28 * Math.PI)));
    K.faded(ctx, alpha, () => {
      if (!ghost) {
        view.fill(ring(2), S.rgba(colour, 0.12)); view.fill(ring(1.5), S.rgba(colour, 0.14)); view.fill(ring(1), S.rgba(colour, 0.34 + 0.12 * stage.spread));
        draws.forEach(([a, b]) => view.dot(at(a * sigma, b * thick), 1.8, S.rgba(colour, 0.75)));
      }
      view.line(ring(1), { color: colour, width: ghost ? 1.6 : 2 + 1.2 * stage.spread, dash: ghost ? [5, 4] : undefined, close: true });
      if (label) {
        const y = -lift * 0.38, ends = [at(-sigma, y), at(sigma, y)];
        view.line(ends, { color: colour, width: 1.6 }); ends.forEach((_, i) => view.line([at(i ? sigma : -sigma, y - 0.06), at(i ? sigma : -sigma, y + 0.06)], { color: colour, width: 1.6 }));
      }
    });
    if (label) text(at(0, -lift * 0.38), `±${label.toFixed(2)} m`, { color: colour, alpha, weight: 700, align: "center", dy: lift < 0 ? -12 : 22 });
  }

  K.createStage(story, (stage, p, clock) => {
    stage.sight = stage.linked("sight", clamp(Math.min(track.straight(p), 1 - track.near(p)) * 4) * (p < 0.5 ? 1 : 0) || clamp(Math.min(track.weave(p), 1 - track.near(p)) * 4));
    stage.spread = stage.linked("spread", track.near(p));
    const { view, ctx, text } = stage, spin = K.spinAt(clock), one = track.one(p);
    const size = stage.isPhone() ? 1.45 : 1;
    const near = track.near(p);
    stage.camera({ azim: lerp(track.azim(p), -84, near), elev: lerp(track.elev(p), 58, near), dist: lerp(track.dist(p) * size, 2.7, near), target: [13.9, 0.9, 3.4].map((v, i) => lerp(v, LANDMARK[i], near)), clock });
    view.grid({ x: [4, 28, 2], y: [-6, 8, 2] });
    view.cloud(experiment.landmarks, "rgba(118, 123, 126, 0.22)");

    const straight = drawRun(stage, "straight", track.straight(p), track.showStraight(p) * (1 - one), spin, "straight");
    const weave = drawRun(stage, "weave_3d", track.weave(p), track.showWeave(p), spin, "weaving");
    if (one > 0.02) {
      const now = F.sample("straight", START), d = LANDMARK.map((v, i) => v - now.truth.p[i]);
      const along = (s) => now.truth.p.map((v, i) => v + d[i] * s);
      K.faded(ctx, one, () => {
        view.line([along(0), along(1.6)], { color: S.rgba(C.amber, 0.22), width: 8 });
        view.line([along(0), along(1.6)], { color: C.amber, width: 1.8 });
        [0.5, 0.75, 1, 1.25].forEach((s) => view.dot(along(s), 6, "#FAF9F6", C.amber));
        stage.drawModel(now.truth, 1.5, 0, { amount: 0 }, spin);
      });
      [0.5, 0.75, 1, 1.25].forEach((s) => text(along(s), "here?", { color: "#86683A", alpha: one, dy: 24, align: "center" }));
    }
    K.faded(ctx, 1 - one, () => view.dot(LANDMARK, 5, C.amber, "#FFFFFF"));
    text(LANDMARK, "landmark", { color: "#86683A", alpha: (1 - one) * (1 - near), dx: 10, dy: -12, weight: 600 });
    // What the straight run was left with, kept as an outline for comparison.
    const kept = clamp((p - 0.53) / 0.03);
    if (kept > 0.02) { const v = history.straight[count - 1].v, l = Math.hypot(v[0], v[1]); cloud(stage, { v, side: [-v[1] / l, v[0] / l, 0], sigma: history.straight[count - 1].sigma, colour: C.alert, alpha: kept * (0.35 + 0.65 * near), label: near > 0.5 ? history.straight[count - 1].sigma : null, ghost: true, lift: -1 }); }
  });
})();
