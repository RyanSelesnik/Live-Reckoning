(() => {
  "use strict";

  const root = document.querySelector("#riccati-story");
  if (!root) return;

  const NS = "http://www.w3.org/2000/svg";
  const dagSvg = root.querySelector("#riccati-dag");
  const trajSvg = root.querySelector("#riccati-traj");
  const stageButtons = [...root.querySelectorAll("[data-riccati-stage]")];
  const eqRows = [...root.querySelectorAll("[data-riccati-term]")];
  const optControls = root.querySelector(".riccati-opt-controls");
  const stepBtn = root.querySelector("#riccati-step");
  const playBtn = root.querySelector("#riccati-play");
  const resetBtn = root.querySelector("#riccati-reset");
  const iterOut = root.querySelector("#riccati-iter");
  const costOut = root.querySelector("#riccati-cost-live");

  // 2D bearing-only Kalman-Riccati model (5 interior knots from (0,0) to (10,0))
  const defaultLandmark = { x: 10.5, y: -0.38 };
  const landmark = { ...defaultLandmark };
  const xs = [0, 1.8, 3.6, 5.4, 7.2, 8.8, 10.0];
  const P0 = [0.28, 0, 0.28]; // [Pxx, Pxy, Pyy]
  const Q = 0.022;
  const R = 0.00014;
  const lambdaMotion = 0.018;

  let ys = [0, 0, 0, 0, 0, 0, 0];
  let stage = "observe"; // "predict" | "observe" | "differentiate" | "optimise"
  let hoveredKnot = null; // 1..5 or null
  let activeDrag = null; // { type: "knot", k } | { type: "landmark" } | null
  let hoveredTerm = null; // "predict" | "innovation" | "update" | "cost" | "grad" | "pose" | null
  let iteration = 0;
  let playingOpt = false;
  let optTimer = null;

  const el = (tag, attrs = {}, text = "") => {
    const node = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    if (text) node.textContent = text;
    return node;
  };
  const clear = (node) => { while (node.lastChild) node.lastChild.remove(); };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function rollout(yVec, observe = true) {
    let P = [...P0];
    const steps = [];
    let Jp = 0;
    for (let k = 1; k <= 5; k += 1) {
      const Pm = [P[0] + Q, P[1], P[2] + Q];
      const dx = landmark.x - xs[k];
      const dy = landmark.y - yVec[k];
      const r2 = Math.max(0.22, dx * dx + dy * dy);
      const hx = dy / r2;
      const hy = -dx / r2;
      const PHx = Pm[0] * hx + Pm[1] * hy;
      const PHy = Pm[1] * hx + Pm[2] * hy;
      const S = hx * PHx + hy * PHy + R;
      const Pp = observe ? [
        Math.max(1e-5, Pm[0] - (PHx * PHx) / S),
        Pm[1] - (PHx * PHy) / S,
        Math.max(1e-5, Pm[2] - (PHy * PHy) / S)
      ] : [...Pm];
      const trace = Pp[0] + Pp[2];
      Jp += trace;
      steps.push({ k, x: xs[k], y: yVec[k], Pm, Pp, S, H: [hx, hy], trace });
      P = Pp;
    }
    return { steps, Jp };
  }

  function motionCost(yVec) {
    let m = 0;
    for (let k = 1; k <= 5; k += 1) {
      const d2 = yVec[k - 1] - 2 * yVec[k] + yVec[k + 1];
      m += d2 * d2;
    }
    return m;
  }

  function computeGradient(yVec) {
    const eps = 1e-4;
    const grad = [0, 0, 0, 0, 0, 0, 0];
    for (let k = 1; k <= 5; k += 1) {
      const yp = [...yVec]; yp[k] += eps;
      const ym = [...yVec]; ym[k] -= eps;
      const fp = rollout(yp, true).Jp + lambdaMotion * motionCost(yp);
      const fm = rollout(ym, true).Jp + lambdaMotion * motionCost(ym);
      grad[k] = (fp - fm) / (2 * eps);
    }
    return grad;
  }

  // Eigen-decomposition of symmetric 2x2 matrix [a, b, c] for SVG ellipse
  function ellipseParams(P) {
    const a = P[0], b = P[1], c = P[2];
    const halfTrace = 0.5 * (a + c);
    const diff = 0.5 * (a - c);
    const disc = Math.sqrt(diff * diff + b * b);
    const l1 = Math.max(1e-5, halfTrace + disc);
    const l2 = Math.max(1e-5, halfTrace - disc);
    const angleRad = 0.5 * Math.atan2(2 * b, a - c);
    return { r1: Math.sqrt(l1), r2: Math.sqrt(l2), angleDeg: (angleRad * 180) / Math.PI };
  }

  function isTermActive(term) {
    if (hoveredTerm) return hoveredTerm === term;
    if (stage === "predict") return term === "predict" || term === "cost";
    if (stage === "observe") return term === "innovation" || term === "update" || term === "cost";
    if (stage === "differentiate") return term === "grad" || term === "cost" || term === "pose";
    return term === "grad" || term === "update" || term === "cost";
  }

  function drawDag(result, grad) {
    clear(dagSvg);
    const W = 980, H = 160;
    const showObs = stage !== "predict";
    const showGrad = stage === "differentiate" || stage === "optimise";

    const defs = el("defs");
    const addMarker = (id, color) => {
      const m = el("marker", {
        id, viewBox: "0 0 8 8", refX: 7, refY: 4,
        markerWidth: 6, markerHeight: 6, orient: "auto"
      });
      m.append(el("path", { d: "M0 0.5 L7.5 4 L0 7.5 Z", fill: color }));
      defs.append(m);
    };
    addMarker("dag-arr-blue", "#0f766e");
    addMarker("dag-arr-ochre", "#b85d19");
    addMarker("dag-arr-muted", "#94a3b8");
    addMarker("dag-arr-grad", "#7a3e65");
    dagSvg.append(defs);

    // P0 start pill on the far left
    dagSvg.append(
      el("rect", { x: 8, y: 74, width: 42, height: 28, rx: 3, class: "dag-box dag-p0" }),
      el("text", { x: 29, y: 92, "text-anchor": "middle", class: "dag-sym" }, "P₀⁺")
    );

    const cellW = 158;
    const startX = 68;
    const yPose = 28;
    const yBel = 88;
    const yCostBar = 142;

    // Horizontal collector line to J_P
    const jx = startX + 5 * cellW + 30;
    dagSvg.append(
      el("line", {
        x1: startX + 106, y1: yCostBar, x2: jx, y2: yCostBar,
        class: `dag-edge ${isTermActive("cost") ? "is-lit" : ""}`
      }),
      el("line", {
        x1: jx, y1: yCostBar, x2: jx, y2: yBel + 24,
        class: `dag-edge ${isTermActive("cost") ? "is-lit" : ""}`,
        "marker-end": "url(#dag-arr-muted)"
      })
    );

    // Arrow from P0 into knot 1
    dagSvg.append(el("line", {
      x1: 50, y1: yBel, x2: startX + 4, y2: yBel,
      class: `dag-edge dag-edge-blue ${isTermActive("predict") ? "is-lit" : ""}`,
      "marker-end": "url(#dag-arr-blue)"
    }));

    result.steps.forEach((s, i) => {
      const cx = startX + i * cellW;
      const isKnotLit = hoveredKnot === s.k;
      const group = el("g", {
        class: `dag-cell ${isKnotLit ? "is-knot-lit" : ""}`,
        "data-knot": String(s.k)
      });

      // Invisible hover backdrop for knot k
      group.append(el("rect", {
        x: cx - 2, y: 4, width: cellW - 8, height: H - 8, rx: 4,
        class: "dag-cell-bg"
      }));

      // Top node: pose/control X_k (y_k)
      const poseLit = isTermActive("pose") || isKnotLit;
      const poseG = el("g", { class: `dag-node ${poseLit ? "is-lit" : ""}`, "data-term": "pose" });
      poseG.append(
        el("rect", { x: cx + 52, y: yPose - 13, width: 52, height: 24, rx: 3, class: "dag-box dag-pose" }),
        el("text", { x: cx + 78, y: yPose + 3, "text-anchor": "middle", class: "dag-sym" }, `X${sub(s.k)}`)
      );
      group.append(poseG);

      // Predict node P_k^-
      const predLit = isTermActive("predict") || isKnotLit;
      const predG = el("g", { class: `dag-node ${predLit ? "is-lit" : ""}`, "data-term": "predict" });
      predG.append(
        el("rect", { x: cx + 6, y: yBel - 14, width: 46, height: 28, rx: 3, class: "dag-box dag-predict" }),
        el("text", { x: cx + 29, y: yBel + 4, "text-anchor": "middle", class: "dag-sym dag-sym-blue" }, `P${sub(s.k)}⁻`)
      );
      group.append(predG);

      // Arrow P_k^- -> P_k^+
      group.append(el("line", {
        x1: cx + 52, y1: yBel, x2: cx + 80, y2: yBel,
        class: `dag-edge dag-edge-blue ${showObs && isTermActive("update") ? "is-lit" : ""}`,
        "marker-end": "url(#dag-arr-blue)"
      }));

      // Camera Jacobian H_k arrow from X_k down into P_k^+
      if (showObs) {
        const obsLit = isTermActive("innovation") || isTermActive("update") || isKnotLit;
        const obsG = el("g", { class: `dag-node ${obsLit ? "is-lit" : ""}`, "data-term": "innovation" });
        obsG.append(
          el("line", {
            x1: cx + 92, y1: yPose + 11, x2: cx + 102, y2: yBel - 16,
            class: `dag-edge dag-edge-ochre ${obsLit ? "is-lit" : ""}`,
            "marker-end": "url(#dag-arr-ochre)"
          }),
          el("text", { x: cx + 112, y: yPose + 32, class: "dag-mini dag-mini-ochre" }, `H${sub(s.k)},S${sub(s.k)}`)
        );
        group.append(obsG);
      }

      // Posterior node P_k^+
      const updLit = (showObs && isTermActive("update")) || isKnotLit;
      const updG = el("g", { class: `dag-node ${updLit ? "is-lit" : ""}`, "data-term": "update" });
      updG.append(
        el("rect", {
          x: cx + 82, y: yBel - 14, width: 48, height: 28, rx: 3,
          class: `dag-box ${showObs ? "dag-update" : "dag-predict-dim"}`
        }),
        el("text", { x: cx + 106, y: yBel + 4, "text-anchor": "middle", class: "dag-sym dag-sym-blue" }, showObs ? `P${sub(s.k)}⁺` : `P${sub(s.k)}⁻`)
      );
      group.append(updG);

      // Cost tap down to sum bar
      const tapX = cx + 106;
      group.append(
        el("line", {
          x1: tapX, y1: yBel + 14, x2: tapX, y2: yCostBar,
          class: `dag-edge ${isTermActive("cost") ? "is-lit" : ""}`
        }),
        el("text", { x: tapX + 4, y: yCostBar - 6, class: "dag-mini" }, `${s.trace.toFixed(2)}`)
      );

      // Forward arrow to next knot P_{k+1}^-
      if (i < 4) {
        group.append(el("line", {
          x1: cx + 130, y1: yBel, x2: cx + cellW + 4, y2: yBel,
          class: `dag-edge dag-edge-blue ${isTermActive("predict") ? "is-lit" : ""}`,
          "marker-end": "url(#dag-arr-blue)"
        }));
      }

      // Reverse-mode differentiation arrows (steps 3 & 4)
      if (showGrad) {
        const gLit = isTermActive("grad") || isKnotLit;
        const gradG = el("g", { class: `dag-node ${gLit ? "is-lit" : ""}`, "data-term": "grad" });
        // Backprop from cost line up to P_k^+ and across to X_k
        gradG.append(
          el("path", {
            d: `M${tapX - 8} ${yCostBar - 2} L${tapX - 8} ${yBel + 16}`,
            class: "dag-grad-edge", "marker-end": "url(#dag-arr-grad)"
          }),
          el("path", {
            d: `M${cx + 88} ${yBel - 14} Q${cx + 68} ${yBel - 32} ${cx + 72} ${yPose + 13}`,
            class: "dag-grad-edge", "marker-end": "url(#dag-arr-grad)"
          })
        );
        if (i < 4) {
          // Reverse pass through Riccati chain from k+1 back to k
          gradG.append(el("path", {
            d: `M${cx + cellW + 4} ${yBel + 10} Q${cx + 144} ${yBel + 22} ${cx + 131} ${yBel + 10}`,
            class: "dag-grad-edge", "marker-end": "url(#dag-arr-grad)"
          }));
        }
        const gVal = -grad[s.k];
        const mag = Math.abs(gVal) > 0.005 ? `${gVal >= 0 ? "+" : "−"}${Math.abs(gVal).toFixed(2)}` : "0";
        gradG.append(el("text", {
          x: cx + 44, y: yPose + 2, "text-anchor": "end", class: "dag-grad-lbl"
        }, mag));
        group.append(gradG);
      }

      group.addEventListener("pointerenter", () => {
        hoveredKnot = s.k;
        render();
      });
      group.addEventListener("pointerleave", () => {
        hoveredKnot = null;
        render();
      });
      dagSvg.append(group);
    });

    // Terminal scalar objective J_P
    const costG = el("g", { class: `dag-node ${isTermActive("cost") ? "is-lit" : ""}`, "data-term": "cost" });
    const costSym = el("text", { x: jx + 3, y: yBel - 3, "text-anchor": "middle", class: "dag-sym" }, "J");
    costSym.append(el("tspan", { dy: 3, "font-size": 9 }, "P"));
    costG.append(
      el("rect", { x: jx - 36, y: yBel - 22, width: 78, height: 44, rx: 4, class: "dag-box dag-cost" }),
      costSym,
      el("text", { x: jx + 3, y: yBel + 14, "text-anchor": "middle", class: "dag-cost-val" }, `${result.Jp.toFixed(2)} m²`)
    );
    dagSvg.append(costG);

    if (showGrad) {
      // Backward flow arrow + clean white-backed label below collector
      const gradLbl = el("text", { x: jx - 42, y: yCostBar + 11, "text-anchor": "end", class: "dag-grad-lbl dag-grad-lbl-bg" }, "reverse-mode ∂J");
      gradLbl.append(
        el("tspan", { dy: 2.5, "font-size": 8.5 }, "P"),
        el("tspan", { dy: -2.5 }, " / ∂y"),
        el("tspan", { dy: 2.5, "font-size": 8.5 }, "k")
      );
      dagSvg.append(
        el("line", {
          x1: jx - 36, y1: yCostBar + 8, x2: startX + 106, y2: yCostBar + 8,
          class: "dag-grad-edge", "marker-end": "url(#dag-arr-grad)"
        }),
        gradLbl
      );
    }

    // Wire hover on semantic DAG nodes
    dagSvg.querySelectorAll("[data-term]").forEach((node) => {
      node.addEventListener("pointerenter", () => {
        hoveredTerm = node.dataset.term;
        render();
      });
      node.addEventListener("pointerleave", () => {
        hoveredTerm = null;
        render();
      });
    });
  }

  function sub(n) {
    return ["₀", "₁", "₂", "₃", "₄", "₅"][n] || String(n);
  }

  function drawTrajectory(result, grad) {
    clear(trajSvg);
    const W = 640, H = 320;
    const m = { l: 38, r: 44, t: 22, b: 30 };
    const sx = (x) => m.l + ((x + 0.4) / 11.6) * (W - m.l - m.r);
    const sy = (y) => H / 2 - (y / 2.6) * (H / 2 - m.t - 8);
    const pxPerM = (W - m.l - m.r) / 11.6;
    const showObs = stage !== "predict";
    const showGrad = stage === "differentiate" || stage === "optimise";

    const defs = el("defs");
    const mGrad = el("marker", {
      id: "traj-arr-grad", viewBox: "0 0 8 8", refX: 6.5, refY: 4,
      markerWidth: 6.5, markerHeight: 6.5, orient: "auto"
    });
    mGrad.append(el("path", { d: "M0 0.5 L7.5 4 L0 7.5 Z", fill: "#7a3e65" }));
    defs.append(mGrad);
    trajSvg.append(defs);

    // Subtle reference centerline & grid
    trajSvg.append(
      el("line", { x1: sx(0), x2: sx(10.5), y1: sy(0), y2: sy(0), class: "rtraj-baseline" }),
      el("text", { x: m.l, y: 14, class: "rtraj-axis" }, "top-down view · 1σ ellipses · drag any knot or the landmark")
    );

    // Smooth path curve through all 7 points
    const pts = xs.map((x, i) => [sx(x), sy(ys[i])]);
    let dPath = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const c1x = p1[0] + (p2[0] - p0[0]) / 6;
      const c1y = p1[1] + (p2[1] - p0[1]) / 6;
      const c2x = p2[0] - (p3[0] - p1[0]) / 6;
      const c2y = p2[1] - (p3[1] - p1[1]) / 6;
      dPath += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
    trajSvg.append(el("path", {
      d: dPath,
      class: `rtraj-path ${isTermActive("pose") ? "is-lit" : ""}`
    }));

    const lx = sx(landmark.x), ly = sy(landmark.y);

    // Draw ellipses, viewing rays, and gradients for each knot k=1..5
    result.steps.forEach((s) => {
      const px = sx(s.x), py = sy(s.y);
      const isLit = hoveredKnot === s.k;
      const gKnot = el("g", { class: `rtraj-knot-group ${isLit ? "is-knot-lit" : ""}` });

      // Sightline ray (ochre)
      if (showObs) {
        const rayLit = isTermActive("innovation") || isLit;
        gKnot.append(el("line", {
          x1: px, y1: py, x2: lx, y2: ly,
          class: `rtraj-ray ${rayLit ? "is-lit" : ""}`
        }));
      }

      // Predicted ellipse P_k^- (dashed)
      const em = ellipseParams(s.Pm);
      const scaleVis = pxPerM * 1.15;
      const predLit = isTermActive("predict") || isLit;
      gKnot.append(el("ellipse", {
        cx: px, cy: py,
        rx: (em.r1 * scaleVis).toFixed(1),
        ry: (em.r2 * scaleVis).toFixed(1),
        transform: `rotate(${(-em.angleDeg).toFixed(1)} ${px.toFixed(1)} ${py.toFixed(1)})`,
        class: `rtraj-ell-pred ${predLit ? "is-lit" : ""}`
      }));

      // Posterior ellipse P_k^+ (solid shaded blue)
      if (showObs) {
        const ep = ellipseParams(s.Pp);
        const updLit = isTermActive("update") || isLit;
        gKnot.append(el("ellipse", {
          cx: px, cy: py,
          rx: Math.max(2.5, ep.r1 * scaleVis).toFixed(1),
          ry: Math.max(2.5, ep.r2 * scaleVis).toFixed(1),
          transform: `rotate(${(-ep.angleDeg).toFixed(1)} ${px.toFixed(1)} ${py.toFixed(1)})`,
          class: `rtraj-ell-upd ${updLit ? "is-lit" : ""}`
        }));
      }

      // Gradient vector -dJ/dy_k in vermilion
      if (showGrad) {
        const pull = -grad[s.k];
        if (Math.abs(pull) > 0.008) {
          const arrowLen = clamp(Math.abs(pull) * 140, 14, 72);
          const dir = pull >= 0 ? -1 : 1; // SVG y is inverted relative to world y
          const ty = py + dir * arrowLen;
          gKnot.append(el("line", {
            x1: px, y1: py, x2: px, y2: ty.toFixed(1),
            class: `rtraj-grad-arrow ${isTermActive("grad") || isLit ? "is-lit" : ""}`,
            "marker-end": "url(#traj-arr-grad)"
          }));
        }
      }

      // Draggable knot handle
      const handleG = el("g", {
        class: "rtraj-handle",
        tabindex: "0",
        role: "slider",
        "aria-label": `Knot ${s.k} lateral offset`,
        "aria-valuenow": s.y.toFixed(2)
      });
      handleG.append(
        el("circle", { cx: px, cy: py, r: 17, class: "rtraj-hit" }),
        el("circle", { cx: px, cy: py, r: isLit ? 6.5 : 5, class: "rtraj-dot" }),
        el("text", { x: px, y: py + 19, "text-anchor": "middle", class: "rtraj-knot-lbl" }, `k=${s.k}`)
      );

      handleG.addEventListener("pointerenter", () => {
        if (activeDrag === null) { hoveredKnot = s.k; render(); }
      });
      handleG.addEventListener("pointerleave", () => {
        if (activeDrag === null) { hoveredKnot = null; render(); }
      });
      handleG.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        stopOptPlay();
        activeDrag = { type: "knot", k: s.k };
        hoveredKnot = s.k;
        trajSvg.setPointerCapture(ev.pointerId);
        updateDrag(ev);
      });
      handleG.addEventListener("keydown", (ev) => {
        if (ev.key === "ArrowUp" || ev.key === "ArrowDown") {
          ev.preventDefault();
          stopOptPlay();
          ys[s.k] = clamp(ys[s.k] + (ev.key === "ArrowUp" ? 0.15 : -0.15), -2.1, 2.1);
          render();
        }
      });

      gKnot.append(handleG);
      trajSvg.append(gKnot);
    });

    // Start, goal, and draggable landmark marker
    trajSvg.append(
      el("circle", { cx: sx(0), cy: sy(0), r: 4.5, class: "rtraj-start" }),
      el("text", { x: sx(0), y: sy(0) + 18, "text-anchor": "middle", class: "rtraj-end-lbl" }, "start"),
      el("circle", { cx: sx(10), cy: sy(0), r: 4.5, class: "rtraj-goal" }),
      el("text", { x: sx(10), y: sy(0) + 18, "text-anchor": "middle", class: "rtraj-end-lbl" }, "goal")
    );

    const lmG = el("g", {
      class: `rtraj-landmark-handle ${activeDrag?.type === "landmark" ? "is-dragging" : ""}`,
      tabindex: "0",
      role: "button",
      "aria-label": `Landmark position (${landmark.x.toFixed(1)}, ${landmark.y.toFixed(1)}). Drag or use arrow keys to move.`
    });
    lmG.append(
      el("circle", { cx: lx, cy: ly, r: 22, class: "rtraj-hit" }),
      el("circle", { cx: lx, cy: ly, r: 12, class: "rtraj-landmark-ring" }),
      el("circle", { cx: lx, cy: ly, r: 6.5, class: "rtraj-landmark" }),
      el("text", { x: lx, y: ly - 16, "text-anchor": "middle", class: "rtraj-landmark-lbl" }, "ℓ"),
      el("text", { x: lx, y: ly + 23, "text-anchor": "middle", class: "rtraj-landmark-hint" }, "drag")
    );
    lmG.addEventListener("pointerenter", () => {
      if (activeDrag === null) { hoveredTerm = "innovation"; render(); }
    });
    lmG.addEventListener("pointerleave", () => {
      if (activeDrag === null) { hoveredTerm = null; render(); }
    });
    lmG.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      stopOptPlay();
      activeDrag = { type: "landmark" };
      hoveredTerm = "innovation";
      trajSvg.setPointerCapture(ev.pointerId);
      updateDrag(ev);
    });
    lmG.addEventListener("keydown", (ev) => {
      const moves = { ArrowLeft: [-0.35, 0], ArrowRight: [0.35, 0], ArrowUp: [0, 0.25], ArrowDown: [0, -0.25] };
      if (!moves[ev.key]) return;
      ev.preventDefault();
      stopOptPlay();
      landmark.x = clamp(landmark.x + moves[ev.key][0], 1.2, 11.1);
      landmark.y = clamp(landmark.y + moves[ev.key][1], -2.2, 2.2);
      render();
    });
    trajSvg.append(lmG);
  }

  function updateStageCopy(result) {
    const straightBaselineJp = rollout([0, 0, 0, 0, 0, 0, 0], true).Jp;
    if (costOut) {
      const pct = 100 * (1 - result.Jp / straightBaselineJp);
      costOut.innerHTML = stage === "predict"
        ? `<em>J</em><sub>P</sub> = ${result.Jp.toFixed(2)} m² (IMU only)`
        : Math.abs(pct) >= 1
          ? `<em>J</em><sub>P</sub> = ${result.Jp.toFixed(2)} m² (${pct > 0 ? "−" : "+"}${Math.abs(pct).toFixed(0)}% vs straight)`
          : `<em>J</em><sub>P</sub> = ${result.Jp.toFixed(2)} m²`;
    }
    if (iterOut) iterOut.textContent = `iter ${iteration}`;
    if (optControls) optControls.hidden = stage !== "optimise";

    eqRows.forEach((row) => {
      const term = row.dataset.riccatiTerm;
      row.classList.toggle("is-lit", isTermActive(term));
      row.classList.toggle("is-dim", hoveredTerm !== null && hoveredTerm !== term);
    });
  }

  function updateDrag(ev) {
    if (activeDrag === null) return;
    const W = 640, H = 320, mL = 38, mR = 44, mTop = 22;
    const pt = trajSvg.createSVGPoint();
    pt.x = ev.clientX;
    pt.y = ev.clientY;
    const local = pt.matrixTransform(trajSvg.getScreenCTM().inverse());
    const worldY = ((H / 2 - local.y) / (H / 2 - mTop - 8)) * 2.6;
    if (activeDrag.type === "knot") {
      ys[activeDrag.k] = clamp(worldY, -2.1, 2.1);
    } else if (activeDrag.type === "landmark") {
      const worldX = ((local.x - mL) / (W - mL - mR)) * 11.6 - 0.4;
      landmark.x = clamp(worldX, 1.2, 11.1);
      landmark.y = clamp(worldY, -2.2, 2.2);
    }
    render();
  }

  trajSvg.addEventListener("pointermove", (ev) => {
    if (activeDrag === null) return;
    updateDrag(ev);
  });

  const endDrag = () => {
    if (activeDrag === null) return;
    activeDrag = null;
    hoveredKnot = null;
    hoveredTerm = null;
    render();
  };
  trajSvg.addEventListener("pointerup", endDrag);
  trajSvg.addEventListener("pointercancel", endDrag);

  function render() {
    const observe = stage !== "predict";
    const result = rollout(ys, observe);
    const grad = computeGradient(ys);
    drawDag(result, grad);
    drawTrajectory(result, grad);
    updateStageCopy(result);
  }

  function takeOptStep() {
    const g = computeGradient(ys);
    for (let k = 1; k <= 5; k += 1) {
      ys[k] = clamp(ys[k] - 1.15 * g[k], -2.1, 2.1);
    }
    iteration += 1;
    render();
  }

  function stopOptPlay() {
    playingOpt = false;
    if (optTimer) {
      clearInterval(optTimer);
      optTimer = null;
    }
    if (playBtn) playBtn.textContent = "Animate";
  }

  function startOptPlay() {
    if (iteration >= 18) {
      ys = [0, 0, 0, 0, 0, 0, 0];
      iteration = 0;
    }
    playingOpt = true;
    if (playBtn) playBtn.textContent = "Pause";
    optTimer = setInterval(() => {
      if (iteration >= 18) {
        stopOptPlay();
        return;
      }
      takeOptStep();
    }, 220);
  }

  stageButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      stage = btn.dataset.riccatiStage;
      stageButtons.forEach((b) => b.setAttribute("aria-pressed", b === btn ? "true" : "false"));
      stopOptPlay();
      if (stage === "optimise" && iteration === 0) {
        startOptPlay();
      } else {
        render();
      }
    });
  });

  eqRows.forEach((row) => {
    row.addEventListener("pointerenter", () => {
      hoveredTerm = row.dataset.riccatiTerm;
      render();
    });
    row.addEventListener("pointerleave", () => {
      hoveredTerm = null;
      render();
    });
  });

  if (stepBtn) {
    stepBtn.addEventListener("click", () => {
      stopOptPlay();
      takeOptStep();
    });
  }

  if (playBtn) {
    playBtn.addEventListener("click", () => {
      if (playingOpt) stopOptPlay();
      else startOptPlay();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      stopOptPlay();
      ys = [0, 0, 0, 0, 0, 0, 0];
      landmark.x = defaultLandmark.x;
      landmark.y = defaultLandmark.y;
      iteration = 0;
      render();
    });
  }

  render();

  // Scroll drives the stages and the optimiser. Dragging edits the sketch until the next scroll.
  const STEPS = 18, schedule = [[0, 0, 0, 0, 0, 0, 0]];
  for (let n = 0; n < STEPS; n += 1) {
    const last = schedule[n], g = computeGradient(last);
    schedule.push(last.map((y, k) => k >= 1 && k <= 5 ? clamp(y - 1.15 * g[k], -2.1, 2.1) : y));
  }
  let shown = null;
  window.StoryKit?.onScroll(root.querySelector(".scroll-scene"), (p) => {
    const next = p < 0.215 ? "predict" : p < 0.445 ? "observe" : p < 0.635 ? "differentiate" : "optimise";
    const at = clamp((p - 0.66) / 0.26, 0, 1) * STEPS, state = `${next}|${at.toFixed(2)}`;
    if (state === shown || activeDrag) return;
    shown = state; stage = next; iteration = Math.round(at);
    const n = Math.min(STEPS - 1, Math.floor(at));
    ys = schedule[n].map((y, k) => y + (schedule[n + 1][k] - y) * (at - n));
    Object.assign(landmark, defaultLandmark);
    render();
  }, () => { const r = root.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; });
})();
