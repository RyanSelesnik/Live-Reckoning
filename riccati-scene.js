// How-to-move scene: the 2D toy recursion unrolled one step at a time, in 3D and as algebra.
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

  const track = {
    drift: key([[0.04, 0], [0.18, 5]]), reset: key([[0.19, 0], [0.22, 1]]), squares: key([[0.48, 0], [0.55, 1]]),
    close: key([[0.22, 0], [0.28, 1], [0.58, 1], [0.64, 0]]),
    azim: key([[0, -112], [0.2, -98], [0.3, -100], [0.56, -84], [0.72, -84], [0.84, -92], [1, -98]]), elev: key([[0, 30], [0.2, 42], [0.3, 56], [0.56, 64], [0.7, 52], [1, 46]]),
    dist: key([[0, 10.5], [0.22, 12], [1, 12.5]])
  };
  // First step fills 0.24–0.45 in close-up; the other four follow once the trace is explained.
  const forwardAt = (p) => p < 0.6 ? Math.min(0.9999, clamp((p - 0.24) / 0.21)) : 1 + 4 * clamp((p - 0.6) / 0.085);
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
    const phase = p < 0.225 ? "drift" : p < 0.73 ? "forward" : p < 0.855 ? "backward" : "tune";
    const backward = phase === "backward" ? linear(p, 0.74, 0.83) * (N + 0.6) : null, tune = linear(p, 0.87, 0.98) * STEPS;
    const n = Math.min(STEPS - 1, Math.floor(tune)), ys = mix(schedule[n], schedule[n + 1], tune - n), run = rollout(ys);
    const step = Math.min(N, Math.floor(forward) + 1), part = forward - step + 1;
    const move = part >= 1 ? 1 : clamp(part / 0.45), squeeze = clamp((part - 0.5) / 0.4);
    const here = phase === "forward" ? [...curve(ys, step - 1 + move * move * (3 - 2 * move)), Z] : [...curve(ys, drift), Z];
    const wide = [phone ? 5.3 : 4.9, 0, phone ? -0.6 : -0.9];
    stage.camera({ azim: track.azim(p), elev: track.elev(p), dist: lerp(track.dist(p) * (phone ? 1.25 : 1), phone ? 2.7 : 3.7, close), target: mix(wide, [phase === "forward" ? here[0] : lerp(XS[1], 0, close), 0, 0.62], close), clock });
    view.grid({ x: [0, 11, 1], y: [-2, 2, 1] });
    const point = (k) => [XS[k], ys[k], Z], mark = [...LANDMARK, Z];
    view.line(Array.from({ length: 73 }, (_, i) => [...curve(ys, i / 12), Z]), { color: S.rgba(C.ink, phase === "tune" ? 0.9 : 0.35), width: phase === "tune" ? 2.4 : 1.4 });
    view.line([mark, [...LANDMARK, 0]], { color: S.rgba(C.amber, 0.5), dash: [2, 3] });
    const show = (at, P, colour, strength, dash) => {
      const e = ellipse(at, P); if (!dash) view.fill(e, S.rgba(colour, 0.2 * strength));
      view.line(e, { color: S.rgba(colour, strength), width: dash ? 1.2 : 2.2, dash, close: true });
    };
    // tr P as area: one square on each half-axis. Their areas are the eigenvalues, so they sum to the trace.
    const squares = (at, P, amount, strength, labels) => {
      if (amount < 0.02 || strength < 0.02) return;
      const e = eig(P), long = [Math.cos(e.turn), Math.sin(e.turn)], short = [-long[1], long[0]];
      [[long, short, e.r1, "a²", -1], [short, long, e.r2, "b²", -1]].forEach(([u, w, r, name, sign]) => {
        const h = r * amount, q = (i, j) => [at[0] + u[0] * i + w[0] * j * sign, at[1] + u[1] * i + w[1] * j * sign, Z];
        const face = [q(0, 0), q(r, 0), q(r, h), q(0, h)];
        view.fill(face, S.rgba(C.blue, 0.26 * strength)); view.line(face, { color: S.rgba(C.blue, 0.85 * strength), width: 1.3, close: true });
        view.line([q(0, 0), q(r, 0)], { color: S.rgba(C.blue, strength), width: 3 });
        if (labels) {
          const s = r > 0.2;
          text(s ? q(r / 2, h / 2) : q(r, h), `${name} = ${(r * r).toFixed(3)} m²`, { color: C.blue, weight: 600, align: s ? "center" : "right", dx: s ? 0 : -12, dy: s ? 4 : -8, alpha: amount * strength });
        }
      });
    };

    let drone = null, ghost = 1, nodes = Array.from({ length: 11 }, () => ({ P: P0, on: 0 })), pieces = nested(0, 0);
    nodes[0].on = 1;
    if (phase === "drift") {
      // No looks at all: every step only adds Q.
      const fade = 1 - reset, k = Math.min(N - 1, Math.floor(drift)), f = drift - k;
      for (let i = 0; i <= Math.floor(drift); i++) show([XS[i], 0], grow(P0, i), C.alert, 0.45 * fade, [4, 4]);
      drone = here; show(drone, grow(P0, drift), C.alert, fade);
      const count = Math.ceil(drift - 0.05), sum = [["P₀", C.ink]]; for (let i = 1; i <= count; i++) sum.push([" + Q", C.alert, i === count]);
      pieces = count > 0 ? [[`P${SUB[count]}  =  `, C.soft], ...sum] : [["P₀", C.ink, true]];
      nodes = null;
      write("drift", `${matrix(grow(P0, k))}<i>+ Q =</i>${matrix(grow(P0, k + f), "is-warm")}`);
    } else if (phase === "forward") {
      const k = step, prior = k === 1 ? P0 : run.steps[k - 1].after, now = run.steps[k], grown = mix(prior, now.before, move);
      for (let i = 1; i < k; i++) { show(point(i), run.steps[i].before, C.alert, 0.28, [4, 4]); show(point(i), run.steps[i].after, C.teal, 0.8); squares(point(i), run.steps[i].after, 1, 0.9); }
      drone = here; ghost = lerp(1, 0.12, unfold * close);
      if (k === 1 && squeeze === 0) {
        // Q itself, at true size, is absorbed by the belief: the same push in every direction.
        const push = Math.sin(Math.PI * clamp(move));
        show(drone, P0, C.ink, 0.35, [4, 4]);
        const away = 1 - move, q = [drone[0] + 0.9 * away, drone[1] + 0.5 * away];
        if (move < 0.96) { show(q, [Q, 0, Q], C.alert, 0.9); text([...q, Z], "Q", { color: C.alert, weight: 700, dy: 34, align: "center" }); }
        for (let i = 0; i < 12; i++) { const a = i / 6 * Math.PI, d = [Math.cos(a), Math.sin(a)], r = eig(grown).r1; if (push > 0.1) view.arrow([drone[0] + d[0] * r, drone[1] + d[1] * r, Z], [drone[0] + d[0] * (r + 0.2 * push), drone[1] + d[1] * (r + 0.2 * push), Z], C.alert, 1.6); }
      }
      if (squeeze > 0) {
        show(drone, now.before, C.alert, 0.5, [4, 4]);
        const look = part >= 1 ? 1 : Math.sin(Math.min(1, squeeze * 1.4) * Math.PI / 2), fade = lerp(1, 0.3, unfold);
        K.faded(ctx, look * fade, () => { view.line([drone, mark], { color: S.rgba(C.amber, 0.2), width: 8 }); view.line([drone, mark], { color: C.amber, width: 2 }); });
        if (k === 1 && squeeze < 1) { // squeezed only across the sightline
          const d = [mark[0] - drone[0], mark[1] - drone[1]], l = Math.hypot(...d), across = [-d[1] / l, d[0] / l], r = eig(mix(now.before, now.after, squeeze)).r2;
          [-0.5, -0.25, 0, 0.25, 0.5].forEach((t) => [-1, 1].forEach((side) => { const q = (v) => [drone[0] + d[0] / l * t * 0.8 + across[0] * side * v, drone[1] + d[1] / l * t * 0.8 + across[1] * side * v, Z]; view.arrow(q(r + 0.34), q(r + 0.08), C.teal, 1.8); }));
        }
      }
      const belief = squeeze > 0 ? mix(now.before, now.after, squeeze) : grown;
      show(drone, belief, squeeze > 0 ? C.teal : C.alert, 1);
      squares(drone, belief, unfold * (k === 1 ? 1 : squeeze), 1, close > 0.6);
      nodes.forEach((node, i) => {
        if (!i) return; const j = Math.ceil(i / 2), looked = i % 2 === 0; node.P = looked ? run.steps[j].after : run.steps[j].before;
        node.on = j < k ? 1 : j > k ? 0 : looked ? squeeze : move; node.now = j === k && (looked ? squeeze > 0 : squeeze === 0);
      });
      pieces = nested(k, squeeze > 0 ? 1 : 0);
      const e = eig(belief), done = run.steps.slice(1, k + 1).filter((q, i) => i < k - 1 || squeeze === 1);
      if (unfold > 0.02 && p < 0.59) pieces = [["tr P₁⁺  =  ", C.soft], ["a² + b²", C.blue, true], ["  =  area of both squares  =  ", C.soft], [`${(e.r1 ** 2 + e.r2 ** 2).toFixed(3)} m²`, C.blue, true]];
      else if (done.length === N) pieces = [["J  =  ", C.soft], ...done.flatMap((q, i) => [[i ? " + " : "", C.soft], [`tr P${SUB[i + 1]}`, C.blue, true]]), ["  =  all the blue area  =  ", C.soft], [`${run.J.toFixed(2)} m²`, C.blue, true]];
      write("predict", `${matrix(P0)}<i>+ Q =</i>${matrix(k > 1 || squeeze ? run.steps[1].before : grown, "is-warm")}`);
      write("look", `${matrix(run.steps[1].before, "is-warm")}<i>look →</i>${matrix(k > 1 ? run.steps[1].after : mix(run.steps[1].before, run.steps[1].after, squeeze), "is-cool")}`);
      write("trace", `${matrix(run.steps[1].after, "is-trace")}<i>diagonal sum = ${(run.steps[1].after[0] + run.steps[1].after[2]).toFixed(3)} m²</i>`);
      write("sum", `J = ${done.reduce((t, q) => t + q.after[0] + q.after[2], 0).toFixed(2)} m² <small>after ${done.length} ${done.length === 1 ? "look" : "looks"}</small>`);
    } else {
      const g = gradient(ys);
      for (let i = 1; i <= N; i++) {
        show(point(i), run.steps[i].after, C.teal, 0.9); squares(point(i), run.steps[i].after, 1, phase === "tune" ? 0.95 : 0.4);
        view.line([point(i), mark], { color: S.rgba(C.amber, phase === "tune" ? 0.5 : 0.2), width: 1.2 });
        nodes[2 * i - 1] = { P: run.steps[i].before, on: 1 }; nodes[2 * i] = { P: run.steps[i].after, on: 1 };
        const lit = phase === "tune" ? 1 : clamp((backward - (N - i)) * 1.5), size = clamp(Math.abs(g[i]) * 4, 0.35, 1.5) * lit;
        if (Math.abs(g[i]) > 0.008 && lit > 0.05) view.arrow(point(i), [XS[i], ys[i] - Math.sign(g[i]) * size, Z], C.plum, 3);
      }
      if (phase === "backward") {
        const k = clamp(N - Math.floor(backward), 1, N);
        nodes[2 * k].now = true;
        pieces = [["I", C.plum, k === N]];
        for (let i = N; i > k; i--) pieces = [["I + ", C.plum, i === k + 1], [`A${SUB[i]}ᵀ( `, C.teal, i === k + 1], ...pieces, [` )A${SUB[i]}`, C.teal, i === k + 1]];
        pieces.unshift([`∂J/∂P${SUB[k]}  =  `, C.soft]);
      } else drone = [...curve(ys, K.still ? 3 : clock / 1000 % 6), Z];
      write("cost", `J = ${run.J.toFixed(2)} m² <small>${tune > 0.5 ? `−${(100 * (1 - run.J / costs[0])).toFixed(0)}% after ${Math.round(tune)} steps` : "straight path"}</small>`);
    }
    if (drone) K.faded(ctx, ghost, () => stage.drawModel({ p: drone, R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, lerp(1.15, 0.8, close), 0, { amount: 0 }, spin));
    if (close < 0.5) { view.dot(mark, 6, C.amber, "#FFFFFF"); text(mark, "landmark", { color: "#86683A", dx: 4, dy: -14, weight: 600, align: "center" }); }
    else if (squeeze > 0 && unfold < 0.5) text([3.1, -0.1, Z], "to the landmark →", { color: "#86683A", weight: 600, dy: -12, align: "center" });

    // Algebra under the picture: strip of beliefs and the same thing written out.
    const box = phone ? { x: 24, w: view.w - 48, y: view.h * 0.82 } : { x: view.w * 0.46, w: view.w * 0.49, y: view.h * 0.775 };
    if (phase === "tune") {
      // J over the gradient steps, stacked from the five blue areas.
      const height = phone ? 70 : 100, base = box.y + (phone ? 24 : 56), x = (i) => box.x + i / STEPS * box.w;
      const parts = (i) => { const a = Math.min(STEPS - 1, Math.floor(i)), r = rollout(mix(schedule[a], schedule[a + 1], i - a)); return r.steps.slice(1).map((q) => q.after[0] + q.after[2]); };
      const samples = []; for (let i = 0; i <= tune + 1e-6; i += 0.5) samples.push([i, parts(i)]); samples.push([tune, parts(tune)]);
      const y = (v) => base - v / costs[0] * height, upTo = (a, m) => a.slice(0, m).reduce((t, v) => t + v, 0);
      for (let m = 0; m < N; m++) {
        ctx.beginPath(); samples.forEach(([i, a], j) => j ? ctx.lineTo(x(i), y(upTo(a, m + 1))) : ctx.moveTo(x(i), y(upTo(a, m + 1))));
        [...samples].reverse().forEach(([i, a]) => ctx.lineTo(x(i), y(upTo(a, m)))); ctx.closePath();
        ctx.fillStyle = S.rgba(C.blue, 0.14 + 0.06 * (m % 2)); ctx.fill(); ctx.strokeStyle = S.rgba(C.blue, m === N - 1 ? 1 : 0.35); ctx.lineWidth = m === N - 1 ? 2.2 : 0.8; ctx.stroke();
        if (!phone) { const a = samples[0][1]; ctx.fillStyle = C.blue; ctx.font = `600 10px ${S.SANS}`; ctx.textAlign = "right"; ctx.fillText(`tr P${SUB[m + 1]}`, x(0) - 7, y((upTo(a, m) + upTo(a, m + 1)) / 2) + 3); }
      }
      ctx.fillStyle = C.blue; ctx.font = `600 12px ${S.SANS}`; ctx.textAlign = tune > 14 ? "right" : "left"; ctx.fillText(`J = ${run.J.toFixed(2)} m²`, x(tune) + (tune > 14 ? 0 : 8), y(run.J) - 8);
      ctx.fillStyle = C.soft; ctx.font = `12px ${S.SANS}`; ctx.textAlign = "center"; ctx.fillText("gradient steps", box.x + box.w / 2, base + 18);
    } else {
      if (nodes) strip(stage, box, nodes, backward);
      formula(stage, box.x - 10, nodes ? box.y + (phone ? 50 : 72) : box.y, box.w + 20, pieces);
    }
  });
})();
