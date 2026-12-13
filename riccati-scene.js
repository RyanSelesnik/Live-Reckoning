// How-to-move scene: a forecast, not a flight. The real quadrotor waits at the start; everything
// ahead of it is imagined and drawn ghosted or dashed. The 2D toy recursion is unrolled into the
// future one step at a time, in 3D and as algebra.
// Forward: predict (+Q), then look (U). The score tr P is drawn as what it is: the area of the
// squares on the ellipse's two half-axes. Backward: sensitivities. Then gradient steps.
(() => {
  "use strict";
  const S = window.Scene3D, K = window.StoryKit, story = document.querySelector("#riccati-story");
  if (!S || !K || !story) return;
  const { key, clamp, lerp } = K, C = S.colours, Z = 0.9, N = 5;

  // ---- Bearing-only toy model, as in riccati-explorer.js: [Pxx, Pxy, Pyy]. ----
  const LANDMARK = [10.5, -0.38], XS = [0, 1.8, 3.6, 5.4, 7.2, 8.8, 10], P0 = [0.28, 0, 0.28], Q = 0.022, R = 0.00014, MOTION = 0.018;
  const grow = (P, k = 1) => [P[0] + Q * k, P[1], P[2] + Q * k];
  function look(P, x, y) {
    const dx = LANDMARK[0] - x, dy = LANDMARK[1] - y, r2 = Math.max(0.22, dx * dx + dy * dy), h = [dy / r2, -dx / r2];
    const a = P[0] * h[0] + P[1] * h[1], b = P[1] * h[0] + P[2] * h[1], s = h[0] * a + h[1] * b + R;
    return { P: [Math.max(1e-5, P[0] - a * a / s), P[1] - a * b / s, Math.max(1e-5, P[2] - b * b / s)], A: [[1 - a / s * h[0], -a / s * h[1]], [-b / s * h[0], 1 - b / s * h[1]]] };
  }
  function rollout(ys) {
    const steps = [null]; let P = P0, J = 0;
    for (let k = 1; k <= N; k++) { const before = grow(P), l = look(before, XS[k], ys[k]); P = l.P; J += P[0] + P[2]; steps.push({ before, after: P, A: l.A }); }
    return { steps, J };
  }
  const cost = (ys) => {
    let m = 0; for (let k = 1; k <= N; k++) m += (ys[k - 1] - 2 * ys[k] + ys[k + 1]) ** 2;
    return rollout(ys).J + MOTION * m;
  };
  const gradient = (ys) => ys.map((_, k) => {
    if (k < 1 || k > N) return 0;
    const up = [...ys], down = [...ys]; up[k] += 1e-4; down[k] -= 1e-4; return (cost(up) - cost(down)) / 2e-4;
  });
  const STEPS = 18, flat = Array(7).fill(0), schedule = [flat];
  for (let n = 0; n < STEPS; n++) { const g = gradient(schedule[n]); schedule.push(schedule[n].map((y, k) => clamp(y - 1.15 * g[k], -2.1, 2.1))); }
  const costs = schedule.map((ys) => rollout(ys).J);
  // Sensitivity of the score to each belief, run backwards: L_k = I + Aᵀ L A.
  const sensitivity = []; {
    const run = rollout(flat); sensitivity[N] = [1, 0, 1];
    for (let k = N - 1; k >= 1; k--) {
      const [[a, b], [c, d]] = run.steps[k + 1].A, [p, q, r] = sensitivity[k + 1];
      sensitivity[k] = [1 + a * a * p + 2 * a * c * q + c * c * r, a * b * p + (a * d + b * c) * q + c * d * r, 1 + b * b * p + 2 * b * d * q + d * d * r];
    }
  }

  // ---- The landscape the optimiser descends. ----
  // A path is five numbers, so the true surface has five dimensions. This is the flat slice through
  // the straight path that best contains the real descent: its two main directions (power iteration).
  const dot = (a, b) => a.reduce((t, v, i) => t + v * b[i], 0), inner = (ys) => ys.slice(1, 6);
  const mainDirection = (rows) => {
    let v = [1, 1, 1, 1, 1];
    for (let i = 0; i < 300; i++) { const w = [0, 0, 0, 0, 0]; rows.forEach((q) => { const d = dot(q, v); q.forEach((x, j) => { w[j] += x * d; }); }); const l = Math.hypot(...w); v = w.map((x) => x / l); }
    return v;
  };
  const moves = schedule.slice(1).map(inner), E1 = mainDirection(moves);
  const E2 = mainDirection(moves.map((q) => { const d = dot(q, E1); return q.map((x, j) => x - d * E1[j]); }));
  const heightAt = (u, v) => cost([0, ...E1.map((x, j) => x * u + E2[j] * v), 0]);
  const spots = schedule.map((ys) => [dot(inner(ys), E1), dot(inner(ys), E2)]);
  const walked = spots.reduce((a, q, i) => [...a, i ? a[i - 1] + Math.hypot(q[0] - spots[i - 1][0], q[1] - spots[i - 1][1]) : 0], []);
  // Scroll moves the ball at an even speed over the ground; this returns the (fractional) step it is on.
  const stepAt = (k) => { const d = k * walked[STEPS], i = Math.min(STEPS - 1, Math.max(0, walked.findIndex((w) => w > d) - 1)); return k >= 1 ? STEPS : i + (d - walked[i]) / (walked[i + 1] - walked[i]); };

  const LOW = 1.25, SPAN = { u: 3.1, v: 2.2 }, TURN = -0.42, NU = 72, NV = 48;
  const ground = Array.from({ length: NV + 1 }, (_, j) => Array.from({ length: NU + 1 }, (_, i) => {
    const u = (i / NU * 2 - 1) * SPAN.u, v = (j / NV * 2 - 1) * SPAN.v; return { u, v, h: heightAt(u, v) };
  }));
  const tint = (a, b, k) => `rgb(${[1, 3, 5].map((i) => Math.round(lerp(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), clamp(k)))).join(",")})`;
  // A wander over the landscape: other paths to imagine, starting and ending with flying straight.
  const pathAt = (u, v) => [0, ...E1.map((x, j) => x * u + E2[j] * v), 0];
  const tourU = key([[0, 0], [0.25, -1.9], [0.5, -0.5], [0.75, 1.7], [1, 0]]), tourV = key([[0, 0], [0.25, 0.6], [0.5, -1.3], [0.75, 0.9], [1, 0]]), tourAt = (k) => [tourU(k), tourV(k)];
  let hill = null; // drawn once per size, then reused
  function hillImage(w, h, ratio) {
    if (hill && hill.w === w && hill.h === h && hill.ratio === ratio) return hill;
    const image = document.createElement("canvas"); image.width = Math.round(w * ratio); image.height = Math.round(h * ratio);
    const c = image.getContext("2d"); c.scale(ratio, ratio);
    const s = w / 6.9, depth = Math.min(s * 0.42, h / 8), lift = h * 0.95, ct = Math.cos(TURN), st = Math.sin(TURN);
    const place = (u, v, z) => [w / 2 + (u * ct - v * st) * s, h * 0.66 - (u * st + v * ct) * depth - (z - LOW) * lift];
    const cells = [];
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const q = [ground[j][i], ground[j][i + 1], ground[j + 1][i + 1], ground[j + 1][i]], u = (q[0].u + q[1].u) / 2, v = (q[0].v + q[2].v) / 2;
      const edge = Math.hypot(u / SPAN.u, v / SPAN.v); if (edge < 1) cells.push({ q, edge, far: u * st + v * ct });
    }
    cells.sort((a, b) => b.far - a.far).forEach(({ q, edge }) => {
      const mean = q.reduce((t, g) => t + g.h, 0) / 4, du = (q[1].h - q[0].h) / (q[1].u - q[0].u), dv = (q[3].h - q[0].h) / (q[3].v - q[0].v);
      const light = 0.5 + 0.75 * (du * 0.8 - dv * 0.5), fade = clamp((edge - 0.62) / 0.38) ** 1.3;
      const base = tint("#B9C4C8", "#F1EEE6", (mean - LOW) / 0.42), channels = base.match(/\d+/g).map((v) => clamp(v * lerp(0.84, 1.07, clamp(light)), 0, 255));
      const colour = `rgb(${channels.map((v, i) => Math.round(lerp(v, [250, 249, 246][i], fade))).join(",")})`, at = q.map((g) => place(g.u, g.v, g.h));
      c.beginPath(); at.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.closePath(); c.fillStyle = c.strokeStyle = colour; c.lineWidth = 0.8; c.fill(); c.stroke();
      // Contours every 0.05 m², one short segment per cell.
      const low = Math.min(...q.map((g) => g.h)), high = Math.max(...q.map((g) => g.h));
      for (let z = Math.ceil(low / 0.05) * 0.05; z < high; z += 0.05) {
        const cut = []; q.forEach((g, i) => { const n = q[(i + 1) % 4]; if ((g.h < z) !== (n.h < z)) { const k = (z - g.h) / (n.h - g.h); cut.push([lerp(at[i][0], at[(i + 1) % 4][0], k), lerp(at[i][1], at[(i + 1) % 4][1], k)]); } });
        if (cut.length >= 2) { c.strokeStyle = S.rgba(C.ink, 0.2 * (1 - fade)); c.lineWidth = 0.7; c.beginPath(); c.moveTo(...cut[0]); c.lineTo(...cut[1]); c.stroke(); }
      }
    });
    return (hill = { w, h, ratio, image, place, s });
  }
  function drawHill(stage, box, tune, tour = null) {
    const { ctx } = stage, { image, place } = hillImage(Math.round(box.w), Math.round(box.h), Math.min(2, window.devicePixelRatio || 1));
    const spot = (t) => { const i = Math.min(STEPS - 1, Math.floor(t)), k = t - i; return [lerp(spots[i][0], spots[i + 1][0], k), lerp(spots[i][1], spots[i + 1][1], k)]; };
    const on = (u, v) => place(u, v, heightAt(u, v)), small = box.w < 420, R = small ? 6 : 8.5;
    ctx.save(); ctx.translate(Math.round(box.x), Math.round(box.y)); K.faded(ctx, tour === null ? 1 : clamp((tour - 0.3) / 0.5), () => ctx.drawImage(image, 0, 0, Math.round(box.w), Math.round(box.h)));
    const note = (words, [x, y], align = "center") => { ctx.font = `12px ${S.SANS}`; ctx.textAlign = align; ctx.lineWidth = 4; ctx.strokeStyle = "rgba(250,249,246,.8)"; ctx.strokeText(words, x, y); ctx.fillStyle = C.soft; ctx.fillText(words, x, y); };
    const top = on(0, 0); note("fly straight", [top[0], top[1] - 24]);
    if (tour !== null) {
      // Each path tried so far, standing at the height of its score.
      const past = clamp((1 - tour) / 0.15) * (1 - 0.6 * clamp((tour - 0.3) / 0.5));
      for (let k = 0; k <= tour; k += 1 / 44) { const q = tourAt(k), foot = place(...q, LOW - 0.03), head = on(...q); ctx.strokeStyle = S.rgba(C.plum, 0.28 * past); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(...foot); ctx.lineTo(...head); ctx.stroke(); ctx.fillStyle = S.rgba(C.plum, 0.6 * past); ctx.beginPath(); ctx.arc(...head, 2.2, 0, 7); ctx.fill(); }
      const q = tourAt(tour), foot = place(...q, LOW - 0.03), head = on(...q), dot = stage.linked("dot", 1 - clamp((tour - 0.5) * 4));
      ctx.strokeStyle = C.plum; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(...foot); ctx.lineTo(...head); ctx.stroke();
      ctx.fillStyle = C.plum; ctx.beginPath(); ctx.arc(...head, R * (0.8 + 0.25 * dot), 0, 7); ctx.fill();
      if (Math.hypot(...q) > 0.7) note("this path", [head[0], head[1] - 16]);
      ctx.restore(); return;
    }
    const trail = []; for (let t = 0; t < tune; t += 0.1) trail.push(on(...spot(t))); trail.push(on(...spot(tune)));
    ctx.strokeStyle = S.rgba(C.plum, 0.75); ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.beginPath(); trail.forEach((p, i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p)); ctx.stroke();
    const [x, y] = on(...spot(tune)), i = Math.min(STEPS - 1, Math.floor(tune)), rolled = lerp(walked[i], walked[i + 1], tune - i) * 9;
    ctx.fillStyle = S.rgba(C.ink, 0.22); ctx.beginPath(); ctx.ellipse(x + 3, y + 1, R * 1.05, R * 0.4, 0, 0, 7); ctx.fill();
    const shade = ctx.createRadialGradient(x - R * 0.35, y - R * 1.4, R * 0.1, x, y - R, R * 1.1);
    shade.addColorStop(0, "#C9B5C2"); shade.addColorStop(0.5, C.plum); shade.addColorStop(1, "#4E3A47");
    ctx.fillStyle = shade; ctx.beginPath(); ctx.arc(x, y - R, R, 0, 7); ctx.fill();
    // A seam that turns with the distance travelled, so the ball visibly rolls.
    ctx.strokeStyle = "rgba(250,249,246,.55)"; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.ellipse(x, y - R, Math.abs(Math.cos(rolled)) * R * 0.92, R * 0.92, 0.5, Math.cos(rolled) > 0 ? -Math.PI / 2 : Math.PI / 2, Math.cos(rolled) > 0 ? Math.PI / 2 : Math.PI * 1.5); ctx.stroke();
    ctx.restore();
  }

  // ---- Drawing helpers ----
  const eig = ([a, b, c]) => {
    const m = (a + c) / 2, d = Math.hypot((a - c) / 2, b);
    return { r1: Math.sqrt(Math.max(1e-5, m + d)), r2: Math.sqrt(Math.max(1e-5, m - d)), turn: 0.5 * Math.atan2(2 * b, a - c) };
  };
  const ellipse = ([x, y], P) => {
    const { r1, r2, turn } = eig(P), c = Math.cos(turn), s = Math.sin(turn);
    return Array.from({ length: 48 }, (_, i) => { const u = r1 * Math.cos(i / 24 * Math.PI), v = r2 * Math.sin(i / 24 * Math.PI); return [x + u * c - v * s, y + u * s + v * c, Z]; });
  };
  const SUB = "₀₁₂₃₄₅", mix = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
  const curve = (ys, s) => { // Catmull–Rom through the knots, s ∈ [0, 6]
    const i = clamp(Math.floor(s), 0, 5), t = s - i, at = (a, n) => a[clamp(n, 0, 6)];
    return [XS, ys].map((a) => { const [p, q, r, w] = [at(a, i - 1), at(a, i), at(a, i + 1), at(a, i + 2)]; return 0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - w) * t * t + (3 * q - p - 3 * r + w) * t ** 3); });
  };
  const matrix = (P, cls = "") => `<span class="mat ${cls}">${[P[0], P[1], P[1], P[2]].map((v) => `<b>${(Math.abs(v) < 5e-4 ? 0 : v).toFixed(3)}</b>`).join("")}</span>`;
  const live = Object.fromEntries([...story.querySelectorAll("[data-live]")].map((n) => [n.dataset.live, n]));
  const write = (name, html) => { if (live[name] && live[name].innerHTML !== html) live[name].innerHTML = html; };

  const firstStep = key([[0.085, 0], [0.155, 1]]), restOfSteps = key([[0.18, 1], [0.234, 5]]);
  const track = {
    // Prior, one step ahead, all steps ahead; then back to step one to add the imagined looks.
    drift: (p) => p < 0.17 ? firstStep(p) : restOfSteps(p), reset: key([[0.268, 0], [0.295, 1]]), squares: key([[0.455, 0], [0.525, 1]]),
    close: key([[0, 1], [0.165, 1], [0.21, 0], [0.265, 0], [0.32, 1], [0.555, 1], [0.6, 0]]),
    azim: key([[0, -108], [0.16, -100], [0.25, -98], [0.33, -100], [0.54, -84], [0.7, -88], [0.88, -92], [1, -98]]), elev: key([[0, 50], [0.16, 54], [0.25, 42], [0.33, 56], [0.54, 64], [0.68, 52], [1, 46]]),
    dist: key([[0, 12], [1, 12.5]])
  };
  // The first imagined look fills 0.325–0.43 in close-up; steps two to five follow the trace.
  const forwardAt = (p) => p < 0.575 ? Math.min(0.9999, 0.45 + 0.55 * clamp((p - 0.325) / 0.105)) : 1 + 4 * clamp((p - 0.575) / 0.08);
  const linear = (p, a, b) => clamp((p - a) / (b - a));

  // The unrolled recursion as a strip of beliefs, filled in as the recursion reaches them.
  function strip(stage, box, nodes, backward) {
    const { ctx } = stage, gap = box.w / 10, r = Math.min(24, gap * 0.36);
    nodes.forEach((node, i) => {
      const x = box.x + i * gap, y = box.y, on = node.on;
      if (i) {
        ctx.globalAlpha = 0.2 + 0.8 * on; ctx.strokeStyle = ctx.fillStyle = i % 2 ? C.alert : C.teal; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(x - gap + r + 3, y); ctx.lineTo(x - r - 4, y); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x - r - 2, y); ctx.lineTo(x - r - 7, y - 3); ctx.lineTo(x - r - 7, y + 3); ctx.fill();
        ctx.font = `600 ${gap > 44 ? 11 : 9}px ${S.SANS}`; ctx.textAlign = "center"; ctx.fillText(i % 2 ? "+Q" : "look", x - gap / 2, y - 8);
      }
      ctx.globalAlpha = 0.25 + 0.75 * on; ctx.lineWidth = node.now ? 2.4 : 1.2;
      ctx.fillStyle = "#FFFFFF"; ctx.strokeStyle = node.now ? C.ink : "#CFCDC6"; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
      if (on > 0.02) {
        const e = eig(node.P), k = r / 0.68 * on;
        ctx.save(); ctx.beginPath(); ctx.arc(x, y, r - 1, 0, 7); ctx.clip();
        ctx.beginPath(); ctx.ellipse(x, y, Math.max(1.5, e.r1 * k), Math.max(1.5, e.r2 * k), -e.turn, 0, 7);
        const colour = i % 2 ? C.alert : C.teal; ctx.fillStyle = S.rgba(i ? colour : C.ink, 0.22); ctx.strokeStyle = i ? colour : C.ink; ctx.lineWidth = 1.6; ctx.fill(); ctx.stroke(); ctx.restore();
      }
      ctx.fillStyle = C.ink; ctx.font = `${gap > 44 ? 13 : 10}px "Times New Roman", serif`; ctx.textAlign = "center";
      ctx.fillText(i ? `P${SUB[Math.ceil(i / 2)]}${i % 2 ? "⁻" : "⁺"}` : "P₀", x, y + r + 16);
      // Backward pass: a plum pulse with the size of the sensitivity it carries.
      if (backward !== null && i && i % 2 === 0) {
        const k = i / 2, lit = clamp(backward - (N - k));
        if (lit > 0.02) {
          ctx.globalAlpha = lit; ctx.strokeStyle = ctx.fillStyle = C.plum; ctx.lineWidth = 1.8;
          const top = y - r - 14;
          if (k > 1) { ctx.beginPath(); ctx.moveTo(x - 6, top); ctx.lineTo(lerp(x - 6, x - 2 * gap + 10, clamp(backward - (N - k) - 0.2)), top); ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]); }
          ctx.beginPath(); ctx.arc(x, top, 4.5, 0, 7); ctx.fill();
          ctx.font = `600 ${gap > 44 ? 11 : 9}px ${S.SANS}`; ctx.fillText(`×${((sensitivity[k][0] + sensitivity[k][2]) / 2).toFixed(1)}`, x, top - 9);
        }
      }
      ctx.globalAlpha = 1;
    });
    if (backward === null) {
      ctx.font = `600 11px ${S.SANS}`; ctx.textAlign = "center"; ctx.fillStyle = C.ink; ctx.fillText("now", box.x, box.y - r - 12);
      ctx.textAlign = "left"; ctx.fillStyle = C.soft; ctx.font = `11px ${S.SANS}`; ctx.fillText("forecast →", box.x + gap - r, box.y - r - 12);
    }
  }
  // Coloured one-line formula, shrunk to fit; the newest pieces are bold.
  function formula(stage, x, y, width, pieces) {
    const { ctx } = stage; let size = 21;
    const font = (p) => `${p[2] ? "700 " : ""}${size}px "Times New Roman", serif`;
    const measure = () => pieces.reduce((t, p) => { ctx.font = font(p); return t + ctx.measureText(p[0]).width; }, 0);
    let total = measure(); while (total > width && size > 8) { size -= 0.5; total = measure(); }
    let at = x + (width - total) / 2; ctx.textAlign = "left";
    pieces.forEach((p) => { ctx.font = font(p); ctx.fillStyle = p[1]; ctx.fillText(p[0], at, y); at += ctx.measureText(p[0]).width; });
  }
  function nested(k, half) { // P_k written out in full, after predict (half 0) or look (half 1)
    const inner = [["P₀", C.ink, k === 0]];
    for (let i = 1; i <= k; i++) {
      const last = i === k;
      inner.push([" + Q", C.alert, last && !half]);
      if (!last || half) { inner.unshift([`U${SUB[i]}( `, C.teal, last]); inner.push([" )", C.teal, last]); }
    }
    return [[`P${SUB[k]}${k ? (half ? "⁺" : "⁻") : ""}${k ? "  =  " : ""}`, C.soft, false], ...(k ? inner : [])];
  }

  K.createStage(story, (stage, p, clock) => {
    const { view, ctx, text } = stage, phone = stage.isPhone(), spin = K.spinAt(clock), close = track.close(p);
    const drift = track.drift(p), reset = track.reset(p), forward = forwardAt(p), unfold = track.squares(p);
    const phase = p < 0.3 ? "drift" : p < 0.69 ? "forward" : p < 0.795 ? "explore" : p < 0.885 ? "backward" : "tune";
    const backward = phase === "backward" ? linear(p, 0.805, 0.865) * (N + 0.6) : null, tune = stepAt(linear(p, 0.905, 0.985));
    const n = Math.min(STEPS - 1, Math.floor(tune)), tour = linear(p, 0.7, 0.78), free = phase === "tune" || phase === "explore";
    const ys = phase === "explore" ? pathAt(...tourAt(tour)) : mix(schedule[n], schedule[n + 1], tune - n), run = rollout(ys);
    const step = Math.min(N, Math.floor(forward) + 1), part = forward - step + 1;
    const move = part >= 1 ? 1 : clamp(part / 0.45), squeeze = clamp((part - 0.5) / 0.4);
    const here = phase === "forward" ? [...curve(ys, step - 1 + move * move * (3 - 2 * move)), Z] : [...curve(ys, drift), Z];
    const rise = clamp((p - 0.675) / 0.03), wide = [phone ? 5.3 : 4.9, 0, (phone ? -0.6 : -0.9) - rise * (phone ? 2.2 : 1.1)];
    stage.camera({ azim: track.azim(p), elev: track.elev(p), dist: lerp(track.dist(p) * (phone ? 1.25 : 1), phone ? 2.7 : 3.7, close), target: mix(wide, [phase === "forward" ? here[0] : p < 0.23 ? here[0] * (phone ? 0.6 : 0.7) : XS[1], 0, 0.62], close), clock });
    view.grid({ x: [0, 11, 1], y: [-2, 2, 1] });
    const point = (k) => [XS[k], ys[k], Z], mark = [...LANDMARK, Z];
    view.line(Array.from({ length: 73 }, (_, i) => [...curve(ys, i / 12), Z]), { color: S.rgba(C.ink, free ? 0.85 : 0.4), width: free ? 2.2 : 1.5, dash: [7, 5] });
    view.line([mark, [...LANDMARK, 0]], { color: S.rgba(C.amber, 0.5), dash: [2, 3] });
    // Emphasis shared by the caption words and the picture.
    const bump = (a, b) => clamp((p - a) / 0.015) * clamp((b - p) / 0.015);
    const on = {
      q: stage.linked("q", bump(0.09, 0.26)), sight: stage.linked("sight", bump(0.33, 0.365)), ellipse: stage.linked("ellipse", bump(0.365, 0.44)),
      area: stage.linked("area", Math.max(bump(0.475, 0.56), bump(0.585, 0.68), bump(0.95, 1.02))), arrows: stage.linked("arrows", Math.max(bump(0.805, 0.88), bump(0.895, 0.94)))
    };
    const show = (at, P, colour, strength, dash) => {
      const e = ellipse(at, P); if (!dash) view.fill(e, S.rgba(colour, 0.2 * strength));
      view.line(e, { color: S.rgba(colour, strength), width: dash ? 1.2 : 2 + 1.2 * (colour === C.teal ? on.ellipse : colour === C.alert ? on.q * 0.6 : 0), dash, close: true });
    };
    // tr P as area: one square on each half-axis. Their areas are the eigenvalues, so they sum to the trace.
    const squares = (at, P, amount, strength, labels) => {
      if (amount < 0.02 || strength < 0.02) return;
      const e = eig(P), long = [Math.cos(e.turn), Math.sin(e.turn)], short = [-long[1], long[0]];
      [[long, short, e.r1, "a²", -1], [short, long, e.r2, "b²", -1]].forEach(([u, w, r, name, sign]) => {
        const h = r * amount, q = (i, j) => [at[0] + u[0] * i + w[0] * j * sign, at[1] + u[1] * i + w[1] * j * sign, Z];
        const face = [q(0, 0), q(r, 0), q(r, h), q(0, h)];
        view.fill(face, S.rgba(C.blue, (0.2 + 0.14 * on.area) * strength)); view.line(face, { color: S.rgba(C.blue, 0.85 * strength), width: 1.3, close: true });
        view.line([q(0, 0), q(r, 0)], { color: S.rgba(C.blue, strength), width: 3 });
        if (labels) {
          const s = r > 0.2;
          text(s ? q(r / 2, h / 2) : q(r, h), `${name} = ${(r * r).toFixed(3)} m²`, { color: C.blue, weight: 600, align: s ? "center" : "right", dx: s ? 0 : -12, dy: s ? 4 : -8, alpha: amount * strength });
        }
      });
    };

    let drone = null, ghost = 1, algebra = 1, nodes = Array.from({ length: 11 }, () => ({ P: P0, on: 0 })), pieces = nested(0, 0);
    nodes[0].on = 1;
    if (phase === "drift") {
      // No looks yet: every imagined step only adds Q.
      const fade = 1 - reset, belief = grow(P0, drift);
      // Each future step keeps the starting size inside it, so the shaded ring is all the Q added by then.
      for (let i = 1; i <= Math.floor(drift); i++) {
        const now = eig(P0).r1, then = eig(grow(P0, i)).r1, round = (q, way) => Array.from({ length: 65 }, (_, j) => [XS[i] + q * Math.cos(way * j / 32 * Math.PI), q * Math.sin(way * j / 32 * Math.PI), Z]);
        if (i < drift) { view.fill([...round(then, 1), ...round(now, -1)], S.rgba(C.alert, 0.6 * fade)); view.line(round(now, 1), { color: S.rgba(C.ink, 0.35 * fade), width: 1, close: true }); }
        show([XS[i], 0], grow(P0, i), C.alert, lerp(0.25, 0.5, fade), [4, 4]);
      }
      algebra = fade;
      if (drift > 0.01) {
        drone = here; ghost = 0.42 * fade * clamp(drift * 5);
        const r0 = eig(P0).r1, r1 = eig(belief).r1, ring = (q, way) => Array.from({ length: 65 }, (_, i) => [drone[0] + q * Math.cos(way * i / 32 * Math.PI), drone[1] + q * Math.sin(way * i / 32 * Math.PI), Z]);
        show(drone, P0, C.ink, 0.45 * ghost / 0.42);
        view.fill([...ring(r1, 1), ...ring(r0, -1)], S.rgba(C.alert, 0.85 * fade)); // everything added so far, true scale
        view.line(ring(r1, 1), { color: S.rgba(C.alert, fade), width: 1.6, close: true });
        const push = 0.16 * Math.sin(Math.PI * clamp(drift));
        if (push > 0.03) for (let i = 0; i < 12; i++) { const a = (i + 0.5) / 6 * Math.PI, d = (q) => [drone[0] + Math.cos(a) * q, drone[1] + Math.sin(a) * q, Z]; view.arrow(d(r1 + 0.03), d(r1 + 0.03 + push), C.alert, 1.5); }
        text([drone[0] + r1 * 0.6, drone[1] + r1 * 0.8, Z], "+Q: IMU noise", { color: C.alert, weight: 600, dx: 22, dy: -30, leader: true, alpha: close * fade * clamp(drift * 5 - 0.5) });
      }
      const count = Math.ceil(drift - 0.05), sum = [["P₀", C.ink]]; for (let i = 1; i <= count; i++) sum.push([" + Q", C.alert, i === count]);
      pieces = count > 0 ? [[`P${SUB[count]}  =  `, C.soft], ...sum] : [["P₀", C.ink, true]];
      nodes = null;
      write("prior", matrix(P0)); write("predict", `${matrix(P0)}<i>+ Q =</i>${matrix(grow(P0), "is-warm")}`);
      write("drift", `${matrix(P0)}<i>+ ${Math.max(1, count)} Q =</i>${matrix(grow(P0, Math.max(1, count)), "is-warm")}`);
    } else if (phase === "forward") {
      const k = step, prior = k === 1 ? P0 : run.steps[k - 1].after, now = run.steps[k], grown = mix(prior, now.before, move), enter = clamp((p - 0.3) / 0.02);
      for (let i = k + (squeeze > 0 ? 1 : 0); i <= N; i++) show(point(i), grow(P0, i), C.alert, 0.25, [4, 4]); // the no-look forecast still ahead
      for (let i = 1; i < k; i++) { show(point(i), run.steps[i].before, C.alert, 0.28, [4, 4]); show(point(i), run.steps[i].after, C.teal, 0.8); squares(point(i), run.steps[i].after, 1, 0.9); }
      drone = here; ghost = lerp(0.42, 0.12, unfold * close) * enter; algebra = enter;
      if (squeeze > 0) {
        show(drone, now.before, C.alert, 0.5, [4, 4]);
        const look = part >= 1 ? 1 : Math.sin(Math.min(1, squeeze * 1.4) * Math.PI / 2), fade = lerp(1, 0.3, unfold);
        K.faded(ctx, look * fade, () => { view.line([drone, mark], { color: S.rgba(C.amber, 0.2), width: 7 + 6 * on.sight }); view.line([drone, mark], { color: C.amber, width: 1.8 + on.sight, dash: [9, 6] }); });
        if (k === 1 && squeeze < 1) { // squeezed only across the sightline
          const d = [mark[0] - drone[0], mark[1] - drone[1]], l = Math.hypot(...d), across = [-d[1] / l, d[0] / l], r = eig(mix(now.before, now.after, squeeze)).r2;
          K.faded(ctx, clamp(squeeze * 6), () => [-0.5, -0.25, 0, 0.25, 0.5].forEach((t) => [-1, 1].forEach((side) => { const q = (v) => [drone[0] + d[0] / l * t * 0.8 + across[0] * side * v, drone[1] + d[1] / l * t * 0.8 + across[1] * side * v, Z]; view.arrow(q(r + 0.34), q(r + 0.08), C.teal, 1.8); })));
        }
      }
      const belief = squeeze > 0 ? mix(now.before, now.after, squeeze) : grown;
      const cooled = clamp(squeeze * 4);
      if (cooled < 1) show(drone, belief, C.alert, (1 - cooled) * enter);
      if (cooled > 0) show(drone, belief, C.teal, cooled);
      squares(drone, belief, unfold * (k === 1 ? 1 : squeeze), 1, close > 0.6);
      nodes.forEach((node, i) => {
        if (!i) return; const j = Math.ceil(i / 2), looked = i % 2 === 0; node.P = looked ? run.steps[j].after : run.steps[j].before;
        node.on = j < k ? 1 : j > k ? 0 : looked ? squeeze : move; node.now = j === k && (looked ? squeeze > 0 : squeeze === 0);
      });
      pieces = nested(k, squeeze > 0 ? 1 : 0);
      const e = eig(belief), done = run.steps.slice(1, k + 1).filter((q, i) => i < k - 1 || squeeze === 1);
      if (unfold > 0.02 && p < 0.565) pieces = [["tr P₁⁺  =  ", C.soft], ["a² + b²", C.blue, true], ["  =  area of both squares  =  ", C.soft], [`${(e.r1 ** 2 + e.r2 ** 2).toFixed(3)} m²`, C.blue, true]];
      else if (done.length === N) pieces = [["J  =  ", C.soft], ...done.flatMap((q, i) => [[i ? " + " : "", C.soft], [`tr P${SUB[i + 1]}`, C.blue, true]]), ["  =  all the blue area  =  ", C.soft], [`${run.J.toFixed(2)} m²`, C.blue, true]];
      write("look", `${matrix(run.steps[1].before, "is-warm")}<i>look →</i>${matrix(k > 1 ? run.steps[1].after : mix(run.steps[1].before, run.steps[1].after, squeeze), "is-cool")}`);
      write("trace", `${matrix(run.steps[1].after, "is-trace")}<i>diagonal sum = ${(run.steps[1].after[0] + run.steps[1].after[2]).toFixed(3)} m²</i>`);
      write("sum", `J = ${done.reduce((t, q) => t + q.after[0] + q.after[2], 0).toFixed(2)} m² <small>after ${done.length} ${done.length === 1 ? "look" : "looks"}</small>`);
    } else {
      const g = gradient(ys);
      for (let i = 1; i <= N; i++) {
        show(point(i), run.steps[i].after, C.teal, 0.9); squares(point(i), run.steps[i].after, 1, free ? 0.95 : 0.4);
        view.line([point(i), mark], { color: S.rgba(C.amber, free ? 0.5 : 0.2), width: 1.2 });
        nodes[2 * i - 1] = { P: run.steps[i].before, on: 1 }; nodes[2 * i] = { P: run.steps[i].after, on: 1 };
        const lit = phase === "tune" ? 1 : phase === "explore" ? 0 : clamp((backward - (N - i)) * 1.5), size = clamp(Math.abs(g[i]) * 4, 0.35, 1.5) * lit;
        if (Math.abs(g[i]) > 0.008 && lit > 0.05) view.arrow(point(i), [XS[i], ys[i] - Math.sign(g[i]) * size, Z], C.plum, 2.4 + 1.4 * on.arrows);
      }
      if (phase === "backward") {
        const k = clamp(N - Math.floor(backward), 1, N);
        nodes[2 * k].now = true;
        pieces = [["I", C.plum, k === N]];
        for (let i = N; i > k; i--) pieces = [["I + ", C.plum, i === k + 1], [`A${SUB[i]}ᵀ( `, C.teal, i === k + 1], ...pieces, [` )A${SUB[i]}`, C.teal, i === k + 1]];
        pieces.unshift([`∂J/∂P${SUB[k]}  =  `, C.soft]);
      } else if (phase === "tune") { drone = [...curve(ys, K.still ? 3 : clock / 1000 % 6), Z]; ghost = 0.42; }
      write("score", `J = ${run.J.toFixed(2)} m² <small>for this path</small>`);
      write("cost", `J = ${run.J.toFixed(2)} m² <small>${tune > 0.5 ? `−${(100 * (1 - run.J / costs[0])).toFixed(0)}% after ${Math.round(tune)} steps` : "straight path"}</small>`);
    }
    // The real quadrotor, still waiting at the start with its prior.
    const size = lerp(1.15, 0.8, close), level = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], start = [0, 0, Z];
    const present = p < 0.23 ? 1 : 1 - close; // out of the way while the camera studies one future step
    K.faded(ctx, present, () => stage.drawModel({ p: start, R: level }, size, 0, { amount: 0 }, spin * 0.25)); if (present > 0.02) show(start, P0, C.ink, 0.9 * present);
    text(start, "now", { weight: 700, align: "center", alpha: present, dy: lerp(38, phone ? 62 : 128, close) });
    const ahead = phase === "drift" ? Math.max(1, Math.ceil(drift - 0.05)) : step;
    if (drone && phase !== "tune") text(drone, close > 0.5 ? `imagined, ${ahead} ${ahead === 1 ? "step" : "steps"} ahead` : "imagined", { color: C.soft, align: "center", dy: close > 0.5 && !phone ? 128 : phone ? (close > 0.5 ? 62 : -36) : -42, alpha: ghost / 0.42 * (1 - unfold * close) * (phase === "forward" && step === 1 ? clamp(1 - squeeze * 8) : 1) });
    if (drone) K.faded(ctx, ghost, () => stage.drawModel({ p: drone, R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, size, 0, { amount: 0 }, spin));
    if (close < 0.5) { view.dot(mark, 6, C.amber, "#FFFFFF"); text(mark, "landmark", { color: "#86683A", dx: 4, dy: -14, weight: 600, align: "center" }); }
    else if (squeeze > 0 && unfold < 0.5) text([3.1, -0.1, Z], "imagined look →", { color: "#86683A", weight: 600, dy: -12, align: "center" });

    if (close < 1) for (let i = 1; i <= N; i++) text(point(i), `+${i}`, { color: C.soft, dy: -24, align: "center", alpha: 0.8 * (1 - close) * (phase === "drift" ? clamp((p - 0.17) / 0.03) : 1) });

    // Algebra under the picture: strip of beliefs and the same thing written out.
    const box = phone ? { x: 24, w: view.w - 48, y: view.h * 0.82 } : { x: view.w * 0.46, w: view.w * 0.49, y: view.h * 0.775 };
    if (free) {
      drawHill(stage, phone ? { x: 0, y: view.h * 0.47, w: view.w, h: view.h * 0.53 } : { x: view.w * 0.44, y: view.h * 0.54, w: view.w * 0.53, h: view.h * 0.43 }, tune, phase === "explore" ? tour : null);
    } else {
      if (nodes && algebra > 0.5) strip(stage, box, nodes, backward);
      K.faded(ctx, algebra, () => formula(stage, box.x - 10, nodes ? box.y + (phone ? 50 : 72) : box.y, box.w + 20, pieces));
    }
  });
})();
