// Two scenes about the IMU. "drift": the recorded straight flight, with the camera off and then on.
// "inertial": why turning separates accelerometer bias from tilt, then the recorded uncertainty.
(() => {
  "use strict";
  const S = window.Scene3D, F = window.FlightScene, K = window.StoryKit, runs = window.CHASE_DATA, experiment = window.EXPERIMENT_DATA, data = window.INERTIAL_DATA;
  if (!S || !F || !K || !runs || !experiment || !data) return;
  const C = S.colours, rgba = S.rgba, { key, clamp, lerp, faded, still } = K, PAPER = "#FAF9F6";
  const ramp = (p, a, b) => { const v = clamp((p - a) / (b - a)); return v * v * (3 - 2 * v); };
  const during = (p, a, b, e = 0.02) => ramp(p, a, a + e) * (1 - ramp(p, b - e, b));
  const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t)), dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const at = (list, s) => { const i = clamp(Math.floor(s), 0, list.length - 2); return mix(list[i], list[i + 1], clamp(s - i)); };
  const say = (section, name, words) => { const n = section.querySelector(`[data-live="${name}"]`); if (n && n.textContent !== words) n.textContent = words; };

  // ---- Dead reckoning, the camera, and what is left ----
  const drift = document.getElementById("drift"), START = data.meta.start;
  if (drift) {
    const truth = runs.cases.straight.map((f) => f[1].slice(0, 3)), fused = runs.cases.straight.map((f) => f[2].slice(0, 3)), alone = data.coast.path;
    const SPLIT = 100, END = truth.length - 1; // frames, 0.1 s apart
    // Two landmarks that stay in the picture for the whole ten seconds, and three paths the IMU would
    // allow: one ends too far right, one too far left, one too far ahead.
    const PAIR = [[956, C.amber, "#E3BE84"], [1193, C.blue, "#A9C0DA"]].map(([id, colour, light]) => ({ p: experiment.landmarks[id], colour, light }));
    const GUESSES = [7, 22, 20].map((i) => data.coast.others[i]), FLY = 2600, HOLD = 1300, LOOP = FLY + HOLD, LAST = 82; // replay stops while the misses are still inside the picture
    const CAM = S.CAM, pixel = (pose, l) => {
      const d = l.map((v, i) => v - pose.p[i]), b = [0, 1, 2].map((j) => pose.R[0][j] * d[0] + pose.R[1][j] * d[1] + pose.R[2][j] * d[2]), c = CAM.R.map((row, i) => row[0] * b[0] + row[1] * b[1] + row[2] * b[2] + CAM.t[i]);
      return [CAM.fx * c[0] / c[2] + CAM.cx, CAM.fy * c[1] / c[2] + CAM.cy];
    };
    const poseAt = (f, which = "truth") => F.sample("straight", START + f / 10)[which];
    // The camera's picture: dots are what it saw, rings are what a path would have made it see.
    function picture({ view, ctx }, f, { alpha, live, pose, tone, fits, strong, ring, phone }) {
      const w = phone ? Math.min(168, view.w * 0.48) : Math.min(330, view.w * 0.25, view.h * 0.46), k = w / CAM.w, hgt = CAM.h * k, x = phone ? 14 : view.w * 0.485, y = view.h - hgt - (phone ? 26 : 48);
      const on = ([u, v]) => [x + u * k, y + v * k], disc = (q, size, fill, line, width) => { ctx.beginPath(); ctx.arc(...q, size, 0, 7); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (line) { ctx.strokeStyle = line; ctx.lineWidth = width; ctx.stroke(); } };
      faded(ctx, alpha, () => {
        ctx.fillStyle = C.ink; ctx.fillRect(x, y, w, hgt); ctx.strokeStyle = rgba(C.teal, 0.5 + 0.5 * strong); ctx.lineWidth = 1.5 + 2 * strong; ctx.strokeRect(x, y, w, hgt);
        ctx.font = `600 12px ${S.SANS}`; ctx.textAlign = "left"; ctx.fillStyle = C.teal; ctx.fillText("camera picture", x, y - 8);
      });
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, hgt); ctx.clip();
      faded(ctx, alpha * live, () => PAIR.forEach(({ p, light }) => {
        const trail = []; for (let n = 0; n < f; n += 4) trail.push(on(pixel(poseAt(n), p)));
        const dot = on(pixel(poseAt(f), p)); trail.push(dot);
        ctx.beginPath(); trail.forEach((q, i) => i ? ctx.lineTo(...q) : ctx.moveTo(...q)); ctx.strokeStyle = rgba(light, 0.55); ctx.lineWidth = 1.6; ctx.stroke();
        disc(dot, phone ? 3.6 : 5, light);
        if (!pose) return;
        const to = on(pixel(pose, p));
        ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(...dot); ctx.lineTo(...to); ctx.strokeStyle = rgba(tone, 0.8); ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([]);
        disc(to, (phone ? 7 : 10) + 2 * ring, null, tone, 2 + ring);
      }));
      ctx.restore();
      if (pose) faded(ctx, alpha * live * ramp(f, 55, 70), () => { ctx.font = `600 12px ${S.SANS}`; ctx.textAlign = "right"; ctx.fillStyle = fits ? C.teal : C.alert; ctx.fillText(fits ? "fits" : "doesn’t fit", x + w, y - 8); });
    }
    let part = -1, began = 0;
    const track = {
      frame: key([[0, 4], [0.14, 34], [0.17, 34], [0.3, SPLIT], [0.68, SPLIT], [0.83, END]]),
      azim: key([[0, -128], [0.3, -112], [0.5, -104], [0.68, -112], [0.84, -104], [1, -100]]), elev: key([[0, 20], [0.3, 30], [0.6, 34], [0.84, 30]]),
      dist: key([[0, 8], [0.14, 10], [0.3, 12.5], [0.5, 14], [0.66, 12], [0.84, 26]]), along: key([[0.68, 0], [0.84, 1]])
    };
    K.createStage(drift, (stage, p, clock) => {
      const { view, ctx, text, linked } = stage, phone = stage.isPhone();
      // While the camera part is on, the same ten seconds replay on a loop: fly, hold, again.
      const zone = ramp(p, 0.325, 0.35) * (1 - ramp(p, 0.672, 0.695)), scene = p < 0.455 ? 0 : p < 0.585 ? 1 : 2;
      if (zone < 0.02) part = -1; else if (scene !== part) { part = scene; began = clock; }
      const spent = still ? FLY : Math.max(0, clock - began), beat = spent % LOOP, loop = LAST * clamp(beat / FLY);
      const live = zone * (still ? 1 : clamp(beat / 220) * clamp((LOOP - beat) / 220)), guess = GUESSES[Math.floor(spent / LOOP) % GUESSES.length];
      const f = lerp(track.frame(p), loop, zone), here = at(truth, f);
      const off = ramp(p, 0.17, 0.2) * (1 - ramp(p, 0.325, 0.345)), late = ramp(p, 0.69, 0.72), trying = zone * during(p, 0.455, 0.585, 0.015), fitting = zone * ramp(p, 0.585, 0.6);
      const turn = linked("turn", during(p, 0.01, 0.07)), push = linked("push", during(p, 0.06, 0.14)), wrong = linked("alone", during(p, 0.2, 0.33)), real = linked("truth", during(p, 0.25, 0.33));
      const sight = linked("sight", during(p, 0.345, 0.39)), shown = linked("picture", during(p, 0.38, 0.45)), many = linked("many", during(p, 0.46, 0.5)), rings = linked("rings", during(p, 0.5, 0.58)), fit = linked("fused", during(p, 0.6, 0.68)), belief = linked("belief", during(p, 0.74, 0.86)), idea = ramp(p, 0.87, 0.9);
      const turning = linked("turning", during(p, 0.89, 0.95)), sideways = linked("sideways", ramp(p, 0.94, 0.97));
      stage.camera({ azim: lerp(track.azim(p), -110, zone), elev: lerp(track.elev(p), 33, zone), dist: lerp(track.dist(p), phone ? 14 : 16, zone) * (phone ? 1.25 : 1), target: mix(mix([here[0] + 0.6, 0.4, 3.9], phone ? [7.2, 0, 2.6] : [5.6, 0, 2.6], zone), [18, 0, 2.6], track.along(p)), clock });
      view.grid({ x: [0, 36, 4], y: [-8, 8, 4] }); view.cloud(experiment.landmarks, `rgba(118, 123, 126, ${0.26 - 0.14 * zone})`);
      view.line(truth, { color: rgba(C.ink, 0.22), width: 1.1, dash: [4, 4] });
      view.line([...truth.slice(0, Math.floor(f) + 1), here], { color: C.ink, width: 2 + 1.2 * real });

      // Later, every landmark in view; here only the two being followed.
      if (late > 0.02) faded(ctx, late, () => {
        const now = F.sample("straight", START + f / 10), eye = view.frustum(now.truth, 1.1);
        now.features.forEach((q) => { const l = experiment.landmarks[q[0]]; view.line([eye, l], { color: rgba(C.amber, 0.35), width: 1 }); view.dot(l, 3.4, C.amber, PAPER); });
      });
      if (zone > 0.02) {
        faded(ctx, live, () => { const eye = view.frustum(poseAt(f), 1); PAIR.forEach(({ p: l, colour }) => view.line([eye, l], { color: rgba(colour, 0.6 + 0.4 * sight), width: 1.5 + sight })); });
        PAIR.forEach(({ p: l, colour }) => view.dot(l, 5.5 + 2 * sight, rgba(colour, zone), PAPER));
        // All the paths the IMU would allow stay faint; one at a time is tried out.
        if (trying > 0.02) {
          data.coast.others.forEach((path) => view.line(path.slice(0, SPLIT / 4 + 1), { color: rgba(C.alert, (0.1 + 0.22 * many) * trying), width: 1.1 }));
          const tip = at(guess, f / 4);
          faded(ctx, live * trying, () => {
            view.line([...guess.slice(0, Math.floor(f / 4) + 1), tip], { color: C.alert, width: 2.6 });
            faded(ctx, 0.6, () => stage.drawModel({ p: tip, R: poseAt(f).R }, 1.6, 0, { amount: 0 }, K.spinAt(clock)));
          });
          text(tip, "did it fly here?", { color: C.alert, weight: 600, align: "center", dy: guess === GUESSES[0] && !phone ? 40 : -28, alpha: live * trying * ramp(f, 45, 65) });
        }
      }
      if (off > 0.02) {
        const left = off, tip = at(alone, f);
        view.line([...alone.slice(0, Math.floor(f) + 1), tip], { color: rgba(C.alert, left), width: 2.2 + wrong });
        faded(ctx, left * 0.55, () => stage.drawModel({ p: tip, R: F.sample("straight", START + f / 10).truth.R }, 1.6, 0, { amount: 0 }, K.spinAt(clock)));
        text(tip, "IMU alone", { color: C.alert, weight: 600, align: "center", dy: -28, alpha: left });
        if (f > 60 && p < 0.35) view.line([here, tip], { color: rgba(C.alert, left * 0.8), width: 1.2, dash: [3, 3] });
      }
      const kept = Math.max(fitting * live, late), tip = at(fused, f);
      if (kept > 0.02) view.line([...fused.slice(0, Math.floor(f) + 1), tip], { color: rgba(late > 0.5 ? C.alert : C.teal, kept), width: 2.4 + fit });
      // The recorded 95% ellipsoids, every four seconds.
      if (late > 0.02) for (let n = 0; n <= f; n += 40) faded(ctx, late * (0.75 + 0.25 * belief) * (1 - 0.6 * idea), () => view.ellipsoid(fused[n], runs.cases.straight[n][3], runs.cases.straight[n][4], C.alert));
      if (late > 0.5) { const n = Math.round(f); view.ellipsoid(fused[n], runs.cases.straight[n][3], runs.cases.straight[n][4], C.alert); }

      const pose = F.sample("straight", START + Math.min(f, END - 1) / 10).truth, body = (q) => S.bodyToWorld(pose, q);
      faded(ctx, lerp(1, live, zone), () => stage.drawModel(pose, lerp(1.6, 3, late), 0, { amount: 0 }, K.spinAt(clock)));
      text(pose.p, "true path", { weight: 600, align: "center", dy: 40, alpha: ramp(p, 0.17, 0.2) * (1 - ramp(p, 0.33, 0.35)) });
      if (turn > 0.02) view.line(Array.from({ length: 22 }, (_, i) => { const a = -2.2 + i / 21 * 4.4; return body([0.75 * Math.cos(a), 0.75 * Math.sin(a), 0.1]); }), { color: rgba(C.plum, turn), width: 2.4 });
      if (push > 0.02) { view.arrow(body([0, 0, 0.12]), body([0, 0, 1.25]), rgba(C.plum, push), 2.6); text(body([0, 0, 1.25]), "push", { color: C.plum, weight: 600, dx: 8, alpha: push }); }
      if (turn > 0.02) text(body([0.75, 0, 0.1]), "turning", { color: C.plum, weight: 600, dx: 10, dy: 16, alpha: turn });
      // Two ways to fly that the next two steps explain.
      if (idea > 0.02) {
        const wave = Array.from({ length: 90 }, (_, i) => [2 + i / 89 * 31, 2.4 * Math.sin(i / 89 * Math.PI * 4), 4]);
        view.line(wave, { color: rgba(C.teal, idea * (0.55 + 0.45 * sideways)), width: 2 + 1.4 * sideways });
        [11, 33, 56, 78].forEach((i) => view.arrow(wave[i], mix(wave[i], [2 * wave[i + 4][0] - wave[i][0], 2 * wave[i + 4][1] - wave[i][1], 4], 0.9), rgba(C.plum, idea * (0.35 + 0.65 * turning)), 2.4 + turning));
      }
      if (zone > 0.02) picture(stage, f, { alpha: zone, live, pose: trying > 0.5 ? { p: at(guess, f / 4), R: poseAt(f).R } : fitting > 0.5 ? poseAt(f, "estimate") : null, tone: fitting > 0.5 ? "#A5C9C0" : "#E8A68B", fits: fitting > 0.5, strong: shown, ring: Math.max(rings, fit * 0.5), phone });
      say(drift, "alone", `camera off for ${(f / 10).toFixed(0)} s: ${dist(at(alone, f), here).toFixed(1)} m off`);
      say(drift, "fused", `after 10 s: ${(dist(fused[SPLIT], truth[SPLIT]) * 100).toFixed(0)} cm off, not ${dist(alone[SPLIT], truth[SPLIT]).toFixed(1)} m`);
      const n = Math.round(f); say(drift, "belief", `95% sure to within ±${runs.cases.straight[n][3][0].toFixed(1)} m after ${(f / 10).toFixed(0)} s`);
    });
  }

  // ---- Bias or tilt? ----
  const inertial = document.getElementById("inertial");
  if (inertial) {
    inertial.querySelectorAll("[data-meter]").forEach((n) => { const v = data.bias[n.dataset.meter][1]; n.querySelector("b").textContent = `${v.toFixed(0)} mm/s²`; n.querySelector("i").style.width = `${v / data.bias.straight[1] * 100}%`; });
    const FELT = 2.1, SHARE = 0.42, MIXES = [0, 0.14, 0.28, SHARE, 0.56, 0.7, 0.84, 1]; // share of the reading caused by tilt; SHARE is the true one
    // Slices of the recorded doubt: the 1-sigma outline every 1.5 s. Each is drawn facing the reader and
    // only shifted along time, so its shape stays true; pressing the stack flat just closes the shifts.
    const STEP = 15, REACH = 36, FRAMES = data.split.straight.length - 1, ROWS = [["straight", C.alert, "straight", -1], ["weave_3d", C.teal, "weaving", 1]];
    const outline = ([a, b, d]) => {
      const root = Math.sqrt(Math.max(0, a * d - b * b)), t = Math.sqrt(a + d + 2 * root), m = [(a + root) / t, b / t, (d + root) / t];
      return Array.from({ length: 64 }, (_, i) => { const c = Math.cos(i / 32 * Math.PI), q = Math.sin(i / 32 * Math.PI); return [m[0] * c + m[1] * q, m[1] * c + m[2] * q]; });
    };
    const slices = Object.fromEntries(ROWS.map(([run]) => [run, data.split[run].map(outline)]));
    const heading = key([[0.58, 0], [0.7, 1.25], [0.77, 1.25], [0.8, 1.25]]);
    const pose = (p, yaw = 0, pitch = 0) => { const [c, s, k, t] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]; return { p, R: [[c * k, -s, c * t], [s * k, c, s * t], [-t, 0, k]] }; };
    K.createStage(inertial, (stage, p, clock) => {
      const { view, ctx, text, linked } = stage, phone = stage.isPhone(), pair = ramp(p, 0.17, 0.23) * (1 - ramp(p, 0.37, 0.41)), split = ramp(p, 0.39, 0.43), plot = ramp(p, 0.77, 0.8), flat = ramp(p, 0.885, 0.925), yaw = heading(p), turned = ramp(p, 0.59, 0.7);
      const reading = linked("reading", Math.max(during(p, 0.04, 0.17), during(p, 0.49, 0.56))), bias = linked("bias", Math.max(during(p, 0.2, 0.28), during(p, 0.43, 0.5), during(p, 0.59, 0.65))), tilt = linked("tilt", Math.max(during(p, 0.28, 0.37), during(p, 0.41, 0.47), during(p, 0.64, 0.69)));
      const guess = linked("guess", during(p, 0.67, 0.73)), fits = linked("fits", during(p, 0.71, 0.79));
      stage.camera({ azim: lerp(-118, -104, p), elev: lerp(26, 52, split), dist: (phone ? 6.4 : 7.6) - 0.8 * split + 0.6 * pair, target: [0.8 * (1 - 0.4 * pair), 0, 0.2], clock: clock * (1 - 0.7 * split) });
      const flown = still ? 0 : (clock / 1400) % 1, slide = p < 0.57 ? flown : 0;
      faded(ctx, 1 - plot, () => {
        for (let x = -5; x <= 6; x++) view.line([[x - slide, -4, -0.7], [x - slide, 4, -0.7]], { color: C.grid, width: 0.9 });
        for (let y = -4; y <= 4; y++) view.line([[-5, y, -0.7], [6, y, -0.7]], { color: C.grid, width: 0.9 });
        const words = (q, w, colour, alpha, more = {}) => text(q, w, { color: colour, weight: 600, alpha: alpha * (1 - plot), align: "center", ...more });
        if (pair > 0.02) faded(ctx, pair, () => {
          // Left: level, but the sensor reads high. Right: honest sensor, tilted nose-up (drawn far larger than life).
          // A still accelerometer reads "up", so nose-up is the tilt that adds a forward reading.
          [[1.35, 0, C.alert, "level, sensor reads high", bias], [-1.35, -0.2, C.plum, "good sensor, tilted a hair", tilt]].forEach(([y, pitch, colour, label, on]) => {
            stage.drawModel(pose([0, y, 0], 0, pitch), 3, 0, { amount: 0 }, K.spinAt(clock)); view.arrow([0.15, y, 0.25], [0.15 + FELT * Math.cos(pitch), y, 0.25 - FELT * Math.sin(pitch)], rgba(colour, 0.65 + 0.35 * on), 3 + 1.6 * on);
            words([0, y, pitch ? -0.1 : 0.3], label, colour, 1, { dy: pitch ? (phone ? 80 : 58) : -54 });
            if (pitch) { view.arrow([0, y, 0.1], [0, y, -1.15], rgba(C.soft, 0.8), 1.6); words([0, y, -1.15], "gravity", C.soft, 1, { dy: 14 }); }
          });
        });
        const single = 1 - pair; if (single < 0.02) return;
        faded(ctx, single, () => {
          stage.drawModel(pose([0, 0, 0], yaw), 3, 0, { amount: 0 }, K.spinAt(clock));
          const o = [0, 0, 0.28], part = (share, turn) => { const t = FELT * share, b = FELT * (1 - share); return [o, [o[0] + t, o[1], o[2]], [o[0] + t + b * Math.cos(turn), o[1] + b * Math.sin(turn), o[2]]]; };
          // While straight, every mix adds up to the same reading, so the split can slide freely.
          const wander = p < 0.57 ? 0.5 + 0.38 * Math.sin(still ? 1 : clock / 900) : SHARE, share = lerp(wander, SHARE, ramp(p, 0.55, 0.59)), [a, b, c] = part(share, yaw);
          if (split < 0.98) { view.arrow(a, part(0, 0)[2], rgba(C.ink, 1 - split), 3 + 1.4 * reading); words(part(0, 0)[2], "what the IMU feels", C.ink, 1 - split, { dy: -14 }); }
          if (split > 0.02) {
            const lift = [0, 0.34 * (1 - turned), 0], low = (q) => q.map((v, i) => v + lift[i]);
            if (turned > 0.03) MIXES.forEach((m) => { if (m === SHARE) return; const [, j, e] = part(m, yaw); view.line([a, j, e], { color: rgba(C.alert, (0.14 + 0.2 * guess) * turned * (1 - 0.6 * fits)), width: 1.1 }); view.dot(e, (3.4 + 1.4 * guess) * turned * (1 - 0.5 * fits), C.alert, PAPER); });
            if (turned < 0.98) [a, c].forEach((q) => view.line([q, low(q)], { color: rgba(C.ink, 0.4 * split * (1 - turned)), width: 1, dash: [3, 3] }));
            view.arrow(low(a), low(b), rgba(C.plum, split), 3.2 + 1.6 * tilt); view.arrow(low(b), low(c), rgba(C.alert, split), 3.2 + 1.6 * bias);
            view.arrow(a, c, rgba(C.ink, split * lerp(1, 0.8, turned)), 2.2 + 1.4 * reading);
            words(low(mix(a, b, 0.5)), "from tilt", C.plum, split * (share > 0.2 ? 1 : 0), { dy: -12 }); words(low(mix(b, c, 0.5)), "from bias", C.alert, split * (share < 0.8 ? 1 : 0), turned > 0.5 ? { dx: 16, align: "left" } : { dy: -12 });
            words(c, "forward reading", C.ink, split * (1 - turned), { dy: 24 });
            if (turned > 0.3) { view.dot(c, 6 + 3 * fits, C.teal, PAPER); words(c, "the reading: one mix fits", C.teal, turned, { dy: -16 }); }
          }
        });
      });
      // Recorded joint uncertainty of the two, stacked along time and then pressed flat.
      if (plot > 0.02) faded(ctx, plot, () => {
        const now = ramp(p, 0.79, 0.85) * FRAMES, n = Math.floor(now), open = 1 - flat;
        const size = Math.min(view.h * (phone ? 0.58 : 0.66), view.w * (phone ? 0.8 : 0.46)), cx = phone ? view.w / 2 + 8 : view.w * 0.68, cy = view.h * (phone ? 0.5 : 0.54), full = size / 2 / REACH;
        const k = full * lerp(0.6, 1, flat), squeeze = lerp(0.5, 1, flat), from = phone ? view.w * 0.16 : view.w * 0.47, to = view.w * (phone ? 0.88 : 0.9), gap = size * 0.28;
        const along = (i) => lerp(lerp(from, to, i / FRAMES), cx, flat), level = (row) => cy + row * gap * open;
        const strong = { straight: linked("straight", Math.max(during(p, 0.81, 0.845), during(p, 0.92, 0.955))), weave_3d: linked("weave", Math.max(during(p, 0.845, 0.89), ramp(p, 0.955, 0.965))) };
        const path = (pts, close) => { ctx.beginPath(); pts.forEach((q, i) => i ? ctx.lineTo(...q) : ctx.moveTo(...q)); if (close) ctx.closePath(); };
        const stroke = (colour, width, dash = []) => { ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.stroke(); ctx.setLineDash([]); };
        const note = (x, y, words, colour, alpha, align = "left", weight = 400) => { if (alpha < 0.02) return; faded(ctx, alpha, () => { ctx.font = `${weight} 12px ${S.SANS}`; ctx.textAlign = align; ctx.strokeStyle = "rgba(250,249,246,.92)"; ctx.lineWidth = 4; ctx.strokeText(words, x, y); ctx.fillStyle = colour; ctx.fillText(words, x, y); }); };
        if (flat > 0.02) faded(ctx, flat, () => {
          const half = size / 2; for (let v = -REACH; v <= REACH; v += 12) { path([[cx + v * full, cy - half], [cx + v * full, cy + half]]); stroke(v ? C.grid : C.faint, 1); path([[cx - half, cy - v * full], [cx + half, cy - v * full]]); stroke(v ? C.grid : C.faint, 1); }
          note(cx, cy + half + 18, "doubt about tilt →", C.soft, 1, "center"); note(cx + half, cy - half - 8, `after ${(n / 10).toFixed(0)} s`, C.soft, 1, "right");
          ctx.save(); ctx.translate(cx - half - 10, cy); ctx.rotate(-Math.PI / 2); note(0, 0, "doubt about bias →", C.soft, 1, "center"); ctx.restore();
        });
        ROWS.forEach(([run, colour, label, row]) => {
          const y = level(row), on = strong[run], place = (ring, i) => ring.map(([u, v]) => [along(i) + u * k * squeeze, y - v * k]);
          if (open > 0.02) { path([[from, y], [to, y]]); stroke(rgba(C.ink, 0.22 * open), 1, [3, 4]); }
          for (let i = 0; i < n; i += STEP) {
            const age = open * (0.55 + 0.3 * on); if (age < 0.02) break;
            path(place(slices[run][i], i), true); ctx.fillStyle = rgba(colour, 0.13 * age); ctx.fill(); stroke(rgba(colour, age), 1.1);
          }
          const last = place(slices[run][n], n), done = ramp(n / FRAMES, 0.86, 0.94); // only the final slice is bold: a moving one would wobble
          path(last, true); ctx.fillStyle = rgba(colour, (0.2 + 0.12 * on) * done); ctx.fill(); stroke(rgba(colour, done), 2 + on);
          note(from - 4, y - gap * 0.86, label, colour, 1 - 2 * flat, "left", 600);
          const tip = run === "straight" ? last.reduce((m, q) => q[1] > m[1] ? q : m) : last.reduce((m, q) => q[1] < m[1] ? q : m);
          note(tip[0] + 8, tip[1] + (run === "straight" ? 14 : -8), label, colour, 2 * flat - 1, "left", 600);
        });
        note(from, level(1) + gap * 0.95, "time →", C.soft, 1 - 2 * flat); note(along(n), level(1) + gap * 0.95, `${(n / 10).toFixed(0)} s`, C.soft, n > 45 ? 1 - 2 * flat : 0, "center");
      });
    });
  }
})();
