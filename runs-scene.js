// Two scenes from the recorded runs: flying into the camera image, and all four paths together.
(() => {
  "use strict";
  const S = window.Scene3D, F = window.FlightScene, K = window.StoryKit, experiment = window.EXPERIMENT_DATA;
  if (!S || !F || !K || !experiment) return;
  const { key, clamp, lerp } = K, C = S.colours, CAM = S.CAM;

  // ---- What the camera sees ----
  const camera = document.querySelector("#camera-view");
  if (camera) {
    const DEPTH = 1.5, TRAIL = 16, SHADE = { straight: "#D3A58C", weave_3d: "#A5C2BB" };
    // Typical image motion: median displacement over one second of every track that lasts that long.
    const moved = Object.fromEntries(Object.keys(SHADE).map((run) => {
      const sets = experiment.motions[run].features.map((set) => new Map(set.map((f) => [f[0], f]))), all = [];
      for (let n = 10; n < sets.length; n++) sets[n].forEach((f, id) => { const g = sets[n - 10].get(id); if (g) all.push(Math.hypot(f[1] - g[1], f[2] - g[2])); });
      all.sort((a, b) => a - b); return [run, all[Math.floor(all.length / 2)]];
    }));
    const most = Math.max(...Object.values(moved));
    camera.querySelectorAll("[data-meter]").forEach((n) => { const v = moved[n.dataset.meter]; n.querySelector("i").style.width = `${v / most * 100}%`; n.querySelector("b").textContent = `${v.toFixed(0)} px`; });

    const track = { inside: key([[0.14, 0], [0.3, 1]]), weave: key([[0.47, 0], [0.56, 1]]), azim: key([[0, -122], [0.14, -128]]) };
    function sensor(stage, run, time, alpha, inside) {
      const { view, ctx } = stage; if (alpha < 0.02) return;
      const now = F.sample(run, time), pose = now.truth, motion = experiment.motions[run];
      const at = clamp((time - motion.featureTimes[0]) * 10, 0, motion.features.length - 1.001), n = Math.floor(at), part = at - n;
      const on = (u, v) => S.bodyToWorld(pose, S.pixelToBody(u, v, DEPTH)), lens = S.bodyToWorld(pose, S.pixelToBody(CAM.cx, CAM.cy, 0));
      const corners = [[0, 0], [CAM.w, 0], [CAM.w, CAM.h], [0, CAM.h]].map(([u, v]) => on(u, v));
      const next = new Map(motion.features[n + 1].map((f) => [f[0], f]));
      const current = motion.features[n].map((f) => { const g = next.get(f[0]); return g ? [f[0], lerp(f[1], g[1], part), lerp(f[2], g[2], part)] : f; });
      K.faded(ctx, alpha, () => {
        // Landmark → pixel: each visible landmark sends one ray through the image to the lens.
        if (inside < 0.98) current.forEach((f) => { view.line([experiment.landmarks[f[0]], on(f[1], f[2])], { color: S.rgba(C.amber, 0.4 * (1 - inside)), width: 1.1 }); view.dot(experiment.landmarks[f[0]], 3.2, S.rgba(C.amber, 1 - inside)); });
        view.fill(corners, S.rgba("#2D3236", 0.9 + 0.1 * inside)); view.line(corners, { color: "#2D3236", width: 1.5, close: true });
      });
      const trails = new Map();
      for (let m = Math.max(0, n - TRAIL); m <= n; m++) motion.features[m].forEach((f) => { const t = trails.get(f[0]) || []; t.push([m, on(f[1], f[2])]); trails.set(f[0], t); });
      current.forEach((f) => {
        const t = trails.get(f[0]) || [], head = on(f[1], f[2]), points = [...t, [n + 1, head]];
        for (let i = 1; i < points.length; i++) if (points[i][0] === points[i - 1][0] + 1) {
          const age = (points[i][0] - n + TRAIL) / (TRAIL + 1);
          K.faded(ctx, alpha * age ** 1.5, () => view.line([points[i - 1][1], points[i][1]], { color: SHADE[run], width: 1 + 3 * age }));
        }
        K.faded(ctx, alpha, () => view.dot(head, 4.5, "#FFFFFF", SHADE[run]));
      });
      if (inside < 0.98) K.faded(ctx, alpha * (1 - inside), () => {
        corners.forEach((q) => view.line([lens, q], { color: S.rgba(C.teal, 0.6), width: 1.2 }));
        current.forEach((f) => view.line([lens, on(f[1], f[2])], { color: S.rgba(C.amber, 0.35), width: 0.9 }));
        stage.drawModel(pose, 1.2, 0, { amount: 0 }, stage.spin);
      });
      return on(CAM.w / 2, CAM.h / 2);
    }
    K.createStage(camera, (stage, p, clock) => {
      stage.spin = K.spinAt(clock);
      const { view } = stage, inside = track.inside(p), weave = track.weave(p);
      const time = K.still ? 19 : 11 + clock / 1000 * 1.3 % 27; // the recording plays on its own
      const look = (run) => { const { truth } = F.sample(run, time); return { p: S.bodyToWorld(truth, S.pixelToBody(CAM.w / 2, CAM.h / 2, DEPTH)), yaw: Math.atan2(truth.R[1][0], truth.R[0][0]) * 180 / Math.PI }; };
      const a = look("straight"), b = look("weave_3d"), centre = a.p.map((v, i) => lerp(v, b.p[i], weave)), yaw = lerp(a.yaw, b.yaw, weave);
      const w = view.canvas.clientWidth, h = view.canvas.clientHeight, focal = Math.min(w * 0.64, h) * 1.15, phone = stage.isPhone();
      const head = CAM.w / CAM.fx * DEPTH * focal / (phone ? w * 0.9 : Math.min(w * 0.54, h * 1.1)); // image fills this many pixels when head-on
      stage.camera({ azim: lerp(track.azim(p), -180 + yaw, inside), elev: lerp(20, 5, inside), dist: lerp(phone ? 10 : 8, head, inside), target: centre.map((v, i) => v + [1.2, 0, 0][i] * (1 - inside)), clock });
      if (inside < 0.98) { const fade = 1 - inside; view.grid({ x: [0, 36, 4], y: [-8, 8, 4] }); view.cloud(experiment.landmarks, `rgba(118, 123, 126, ${0.35 * fade})`); }
      sensor(stage, "straight", time, 1 - weave, inside); sensor(stage, "weave_3d", time, weave, inside);
    });
  }

  // ---- All four recorded paths on one course ----
  const course = document.querySelector("#four-paths");
  if (course) {
    const RUNS = [["straight", "straight", "#5F656A", 0.6712], ["bow", "one bow", "#4D627C", 0.3208], ["weave", "sideways weave", "#4A6D6C", 0.1826], ["weave_3d", "weave + climb", "#75596C", 0.1828]];
    const paths = Object.fromEntries(RUNS.map(([run]) => [run, experiment.motions[run].trajectory]));
    const row = (T, t) => { const s = clamp((t - T[0][0]) * 10, 0, T.length - 1.001), i = Math.floor(s); return T[i].map((v, k) => lerp(v, T[i + 1][k], s - i)).slice(1, 4); };
    function poseOf(T, t) { // thrust direction from the path's own acceleration
      const [a, b, c] = [-0.3, 0, 0.3].map((d) => row(T, clamp(t + d, T[0][0], T[T.length - 1][0]))), acc = b.map((v, k) => (a[k] + c[k] - 2 * v) / 0.09);
      const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); }, cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const z = unit([acc[0], acc[1], acc[2] + 9.81]), y = unit(cross(z, [1, 0, 0])), x = cross(y, z);
      return { p: b, R: [0, 1, 2].map((k) => [x[k], y[k], z[k]]) };
    }
    course.querySelectorAll("[data-meter]").forEach((n) => { const r = RUNS.find((q) => q[0] === n.dataset.meter); n.querySelector("b").textContent = `${r[3].toFixed(2)} m`; n.querySelector("i").style.background = r[2]; });
    const bars = [...course.querySelectorAll("[data-meter] i")], track = {
      azim: key([[0, -150], [0.5, -122], [1, -96]]), elev: key([[0, 20], [0.5, 34], [1, 48]]), dist: key([[0, 17], [0.5, 22], [1, 29]]), follow: key([[0, 1], [0.8, 0]]), bars: key([[0.4, 0], [0.62, 1]])
    };
    K.createStage(course, (stage, p, clock) => {
      const { view, text } = stage, t = K.still ? 30 : 8.4 + clock / 1000 * 3 % 32.5, lead = row(paths.straight, t), follow = track.follow(p);
      stage.camera({ azim: track.azim(p), elev: track.elev(p), dist: track.dist(p) * (stage.isPhone() ? 1.35 : 1), target: [lerp(15, lead[0] - 1, follow), 0, 3], clock });
      view.grid({ x: [0, 32, 4], y: [-8, 8, 4] }); view.cloud(experiment.landmarks, "rgba(118, 123, 126, 0.2)");
      const picked = RUNS.map(([run]) => stage.linked(run)), strongest = Math.max(...picked);
      RUNS.forEach(([run, name, colour], i) => K.faded(view.ctx, 1 - 0.8 * (strongest - picked[i]), () => {
        const T = paths[run], pose = poseOf(T, t);
        view.line(T.map((q) => q.slice(1, 4)), { color: S.rgba(colour, 0.22), width: 1.2 });
        view.line([...T.filter((q) => q[0] < t).map((q) => q.slice(1, 4)), pose.p], { color: colour, width: 2.8 });
        stage.drawModel(pose, 1.8, 0, { amount: 0 }, K.spinAt(clock));
        text(pose.p, name, { color: colour, weight: 600, align: "center", alpha: Math.max(1 - track.bars(p), picked[i]), dy: i % 2 ? 40 : -32 });
      }));
      bars.forEach((bar) => { const r = RUNS.find((q) => q[0] === bar.closest("[data-meter]").dataset.meter); bar.style.width = `${r[3] / 0.6712 * 100 * track.bars(p)}%`; });
    });
  }
})();
