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

  const CAP = 3.2, THICK = 0.07;
  const track = {
    one: key([[0.18, 1], [0.24, 0]]),
    straight: key([[0.22, 0], [0.48, 1]]), weave: key([[0.54, 0], [0.8, 1]]),
    showStraight: key([[0, 1], [0.48, 1], [0.55, 0.22], [0.82, 0.22], [0.9, 1]]),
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
      view.line([now.truth.p, LANDMARK], { color: C.amber, width: 1.8 });
    });
    const a = history[run][Math.max(1, n)], b = history[run][Math.min(count - 1, Math.max(1, n) + 1)], k = n < 1 ? 0 : at - n;
    const sigma = lerp(a.sigma, b.sigma, k), long = Math.min(CAP, sigma);
    const colour = run === "straight" ? C.alert : C.teal, v = a.v;
    const level = Math.hypot(v[0], v[1]), side = [-v[1] / level, v[0] / level, 0];
    const up = [v[1] * side[2] - v[2] * side[1], v[2] * side[0] - v[0] * side[2], v[0] * side[1] - v[1] * side[0]];
    K.faded(ctx, alpha, () => {
      view.ellipsoid(LANDMARK, [long, THICK, THICK], [v[0], side[0], up[0], v[1], side[1], up[1], v[2], side[2], up[2]], colour);
      view.line([-1, 1].map((s) => LANDMARK.map((x, i) => x + s * long * v[i])), { color: colour, width: 3 });
      drawModel(now.truth, 1.5, 0, { amount: 0 }, spin);
    });
    text(now.truth.p, name, { alpha, dy: run === "straight" ? -30 : 42, align: "center", weight: 600 });
    return { sigma, colour };
  }

  K.createStage(story, (stage, p, clock) => {
    const { view, ctx, text } = stage, spin = K.spinAt(clock), one = track.one(p);
    const size = stage.isPhone() ? 1.45 : 1;
    stage.camera({ azim: track.azim(p), elev: track.elev(p), dist: track.dist(p) * size, target: [13.9, 0.9, 3.4], clock });
    view.grid({ x: [4, 28, 2], y: [-6, 8, 2] });
    view.cloud(experiment.landmarks, "rgba(100, 116, 139, 0.22)");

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
      [0.5, 0.75, 1, 1.25].forEach((s) => text(along(s), "here?", { color: "#B45309", alpha: one, dy: 24, align: "center" }));
    }
    K.faded(ctx, 1 - one, () => view.dot(LANDMARK, 5, C.amber, "#FFFFFF"));
    text(LANDMARK, "landmark", { color: "#B45309", alpha: 1 - one, dx: 10, dy: -12, weight: 600 });
    const latest = p < 0.52 ? straight : weave, fade = clamp((p < 0.52 ? track.straight(p) : track.weave(p)) * 12 - 0.6) * clamp((0.84 - p) / 0.04);
    if (latest && latest.sigma < CAP) text(LANDMARK, `distance ±${latest.sigma.toFixed(2)} m`, { color: latest.colour, alpha: fade, dx: 10, dy: 26, weight: 600 });
  });
})();
