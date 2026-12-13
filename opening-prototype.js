// Prototype opening: one pinned 3D scene driven by scroll.
// World → quadrotor → exploded sensors → straight and weaving runs compared.
(() => {
  "use strict";
  const S = window.Scene3D, F = window.FlightScene, runs = window.CHASE_DATA, experiment = window.EXPERIMENT_DATA;
  const story = document.querySelector("#opening"), canvas = document.querySelector("#opening-canvas");
  if (!S || !F || !story || !canvas) return;
  const C = S.colours, RUN = "weave_3d", HOLD_TIME = 20.2, LANDMARK = 1966;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const smooth = (v) => v * v * (3 - 2 * v);
  const lerp = (a, b, k) => a + (b - a) * k;
  const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);

  // Value of a keyframed quantity at scroll position p.
  const key = (frames) => (p) => {
    const n = frames.findIndex((f) => f[0] > p);
    if (n === 0) return frames[0][1];
    if (n < 0) return frames[frames.length - 1][1];
    const [p0, v0] = frames[n - 1], [p1, v1] = frames[n];
    return lerp(v0, v1, smooth((p - p0) / (p1 - p0)));
  };
  const track = {
    time: key([[0, 14], [0.3, HOLD_TIME], [0.76, HOLD_TIME], [0.97, 38.4]]),
    azim: key([[0, -116], [0.3, -58], [0.48, -52], [0.62, -62], [0.74, -70], [0.86, -112]]),
    elev: key([[0, 28], [0.3, 24], [0.46, 22], [0.74, 20], [0.86, 34]]),
    logDist: key([[0, Math.log(34)], [0.06, Math.log(32)], [0.3, Math.log(1.75)], [0.44, Math.log(1.7)], [0.58, Math.log(1.6)], [0.67, Math.log(1.9)], [0.74, Math.log(2)], [0.87, Math.log(12)]]),
    onDrone: key([[0.03, 0], [0.24, 1]]),
    compare: key([[0.75, 0], [0.86, 1]]),
    explode: key([[0.3, 0], [0.42, 1], [0.73, 1], [0.8, 0]]),
    names: key([[0.36, 0], [0.42, 1], [0.46, 1], [0.49, 0]]),
    imu: key([[0.46, 0], [0.5, 1], [0.58, 1], [0.61, 0]]),
    camera: key([[0.58, 0], [0.63, 1], [0.71, 1], [0.75, 0]]),
    modelScale: key([[0, 2.6], [0.28, 1], [0.76, 1], [0.88, 1.9]])
  };

  // ---- Rig: scroll sets the camera; dragging adds an offset that scrolling undoes. ----
  const user = { azim: 0, elev: 0 };
  const rig = {
    presets: {}, initial: null, listeners: new Set(), views: [1], tour: false, followMix: 0,
    azim: 0, elev: 0, dist: 1, target: [0, 0, 0], pan: [0, 0, 0],
    orbit: (dx, dy) => { user.azim -= dx * 0.0075; user.elev = clamp(user.elev + dy * 0.0065, -0.5, 1); },
    zoom() {}, shift() {}, select() {}, setTour() {}
  };
  // The scene never captures the wheel: here the wheel is the story control.
  canvas.addEventListener("wheel", (e) => e.stopImmediatePropagation());
  const view = S.createView(canvas, rig);

  // ---- Illustrative quadrotor built from convex solids, in body axes (metres). ----
  const solid = (faces, colour, centre) => ({ colour, faces: faces.map((f) => {
    const u = add(f[1], f[0], -1), v = add(f[2], f[0], -1);
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const size = Math.hypot(...n) || 1, mid = f.reduce((a, q) => add(a, q, 1 / f.length), [0, 0, 0]);
    n = n.map((x) => x / size);
    if (n.reduce((t, x, i) => t + x * (mid[i] - centre[i]), 0) < 0) { n = n.map((x) => -x); f = [...f].reverse(); }
    return { points: f, normal: n, mid };
  }) });
  const extrude = (ring, shift, colour) => {
    const far = ring.map((q) => add(q, shift));
    const centre = [...ring, ...far].reduce((a, q) => add(a, q, 0.5 / ring.length), [0, 0, 0]);
    return solid([ring, far, ...ring.map((q, i) => { const j = (i + 1) % ring.length; return [q, ring[j], far[j], far[i]]; })], colour, centre);
  };
  const box = ([x, y, z], [l, w, h], colour, yaw = 0) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return extrude([[-l, -w], [l, -w], [l, w], [-l, w]].map(([a, b]) => [x + (a * c - b * s) / 2, y + (a * s + b * c) / 2, z - h / 2]), [0, 0, h], colour);
  };
  const disc = ([x, y, z], r, h, colour, n = 16, turn = 0) =>
    extrude(Array.from({ length: n }, (_, i) => [x + r * Math.cos(turn + i / n * 2 * Math.PI), y + r * Math.sin(turn + i / n * 2 * Math.PI), z]), [0, 0, h], colour);
  const barrel = ([x, y, z], r, l, colour, n = 14) =>
    extrude(Array.from({ length: n }, (_, i) => [x, y + r * Math.cos(i / n * 2 * Math.PI), z + r * Math.sin(i / n * 2 * Math.PI)]), [l, 0, 0], colour);

  const PAPER = "#ECE6D9", SHADE = "#CFC8B8", METAL = "#7C8797", DARK = "#39465A";
  const REACH = 0.21, corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, y]) => [x * REACH, y * REACH, 0]);
  const arm = (c) => box([c[0] * 0.58, c[1] * 0.58, 0], [0.25, 0.026, 0.016], PAPER, Math.atan2(c[1], c[0]));
  // Parts are painted bottom to top; `away` is the exploded offset, `name` sits at `at`.
  const parts = [
    { id: "battery", away: [0, 0, -0.26], at: [0, -0.05, -0.04], name: "battery", side: 1, solids: [box([0, 0, -0.035], [0.15, 0.07, 0.036], DARK), box([0.04, 0, -0.035], [0.02, 0.074, 0.04], SHADE)] },
    { id: "frame", away: [0, 0, 0], at: [-REACH, -REACH, 0], name: "frame", side: -1, solids: [...corners.map(arm), disc([0, 0, -0.01], 0.095, 0.014, PAPER, 8, Math.PI / 8)] },
    { id: "motors", away: [0, 0, 0.08], spread: 0.35, solids: corners.map((c) => ({ ...disc([c[0], c[1], 0.01], 0.021, 0.034, METAL, 12), corner: c })) },
    { id: "camera", away: [0.24, 0, 0.02], at: [0.12, 0, 0.04], name: "camera", side: 1, solids: [box([0.105, 0, 0.018], [0.03, 0.05, 0.042], C.teal), barrel([0.12, 0, 0.018], 0.015, 0.022, DARK)] },
    { id: "imu", away: [0, 0, 0.17], at: [0, -0.025, 0.02], name: "IMU", side: 1, solids: [box([0, 0, 0.018], [0.052, 0.052, 0.016], C.plum), box([0, 0, 0.028], [0.022, 0.022, 0.005], "#E9D8E3")] },
    { id: "computer", away: [0, 0, 0.33], at: [0, -0.05, 0.05], name: "computer: runs the estimator", side: 1, solids: [box([0, 0, 0.042], [0.115, 0.085, 0.007], "#B9CBBE"), box([0.01, 0, 0.05], [0.034, 0.034, 0.008], DARK), box([-0.036, 0.018, 0.048], [0.018, 0.026, 0.006], METAL)] },
    { id: "cover", away: [0, 0, 0.5], at: [-0.06, 0.06, 0.07], name: "top plate", side: -1, solids: [disc([0, 0, 0.064], 0.085, 0.008, PAPER, 8, Math.PI / 8)] },
    { id: "props", away: [0, 0, 0.17], spread: 0.35, at: [REACH * 1.35, -REACH * 1.35 - 0.07, 0.05], name: "rotors", side: 1, solids: [] }
  ];
  const ctx = view.ctx;
  const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const PAGE = channels("#FAF9F6"), LIGHT = [-0.35, -0.5, 0.79];
  const tone = (hex, light, fade) => `rgb(${channels(hex).map((v, i) => Math.round(lerp(lerp(v * light, 255, light > 1 ? 0.12 : 0), PAGE[i], fade))).join(",")})`;
  const turn = (R, b) => R.map((row) => row[0] * b[0] + row[1] * b[1] + row[2] * b[2]);

  function drawModel(pose, scale, explode, focus, spin) {
    const at = (b) => S.bodyToWorld(pose, b.map((v) => v * scale));
    const eyeward = [Math.cos(rig.elev) * Math.cos(rig.azim), Math.cos(rig.elev) * Math.sin(rig.azim), Math.sin(rig.elev)];
    const eye = add(rig.target.map((v, i) => v + rig.pan[i]), eyeward, rig.dist);
    const px = view.scaleAt(pose.p) * scale;
    const fadeOf = (id) => focus.amount * (focus.id === id ? 0 : 0.72);

    if (explode > 0.02) {
      view.line([at([0, 0, -0.26 * explode - 0.03]), at([0, 0, 0.5 * explode + 0.06])], { color: S.rgba(C.ink, 0.3 * explode), dash: [2, 4] });
      view.line([at([0.06, 0, 0.018]), at([0.1 + 0.24 * explode, 0, 0.018 + 0.02 * explode])], { color: S.rgba(C.ink, 0.35 * explode), dash: [2, 4] });
      corners.forEach((c) => view.line([at(c), at([c[0] * (1 + 0.35 * explode), c[1] * (1 + 0.35 * explode), 0.17 * explode + 0.05])], { color: S.rgba(C.ink, 0.3 * explode), dash: [2, 4] }));
    }
    parts.forEach((part) => {
      const lift = part.away.map((v) => v * explode), fade = fadeOf(part.id);
      part.solids
        .map((s) => ({ s, far: Math.hypot(...add(at(add(add(s.faces[0].mid, lift), s.corner || [0, 0, 0], (part.spread || 0) * explode)), eye, -1)) }))
        .sort((a, b) => b.far - a.far)
        .forEach(({ s }) => s.faces.forEach((f) => {
          const off = s.corner ? add(lift, s.corner, part.spread * explode) : lift;
          const n = turn(pose.R, f.normal), mid = at(add(f.mid, off));
          if (n.reduce((t, v, i) => t + v * (eye[i] - mid[i]), 0) <= 0) return;
          const q = f.points.map((b) => view.project(at(add(b, off))));
          if (!q.every(Boolean)) return;
          const light = 0.84 + 0.22 * n.reduce((t, v, i) => t + v * LIGHT[i], 0);
          ctx.beginPath(); q.forEach((a, i) => i ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y)); ctx.closePath();
          ctx.fillStyle = tone(s.colour, light, fade); ctx.fill();
          ctx.strokeStyle = tone(C.ink, 1, 0.12 + fade * 0.85); ctx.lineWidth = clamp(px / 420, 0.5, 1.1); ctx.stroke();
        }));
      if (part.id === "props") corners.forEach((c, i) => {
        const centre = add(add([c[0], c[1], 0.05], lift), c, part.spread * explode), r = 0.118;
        const ring = Array.from({ length: 36 }, (_, n) => at(add(centre, [r * Math.cos(n / 18 * Math.PI), r * Math.sin(n / 18 * Math.PI), 0])));
        const strength = 1 - fade;
        view.fill(ring, S.rgba(C.soft, 0.07 * strength));
        view.line(ring, { color: S.rgba(C.ink, 0.55 * strength), width: 1, close: true });
        const a = spin * (i % 2 ? 1 : -1) + i * 0.8, u = [Math.cos(a), Math.sin(a)], w = [-u[1] * 0.011, u[0] * 0.011];
        [1, -1].forEach((side) => {
          const blade = [[0.01, 0.4], [0.05, 1.1], [r, 0.5], [r, -0.5], [0.05, -0.9], [0.01, -0.4]]
            .map(([d, k]) => at(add(centre, [side * d * u[0] + k * w[0], side * d * u[1] + k * w[1], 0])));
          view.fill(blade, S.rgba(C.ink, 0.6 * strength));
        });
        view.dot(at(centre), clamp(px * 0.009, 1, 5), S.rgba(C.ink, 0.8 * strength));
      });
    });
    return { at, offset: (id) => parts.find((p) => p.id === id).away.map((v) => v * explode) };
  }

  function text(p, words, { color = C.ink, alpha = 1, dx = 0, dy = 0, align = "left", leader = false, weight = 400 } = {}) {
    const s = view.project(p); if (!s || alpha < 0.03) return;
    ctx.save(); ctx.globalAlpha = alpha; ctx.font = `${weight} 12px ${S.SANS}`; ctx.textAlign = align;
    const width = ctx.measureText(words).width, gap = align === "left" ? 6 : align === "right" ? -6 : 0;
    let x = s.x + dx; const y = s.y + dy;
    const left = align === "left" ? x + gap : align === "right" ? x + gap - width : x - width / 2;
    x += clamp(left, 6, Math.max(6, view.w - width - 6)) - left;
    if (leader) {
      ctx.strokeStyle = color; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(x, y - 4); ctx.stroke();
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(s.x, s.y, 2, 0, 7); ctx.fill();
    }
    ctx.strokeStyle = "rgba(250,249,246,.92)"; ctx.lineWidth = 4; ctx.strokeText(words, x + gap, y);
    ctx.fillStyle = color; ctx.fillText(words, x + gap, y); ctx.restore();
  }

  // ---- World: the recorded landmark map and runs. ----
  const paths = (runKey, column) => runs.cases[runKey].map((f) => f[column].slice(0, 3));
  const truth = { straight: paths("straight", 1), weave_3d: paths(RUN, 1) };
  const guess = { straight: paths("straight", 2), weave_3d: paths(RUN, 2) };
  const errorOf = (now) => Math.hypot(...add(now.truth.p, now.estimate.p, -1));

  function drawRun(runKey, now, alpha, withEstimate) {
    const { i } = now;
    view.line([now.truth.p, ...truth[runKey].slice(i + 1)], { color: S.rgba(C.ink, 0.28 * alpha), width: 1.1, dash: [4, 4] });
    view.line([...truth[runKey].slice(0, i + 1), now.truth.p], { color: S.rgba(C.ink, 0.9 * alpha), width: 1.9 });
    if (withEstimate > 0.02) view.line([...guess[runKey].slice(0, i + 1), now.estimate.p], { color: S.rgba(C.alert, withEstimate), width: 1.9 });
  }

  const captions = [...story.querySelectorAll("[data-from]")].map((node) => ({ node, from: Number(node.dataset.from), to: Number(node.dataset.to) }));
  const meters = Object.fromEntries([...story.querySelectorAll("[data-meter]")].map((n) => [n.dataset.meter, { bar: n.querySelector("i"), value: n.querySelector("b") }]));

  function draw(p, clock) {
    const time = track.time(p), compare = track.compare(p), explode = track.explode(p), imu = track.imu(p), camera = track.camera(p);
    const now = F.sample(RUN, time), other = F.sample("straight", time);
    const phone = view.w <= 780;

    rig.azim = track.azim(p) * Math.PI / 180 + user.azim + (still ? 0 : Math.sin(clock / 5200) * 0.045);
    rig.elev = clamp(track.elev(p) * Math.PI / 180 + user.elev, 0.08, 1.5);
    rig.dist = Math.exp(track.logDist(p)) * (phone ? lerp(1.25, 0.85, track.onDrone(p) * (1 - compare)) : 1);
    const drone = add(now.truth.p, turn(now.truth.R, [0.07 * explode, 0, 0.12 * explode]));
    const between = [(now.truth.p[0] + other.truth.p[0]) / 2 - 2.2, 0, 4];
    rig.target = [0, 1, 2].map((i) => lerp(lerp([17, 0, 2.6][i], drone[i], track.onDrone(p)), between[i], compare));
    // Shift the subject right, clear of the caption. On phones the canvas sits above it instead.
    const focal = Math.min(view.w * 0.64, view.h) * 1.15, move = phone ? 0 : -view.w * 0.14;
    const k = rig.dist / focal, right = [-Math.sin(rig.azim), Math.cos(rig.azim), 0];
    rig.pan = right.map((v) => v * move * k);

    view.begin();
    const near = clamp((10 - rig.dist) / 7), far = 1 - near * 0.75;
    view.grid({ x: [0, 36, 4], y: [-8, 8, 4] });
    view.cloud(experiment.landmarks, `rgba(100, 116, 139, ${0.36 * far})`, 1.7);
    drawRun(RUN, now, 1, compare);
    if (compare > 0.02) drawRun("straight", other, compare, compare);

    const scale = track.modelScale(p), spin = still ? 0.6 : clock / 1000 * 5 * (1 - explode * 0.93);
    const focus = imu > camera ? { id: "imu", amount: imu } : { id: "camera", amount: camera };
    if (compare > 0.02) {
      [[other, "straight"], [now, "weaving"]].forEach(([run, name]) => {
        view.ellipsoid(run.estimate.p, run.frame[3].map((v) => v * compare), run.frame[4], C.alert);
        view.line([run.truth.p, run.estimate.p], { color: S.rgba(C.alert, compare), width: 1.4, dash: [2, 2] });
        text(run.truth.p, `${name} · ${errorOf(run).toFixed(2)} m off`, { alpha: compare, dy: -34, align: "center", weight: 600 });
      });
      ctx.save(); ctx.globalAlpha = clamp(compare * 2 - 0.6); drawModel(other.truth, scale, 0, { amount: 0 }, spin); ctx.restore();
    }

    // Camera: a pixel fixes a ray, not a distance along it.
    const model = () => drawModel(now.truth, scale, explode, focus, spin);
    const lens = add(add([0.142, 0, 0.018], parts[3].away, explode), [0, 0, 0]);
    const eyePose = { p: S.bodyToWorld(now.truth, lens), R: now.truth.R };
    const feature = experiment.motions[RUN].features[now.n].find((f) => f[0] === LANDMARK);
    const shown = model();
    if (camera > 0.02 && feature) {
      ctx.save(); ctx.globalAlpha = camera;
      view.frustum(eyePose, 0.42);
      const along = (d) => S.bodyToWorld(eyePose, S.pixelToBody(feature[1], feature[2], d));
      view.line([along(0), along(6)], { color: S.rgba(C.amber, 0.2), width: 6 });
      view.line([along(0), along(6)], { color: C.amber, width: 1.8 });
      view.dot(along(0.42), 4.5, C.amber, "#FFFFFF");
      ctx.restore();
      text(along(0.42), "one pixel", { color: "#B45309", alpha: camera, dx: -8, dy: -22, align: "right", leader: true });
      [0.62, 0.86].forEach((d, i) => {
        ctx.save(); ctx.globalAlpha = camera; view.dot(along(d), 6, "#FAF9F6", C.amber); ctx.restore();
        text(along(d), i ? "or here?" : "here?", { color: "#B45309", alpha: camera, dx: 8, dy: 18 });
      });
    }
    // IMU: the specific force computed from the recorded motion at this instant.
    if (imu > 0.02) {
      const seat = shown.at(add([0, 0, 0.026], shown.offset("imu"))), size = 0.026;
      ctx.save(); ctx.globalAlpha = imu;
      view.arrow(seat, add(seat, [0, 0, -9.81 * size]), C.soft, 1.6);
      view.arrow(seat, add(seat, now.force, size), C.plum, 2.6);
      ctx.restore();
      text(add(seat, now.force, size), `feels ${Math.hypot(...now.force).toFixed(1)} m/s²`, { color: C.plum, alpha: imu, dx: 8, dy: 4, weight: 600 });
      text(add(seat, [0, 0, -9.81 * size]), "gravity", { color: C.soft, alpha: imu, dx: 8, dy: 4 });
    }
    const names = track.names(p);
    if (names > 0.02) parts.filter((q) => q.name && (!phone || ["imu", "camera", "computer"].includes(q.id))).forEach((q) => {
      const strong = q.id === "imu" || q.id === "camera", reach = phone ? 26 : 62;
      text(shown.at(add(q.at, q.away, explode)), phone ? q.name.split(":")[0] : q.name, {
        alpha: names * (strong ? 1 : 0.72), color: q.id === "imu" ? C.plum : q.id === "camera" ? C.teal : C.soft,
        dx: q.side * reach, dy: q.id === "camera" ? 34 : -6, align: q.side > 0 ? "left" : "right", leader: true, weight: strong ? 600 : 400
      });
    });

    captions.forEach(({ node, from, to }) => {
      const edge = 0.025, a = Math.min(from <= 0 ? 1 : clamp((p - from) / edge), to >= 1 ? 1 : clamp((to - p) / edge));
      node.style.opacity = a; node.style.transform = `translateY(${(1 - a) * (p < from + edge ? 14 : -14)}px)`;
      node.style.visibility = a < 0.02 ? "hidden" : "visible";
    });
    [["straight", other], ["weave", now]].forEach(([name, run]) => {
      meters[name].value.textContent = `${errorOf(run).toFixed(2)} m`; meters[name].bar.style.width = `${Math.min(100, errorOf(run) / 0.6 * 100)}%`;
    });
  }

  // ---- Scroll → story position, lightly smoothed. Reduced motion steps between stills. ----
  const STILLS = [0, 0.3, 0.44, 0.54, 0.67, 1];
  const wanted = () => {
    const p = clamp(-story.getBoundingClientRect().top / Math.max(1, story.offsetHeight - window.innerHeight));
    return still ? STILLS[Math.min(STILLS.length - 1, Math.floor(p * STILLS.length))] : p;
  };
  let position = wanted(), before = performance.now();
  function tick(clock) {
    const dt = Math.min(60, clock - before); before = clock;
    if (view.visible) {
      const goal = wanted(), step = still ? goal - position : (goal - position) * (1 - Math.exp(-dt / 110));
      position += step;
      const settle = Math.exp(-Math.abs(step) * 40); user.azim *= settle; user.elev *= settle;
      draw(position, clock);
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();
