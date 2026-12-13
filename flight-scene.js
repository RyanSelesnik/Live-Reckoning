// Draws one recorded OpenVINS run into a Scene3D view. Used by the hero and the feature study.
// Hover/pin state is shared per run, so a pixel and its 3D landmark light up together.
(() => {
  "use strict";
  const S = window.Scene3D, runs = window.CHASE_DATA, experiment = window.EXPERIMENT_DATA;
  if (!S || !runs || !experiment) return;
  const C = S.colours, start = runs.meta.start;
  const links = {};
  const link = key => links[key] ||= { hover: null, pin: null };

  const truthPaths = {}, estimatePaths = {};
  Object.entries(runs.cases).forEach(([key, frames]) => {
    truthPaths[key] = frames.map(f => f[1].slice(0, 3));
    estimatePaths[key] = frames.map(f => f[2].slice(0, 3));
  });

  // What an ideal accelerometer would feel: recorded acceleration minus gravity, world axes.
  const specificForce = {};
  Object.entries(truthPaths).forEach(([key, path]) => {
    specificForce[key] = path.map((_, j) => {
      const i = Math.max(1, Math.min(path.length - 2, j));
      return [0, 1, 2].map(k => (path[i + 1][k] - 2 * path[i][k] + path[i - 1][k]) / 0.01 + (k === 2 ? 9.81 : 0));
    });
  });

  // Frames and feature sets are both sampled every 0.1 s.
  function sample(key, time) {
    const frames = runs.cases[key], s = Math.max(0, Math.min(frames.length - 1.001, (time - start) * 10));
    const i = Math.floor(s), a = s - i, f = frames[i], g = frames[i + 1];
    const mix = (u, v) => u.map((x, k) => x + (v[k] - x) * a);
    const truth = mix(f[1], g[1]), estimate = mix(f[2], g[2]);
    const featureTimes = experiment.motions[key].featureTimes;
    const n = Math.max(0, Math.min(featureTimes.length - 1, Math.round((time - featureTimes[0]) * 10)));
    return {
      i, n, frame: f, force: mix(specificForce[key][i], specificForce[key][i + 1]),
      truth: { p: truth.slice(0, 3), R: S.quatToRot(truth.slice(3)) },
      estimate: { p: estimate.slice(0, 3), R: S.quatToRot(estimate.slice(3)) },
      features: experiment.motions[key].features[n]
    };
  }
  const gap = now => Math.hypot(...now.truth.p.map((v, k) => v - now.estimate.p[k]));
  const depthOf = (pose, p) => {
    const d = p.map((v, k) => v - pose.p[k]);
    const b = [0, 1, 2].map(j => pose.R[0][j] * d[0] + pose.R[1][j] * d[1] + pose.R[2][j] * d[2]);
    return S.CAM.R[2][0] * b[0] + S.CAM.R[2][1] * b[1] + S.CAM.R[2][2] * b[2] + S.CAM.t[2];
  };
  function activeId(key, now) {
    const l = link(key), has = id => id !== null && now.features.some(f => f[0] === id);
    return has(l.hover) ? l.hover : has(l.pin) ? l.pin : null;
  }

  function draw(view, key, time, { frustum = 5, showEstimate = true, showForce = false } = {}) {
    const now = sample(key, time), { truth, estimate, features, i } = now;
    view.begin(truth.p);
    view.grid({ x: [0, 36, 4], y: [-8, 8, 4] });
    [0, 12, 24, 36].forEach(x => {
      view.line([[x, -8, 0], [x, -8, 4]], { color: C.post, width: 1, dash: [2, 3] });
      view.label([x, -8, 0], `${x} m`, { dy: 13 });
    });
    view.cloud(experiment.landmarks, "rgba(118, 123, 126, 0.3)");

    const full = truthPaths[key];
    view.line(full.map(p => [p[0], p[1], 0]), { color: S.rgba(C.ink, 0.12), width: 1.3 });
    view.line([truth.p, [truth.p[0], truth.p[1], 0]], { color: S.rgba(C.ink, 0.35), dash: [2, 3] });
    view.line([truth.p, ...full.slice(i + 1)], { color: S.rgba(C.ink, 0.32), width: 1.2, dash: [4, 4] });
    const apex = view.frustum(truth, frustum);
    features.forEach(f => view.line([apex, experiment.landmarks[f[0]]], { color: S.rgba(C.teal, 0.2), width: 0.9 }));

    view.line([...full.slice(0, i + 1), truth.p], { color: C.ink, width: 2 });
    if (showEstimate) {
      view.line([...estimatePaths[key].slice(0, i + 1), estimate.p], { color: C.alert, width: 1.9 });
      view.ellipsoid(estimate.p, now.frame[3], now.frame[4], C.alert);
      view.line([truth.p, estimate.p], { color: C.alert, width: 1.2, dash: [2, 2] });
    }
    view.quadrotor(truth);
    if (showForce) {
      const tip = truth.p.map((v, k) => v + now.force[k] * 0.11), down = [truth.p[0], truth.p[1], truth.p[2] - 9.81 * 0.11];
      view.arrow(truth.p, down, S.rgba(C.soft, 0.75), 1.3);
      view.arrow(truth.p, tip, C.plum);
      view.label(tip, `IMU feels ${Math.hypot(...now.force).toFixed(1)} m/s²`, { color: C.plum, dy: -9, halo: true });
      view.label(down, "gravity", { color: C.soft, dy: 15, halo: true });
    }

    view.picks = [];
    const active = activeId(key, now);
    features.forEach(f => {
      const p = experiment.landmarks[f[0]], s = view.dot(p, 3.4, C.soft, "#FFFFFF");
      if (s) view.picks.push({ id: f[0], x: s.x, y: s.y });
    });
    if (active !== null) {
      const p = experiment.landmarks[active], f = features.find(q => q[0] === active);
      view.line([p, [p[0], p[1], 0]], { color: S.rgba(C.amber, 0.5), dash: [3, 3] });
      view.sightline(apex, p, S.bodyToWorld(truth, S.pixelToBody(f[1], f[2], frustum)),
        `landmark ${active} · ${depthOf(truth, p).toFixed(1)} m deep`);
    }
    view.gizmo();
    if (showEstimate) view.hud(`error ${gap(now).toFixed(2)} m`);
  }

  // Connect hover and click on any set of screen-space picks to the run's shared state.
  function bindPicks(key, target, radius = 13) {
    const nearest = q => {
      let best = null, d = radius;
      (q ? target.picks || [] : []).forEach(p => { const e = Math.hypot(p.x - q.x, p.y - q.y); if (e < d) { d = e; best = p.id; } });
      return best;
    };
    target.onHover = q => { link(key).hover = nearest(q); target.canvas.classList.toggle("is-target", link(key).hover !== null); };
    target.onPick = q => { const id = nearest(q), l = link(key); l.pin = id === l.pin ? null : id; };
  }

  const presets = {
    Chase: { azim: -147, elev: 23, dist: 8, follow: true },
    Iso: { azim: -116, elev: 28, dist: 35, target: [17.5, 0, 1.2] },
    Top: { azim: -90, elev: 89.9, dist: 30, target: [17, 0, 3] },
    Side: { azim: -90, elev: 5, dist: 30, target: [17, 0, 4] }
  };
  window.FlightScene = { draw, sample, depthOf, activeId, link, bindPicks, presets };
})();
