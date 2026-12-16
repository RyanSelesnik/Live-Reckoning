// Epilogue after Step 07: no model of the estimator, so search by asking. Data: bo-data.js, from the follow-up study's
// BoTorch (qLogNEHVI) against equal-budget Sobol search on Mono 250, 45 questions each, 6 search seeds.
// Each question is one 14-number B-spline flight down a 28 m corridor, flown through OpenVINS.
(() => {
  "use strict";
  const S = window.Scene3D, K = window.StoryKit, D = window.BO_DATA;
  const section = document.querySelector("#black-box");
  if (!S || !K || !D || !section) return;
  const { key, clamp, lerp, still } = K, C = S.colours, rgba = S.rgba, AMBER = "#86683A";

  const beat = key([[0.42, 0], [0.52, 1]]);
  const loop = (clock, play, rest) => still ? 1 : clamp((clock % (play + rest)) / play);
  // Scroll drives every animation: each picture plays across its own stretch of the section.
  const within = (p, from, to) => clamp((p - from) / (to - from));
  const ease = (u) => u * u * (3 - 2 * u);
  const STRETCH = [[0.03, 0.4], [0.54, 0.99]];

  const ALL = D.bo.length, KNEE = D.bo.find((r) => r.i === 15) || D.bo[0];
  const CRUISE = { i: -1, ate: D.bench.nominal_cruise.ate, ja: D.bench.nominal_cruise.ja,
    p: Array.from({ length: 121 }, (_, n) => [28 * n / 120, 0, 4]), speed: Array(121).fill(28 / D.T) };
  const BENCH = [["nominal_cruise", "cruise"], ["lateral_excursion", "one sideways step"], ["straight_speed_modulation", "speed changes"]];
  const WEAVES = ["lateral_oscillation", "three_dimensional_oscillation", "lateral_oscillation_fixed_yaw"];
  const front = (pts) => { const out = []; let best = Infinity; [...pts].sort((a, b) => a.ja - b.ja).forEach((p) => { if (p.ate < best) { out.push(p); best = p.ate; } }); return out; };
  const along = (trial, u) => { const P = trial.p, s = clamp(u) * (P.length - 1), i = Math.min(P.length - 2, Math.floor(s)); return P[i].map((v, k) => lerp(v, P[i + 1][k], s - i)); };
  const poseOf = (trial, u, lane = 0) => {
    const a = along(trial, u), b = along(trial, Math.min(1, u + 0.01)), h = Math.atan2(b[1] - a[1], b[0] - a[0]);
    return { p: [a[0], a[1] + lane, a[2]], R: [[Math.cos(h), -Math.sin(h), 0], [Math.sin(h), Math.cos(h), 0], [0, 0, 1]] };
  };
  const shifted = (trial, lane) => trial.p.map(([x, y, z]) => [x, y + lane, z]);

  // Point at a dot to fly that question; tap on a phone (it stays for 5 s).
  let panelBox = null, dots = [], hover = null;
  const canvas = section.querySelector("canvas");
  const pick = (e) => {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, b = panelBox;
    if (!b || x < b.x - 12 || x > b.x + b.w + 12 || y < b.y - 20 || y > b.y + b.h + 12) { if (e.type !== "pointerdown") hover = null; return; }
    let best = null, d2 = 22 * 22;
    dots.forEach((d) => { const q = (d.x - x) ** 2 + (d.y - y) ** 2; if (q < d2) { d2 = q; best = d.trial; } });
    hover = best ? { trial: best, at: performance.now() } : null;
  };
  canvas.addEventListener("pointermove", pick); canvas.addEventListener("pointerdown", pick); canvas.addEventListener("pointerleave", () => { hover = null; });

  function corridor(stage, alpha) {
    const { view, ctx, text } = stage;
    K.faded(ctx, alpha, () => {
      view.grid({ x: [0, 28, 2], y: [-3, 3, 1] });
      view.dot([0, 0, 4], 3.6, "#FFFFFF", C.ink); view.dot([28, 0, 4], 3.6, C.ink);
    });
    text([0, 0, 4], "start", { color: C.soft, dy: 22, align: "center", alpha });
    text([28, 0, 4], "28 m on", { color: C.soft, dy: 22, align: "center", alpha });
  }
  function flyTrial(stage, trial, u, colour, { alpha = 1, lane = 0, size = 2.2, label = "", beads = false, dy = -30 } = {}) {
    const { view, ctx, text } = stage, pose = poseOf(trial, u, lane), P = shifted(trial, lane), n = Math.round(u * (P.length - 1));
    K.faded(ctx, alpha, () => {
      view.line(P, { color: rgba(colour, 0.28), width: 1.2 });
      view.line([...P.slice(0, n + 1), pose.p], { color: colour, width: 2.4 });
      // A bead every 1.1 s of flight: far apart is fast, bunched up is slow.
      if (beads) for (let k = 0; k <= n; k += 4) view.dot(P[k], 2.6, colour, "#FFFFFF");
    });
    K.faded(ctx, alpha, () => stage.drawModel(pose, size, 0, { amount: 0 }, stage.spin));
    if (label) text(pose.p, label, { color: colour, weight: 600, align: "center", dy, alpha });
    return pose;
  }

  // The Pareto chart, drawn flat over the scene: error against effort for every question asked so far.
  function chart(stage, n, { alpha = 1, chosen = null, knee = 0, rings = true, sobol = false } = {}) {
    const { ctx, view } = stage, phone = stage.isPhone(), W = view.w, H = view.h;
    const box = phone ? { x: 34, y: 84, w: W - 56, h: H * 0.2 } : { x: W * 0.6, y: H * 0.64, w: Math.min(W * 0.33, 440), h: H * 0.24 };
    panelBox = box;
    const lx = (ja) => Math.log10(ja + 0.03), L0 = lx(0), L1 = lx(25), TOP = 25;
    const X = (ja) => box.x + (lx(ja) - L0) / (L1 - L0) * box.w, Y = (ate) => box.y + box.h - Math.min(ate, TOP) / TOP * box.h;
    ctx.save(); ctx.globalAlpha = alpha; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.fillRect(box.x - 30, box.y - 34, box.w + 42, box.h + 62);
    ctx.font = `600 11.5px ${S.SANS}`; ctx.fillStyle = C.ink; ctx.textAlign = "left";
    ctx.fillText(`its ${Math.min(n, ALL)} answers: the lowest error found at each effort`, box.x, box.y - 18);
    ctx.font = `500 10px ${S.SANS}`; ctx.fillStyle = C.soft;
    [0, 10, 20].forEach((a) => { ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(box.x, Y(a)); ctx.lineTo(box.x + box.w, Y(a)); ctx.stroke(); ctx.textAlign = "right"; ctx.fillText(`${a}`, box.x - 6, Y(a) + 3); });
    ctx.textAlign = "left"; ctx.fillText("error (cm)", box.x + 4, box.y + 10);
    [0, 0.1, 1, 10].forEach((j) => { ctx.textAlign = "center"; ctx.fillText(`${j}`, X(j), box.y + box.h + 14); });
    ctx.textAlign = "right"; ctx.fillText("extra motion (effort) →", box.x + box.w, box.y + box.h + 26);
    // The six hand-designed motions of the paper, as grey diamonds.
    const diamond = (x, y, r, fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.fill(); };
    Object.values(D.bench).forEach((b) => diamond(X(b.ja), Y(b.ate), 4.5, "#BDB9B0"));
    ctx.font = `500 10px ${S.SANS}`; ctx.fillStyle = C.faint; ctx.textAlign = "left";
    BENCH.forEach(([k, words]) => ctx.fillText(words, X(D.bench[k].ja) + 7, Y(D.bench[k].ate) + 3));
    const wj = WEAVES.reduce((s, k) => s + D.bench[k].ja, 0) / 3, wa = Math.min(...WEAVES.map((k) => D.bench[k].ate));
    ctx.textAlign = "center"; ctx.fillText("weaves", X(wj), Y(wa) + 16);
    // Both searches: dots so far, and the staircase of best trade-offs.
    dots = [];
    [["sobol", C.faint, [4, 3]], ["bo", C.teal, []]].filter(([arm]) => sobol || arm === "bo").forEach(([arm, colour, dash]) => {
      const pts = D[arm].slice(0, n), f = front(pts);
      ctx.strokeStyle = colour; ctx.lineWidth = arm === "bo" ? 2 : 1.4; ctx.setLineDash(dash); ctx.beginPath();
      f.forEach((p, i) => { if (!i) ctx.moveTo(X(p.ja), Y(p.ate)); else { ctx.lineTo(X(p.ja), Y(f[i - 1].ate)); ctx.lineTo(X(p.ja), Y(p.ate)); } });
      if (f.length) ctx.lineTo(box.x + box.w, Y(f[f.length - 1].ate)); ctx.stroke(); ctx.setLineDash([]);
      pts.forEach((p, i) => {
        const x = X(p.ja), y = Y(p.ate), newest = rings && i === n - 1 && n > D.n_init;
        ctx.globalAlpha = alpha * (f.includes(p) ? 1 : 0.4); ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x, y, newest ? 5 : 3.3, 0, 7); ctx.fill(); ctx.globalAlpha = alpha;
        if (p.ate > TOP) { ctx.font = `600 10px ${S.SANS}`; ctx.textAlign = "center"; ctx.fillText("↑", x, box.y + 9); }
        if (newest) { ctx.strokeStyle = colour; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.stroke(); }
        dots.push({ x, y, trial: p });
      });
    });
    ctx.font = `600 10.5px ${S.SANS}`; ctx.textAlign = "left";
    if (sobol) { ctx.fillStyle = C.teal; ctx.fillText("BoTorch", box.x + box.w - 120, box.y + 10); ctx.fillStyle = C.faint; ctx.fillText("Sobol", box.x + box.w - 56, box.y + 10); }
    if (knee > 0.02) {
      ctx.globalAlpha = alpha * knee; ctx.strokeStyle = AMBER; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X(KNEE.ja), Y(KNEE.ate), 10, 0, 7); ctx.stroke();
      ctx.fillStyle = AMBER; ctx.textAlign = "left"; ctx.fillText("the knee", X(KNEE.ja) + 6, Y(KNEE.ate) + 24); ctx.globalAlpha = alpha;
    }
    if (chosen) {
      const x = X(chosen.ja), y = Y(chosen.ate); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(x, y, 8, 0, 7); ctx.stroke();
      ctx.font = `600 10.5px ${S.SANS}`; ctx.fillStyle = C.ink; ctx.textAlign = x > box.x + box.w * 0.6 ? "right" : "left";
      ctx.fillText(`${chosen.ate.toFixed(1)} cm, effort ${chosen.ja.toFixed(2)}`, x + (ctx.textAlign === "right" ? -12 : 12), y - 10);
    }
    ctx.restore();
  }

  // ---- Screen 1: answers arrive one by one, and the guess follows them ----
  // x is how much the flight shakes (log effort), up is error. The guess and its doubt (±2σ of the mean) are
  // BoTorch fits of error against shaking alone, refit after 5, 10, 15, 22, 30, 38 and 45 answers; the search
  // itself guesses over all 14 numbers. The newest answer's flight is drawn on the floor.
  const G = D.guess, U0 = G.u[0], U1 = G.u[G.u.length - 1], HW = 12, HZ = 4.2 / 25, FLOOR = -4, SIDE = 1.6;
  const hx = (ja) => (Math.log10(ja + 0.1) - U0) / (U1 - U0) * HW, hz = (cm) => Math.min(cm, 27) * HZ;
  const gx = (m) => (G.u[m] - U0) / (U1 - U0) * HW, floor = ([x, y]) => [x / 28 * HW, FLOOR + y * SIDE, 0];
  const guessAt = (fit, ja) => { const s = clamp((Math.log10(ja + 0.1) - U0) / (U1 - U0)) * (G.u.length - 1), m = Math.min(G.u.length - 2, Math.floor(s)); return lerp(fit.mid[m], fit.mid[m + 1], s - m); };
  // Linger on the early answers, where the guess jumps; then run through the rest.
  const PACE = key([[0, 5], [0.6, 17], [1, 45]]);
  function guessing(stage, along, alpha) {
    const { view, ctx, text } = stage;
    const n = PACE(clamp(along)), shown = Math.min(ALL, Math.floor(n)), drop = ease(clamp((n - shown) / 0.5));
    // The guess in use: the last refit at or below the answers in hand, easing into the next once it is reached.
    let f = 0; while (f < G.fits.length - 1 && G.fits[f + 1].k <= shown) f++;
    const A = G.fits[f], prev = G.fits[Math.max(0, f - 1)], blend = f > 0 ? ease(clamp((n - A.k) / 0.6)) : 1;
    const curve = (key) => A[key].map((v, m) => lerp(prev[key][m], v, blend));
    const MID = curve("mid"), LO = curve("lo"), HI = curve("hi"), pt = (m, cm) => [gx(m), 0, hz(cm)];
    const next = shown < ALL ? D.bo[shown] : null, top = hz(27) + 0.4;
    K.faded(ctx, alpha, () => {
      view.grid({ x: [0, HW, 1], y: [FLOOR - 2, 1.5, 1] });
      view.fill([...G.u.map((_, m) => pt(m, HI[m])), ...G.u.map((_, m) => pt(m, LO[m])).reverse()], rgba(C.plum, 0.13));
      view.line(G.u.map((_, m) => pt(m, MID[m])), { color: C.plum, width: 2.4 });
      D.bo.slice(0, shown).forEach((t) => view.dot([hx(t.ja), 0, hz(t.ate)], 3, C.ink, "#FFFFFF"));
      if (next) {
        const x = hx(next.ja), z = lerp(top, hz(next.ate), drop);
        view.line([[x, 0, top], [x, 0, z]], { color: AMBER, width: 1.4, dash: [4, 3] });
        view.dot([x, 0, z], 5, C.amber, "#FFFFFF");
        const flight = next.p.map(floor);
        view.line(flight, { color: C.teal, width: 2.4 });
        for (let r = 0; r < flight.length; r += 5) view.dot(flight[r], 2.4, C.teal, "#FFFFFF");
      }
    });
    text([0, 0, 0], "still", { color: C.soft, align: "center", dy: 20, alpha });
    text([HW, 0, 0], "shakes a lot", { color: C.soft, align: "center", dy: 20, alpha });
    text([0, 0, hz(12)], "error ↑", { color: C.soft, align: "right", dx: -12, alpha });
    text(pt(G.u.length - 1, MID[G.u.length - 1]), "best guess", { color: C.plum, weight: 600, dx: 10, dy: -4, alpha });
    text(pt(3, HI[3]), "doubt", { color: C.plum, dx: 6, dy: -6, alpha: alpha * 0.9 });
    if (next) {
      const said = guessAt(A, next.ja), landed = drop > 0.98;
      text([hx(next.ja), 0, top], `answer ${shown + 1}`, { color: AMBER, weight: 600, align: "center", dy: -10, alpha });
      if (landed) text([hx(next.ja), 0, hz(next.ate)], `${next.ate.toFixed(1)} cm (guessed ${said.toFixed(0)})`, { color: AMBER, weight: 600, dx: 10, dy: 4, alpha });
      text([HW, FLOOR, 0], stage.isPhone() ? `effort ${next.ja.toFixed(2)}` : `its flight · effort ${next.ja.toFixed(2)}`, { color: C.teal, weight: 600, dx: 10, dy: 4, alpha });
    }
    text([0, FLOOR - 1.6, 0], `${shown} answers so far`, { color: C.ink, weight: 600, dy: 22, alpha });
    if (!stage.isPhone()) text([HW, FLOOR - 1.6, 0], "flight seen from above, sideways ×1.6 · a bead every 1.4 s", { color: C.soft, align: "right", dy: 22, alpha });
  }

  const views = [
    { azim: -90, elev: 30, dist: 17, target: [6, -1.6, 1.8], phone: { dist: 15.5, target: [6, -2, 2.2] } },
    { azim: -98, elev: 34, dist: 29, target: [15, 0, 1], phone: { dist: 25, target: [14, 0, 4.5] } }
  ];

  let shown = -1, since = 0;
  K.createStage(section, (stage, p, now) => {
    const phone = stage.isPhone(), b = beat(p), k = Math.round(b);
    if (k !== shown) { shown = k; since = now; }
    const clock = now - since, show = (n) => clamp(1 - Math.abs(b - n) * 2.4);
    stage.spin = K.spinAt(clock); panelBox = null;
    if (hover && phone && now - hover.at > 5000) hover = null;
    const pickV = (v) => ({ ...v, ...(phone && v.phone ? v.phone : {}) });
    const a = pickV(views[Math.floor(b)]), c = pickV(views[Math.min(1, Math.ceil(b))]), m = b - Math.floor(b);
    stage.camera({ azim: lerp(a.azim, c.azim, m), elev: lerp(a.elev, c.elev, m), dist: lerp(a.dist, c.dist, m), target: a.target.map((v, i) => lerp(v, c.target[i], m)), clock });

    // 1. No model: ask, and let each answer reshape the guess.
    if (show(0) > 0.01) guessing(stage, within(p, ...STRETCH[0]), show(0));

    // 2. What it found: a speed pulse early on, nearly no shaking, and better than a sideways step.
    if (show(1) > 0.01) {
      const alpha = show(1), u = hover ? loop(clock, 3000, 600) : ease(within(p, ...STRETCH[1]));
      corridor(stage, alpha);
      if (hover) flyTrial(stage, hover.trial, u, C.teal, { alpha, beads: true, label: "the flight you picked" });
      else {
        flyTrial(stage, CRUISE, u, C.alert, { alpha, lane: 2.4, beads: true, label: "steady cruise", dy: -28 });
        flyTrial(stage, KNEE, u, C.teal, { alpha, lane: -2.4, beads: true, label: "BoTorch's pick: fast, then slower", dy: 34 });
      }
      chart(stage, ALL, { alpha, knee: 1, rings: false, chosen: hover ? hover.trial : null });
    }
  });
})();
