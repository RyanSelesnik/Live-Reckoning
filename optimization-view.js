(() => {
  "use strict";

  const data = window.OPTIMIZATION_DATA;
  const allowanceSlider = document.querySelector("#optimizer-allowance");
  if (!data || !allowanceSlider) return;

  const NS = "http://www.w3.org/2000/svg";
  const ink = "#1e293b", blue = "#0f766e", ochre = "#b85d19", muted = "#64748b";
  const colours = { centre: blue, image_left: ochre };
  const sensorColours = { centre: "#2DB5A3", image_left: "#E58A55" };
  const $ = (selector) => document.querySelector(selector);
  const S = window.Scene3D;
  if (!S) return;
  const sceneCanvas = $("#optimizer-trajectory");
  const imageSvg = $("#optimizer-image");
  const covarianceSvg = $("#optimizer-covariance");
  const frontierSvg = $("#optimizer-frontier");
  const allowanceValue = $("#optimizer-allowance-value");
  const meanValue = $("#optimizer-mean-value");
  const motionValue = $("#optimizer-motion-value");
  const timeSlider = $("#optimizer-time");
  const timeValue = $("#optimizer-time-value");
  const playButton = $("#optimizer-play");
  const scrubEps = $("#optimizer-scrub-eps");
  const scrubReduction = $("#optimizer-scrub-reduction");
  const modeButtons = [...document.querySelectorAll("[data-optimizer-mode]")];
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let mode = "centre";
  let playing = !reducedMotion;
  let time = 0;
  let lastFrame = performance.now();
  let visible = true;
  // Phones get narrower drawings, so labels are not scaled down to nothing.
  const PHONE = window.innerWidth <= 780;
  const PLOT_W = PHONE ? 340 : 500;

  // The budget glides back and forth over the whole range, independently of the flight.
  // It moves along the frontier plot's log axis; between saved plans the display blends
  // the two neighbours. Choosing a budget by hand stops it; the Auto ε button restarts it.
  const SWEEP = 20000;
  const toAxis = (epsilon) => Math.log10(1 + 100 * (epsilon ?? 0));
  const AXIS = data.geometries.centre.cases.map((item) => toAxis(item.epsilon));
  const AXIS_MAX = AXIS[AXIS.length - 1];
  const autoButton = $("#optimizer-auto");
  let budget = AXIS[Number(allowanceSlider.value)];
  let phase = 0;
  let autoBudget = !reducedMotion;
  function setAutoBudget(on) {
    autoBudget = on;
    if (on) phase = Math.acos(1 - 2 * budget / AXIS_MAX);
    autoButton.setAttribute("aria-pressed", String(on));
  }
  function sweepBudget(delta) {
    phase = (phase + delta / SWEEP * Math.PI) % (2 * Math.PI);
    budget = AXIS_MAX * (1 - Math.cos(phase)) / 2;
    const nearest = AXIS.reduce((best, x, i) => Math.abs(x - budget) < Math.abs(AXIS[best] - budget) ? i : best, 0);
    allowanceSlider.value = String(nearest);
  }

  const element = (name, attrs = {}, text = "") => {
    const node = document.createElementNS(NS, name);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    if (text) node.textContent = text;
    return node;
  };
  const clear = (svg) => { while (svg.lastChild) svg.lastChild.remove(); };
  const path = (points) => points.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(" ");
  const activeKeys = () => mode === "both" ? ["centre", "image_left"] : [mode];
  const blended = {};
  function selectedCase(key) {
    const cases = data.geometries[key].cases;
    const exact = AXIS.findIndex((x) => Math.abs(x - budget) < 1e-9);
    if (exact >= 0) return cases[exact];
    if (blended[key]?.budget === budget) return blended[key].plan;
    const upper = AXIS.findIndex((x) => x > budget), a = cases[upper - 1], b = cases[upper];
    const amount = (budget - AXIS[upper - 1]) / (AXIS[upper] - AXIS[upper - 1]);
    const mix = (u, v) => u + (v - u) * amount;
    const rows = (name) => a[name].map((row, i) => row.map((value, k) => mix(value, b[name][i][k])));
    const epsilon = (10 ** budget - 1) / 100;
    const plan = {
      epsilon, motionIncrease: 100 * epsilon, savedMeanCovariance: mix(a.savedMeanCovariance, b.savedMeanCovariance),
      trajectory: rows("trajectory"), pixels: rows("pixels"), covariance: rows("covariance")
    };
    blended[key] = { budget, plan };
    return plan;
  }

  function sampleAt(series, value) {
    if (value <= series[0][0]) return series[0];
    if (value >= series[series.length - 1][0]) return series[series.length - 1];
    const scaled = value / data.horizon * (series.length - 1);
    const lower = Math.floor(scaled), upper = Math.min(series.length - 1, lower + 1);
    const amount = scaled - lower;
    return series[lower].map((entry, i) => i === 0 ? value : entry + (series[upper][i] - entry) * amount);
  }

  function prefix(series, value, map) {
    const points = series.filter((row) => row[0] < value).map(map);
    points.push(map(sampleAt(series, value)));
    return points;
  }

  function axes(svg, W, H, margins, xTicks, yTicks, sx, sy, xLabel, yLabel) {
    xTicks.forEach((value) => {
      svg.append(element("line", { x1:sx(value), x2:sx(value), y1:margins.t, y2:H-margins.b, class:"optimizer-gridline" }));
      svg.append(element("text", { x:sx(value), y:H-23, class:"optimizer-tick", "text-anchor":"middle" }, `${value}`));
    });
    yTicks.forEach((value) => {
      svg.append(element("line", { x1:margins.l, x2:W-margins.r, y1:sy(value), y2:sy(value), class:"optimizer-gridline" }));
      svg.append(element("text", { x:margins.l-9, y:sy(value)+4, class:"optimizer-tick", "text-anchor":"end" }, `${value}`));
    });
    svg.append(element("text", { x:(margins.l+W-margins.r)/2, y:H-5, class:"optimizer-axis", "text-anchor":"middle" }, xLabel));
    svg.append(element("text", { x:7, y:14, class:"optimizer-axis" }, yLabel));
  }

  // ---- 3D scene: every saved plan, the selected plan, its sightlines and covariance. ----
  const rig = S.createRig({
    Top: { azim: -90, elev: 89.9, dist: 9.4, target: [5.6, 0, 1] },
    Iso: { azim: -107, elev: 38, dist: 10.2, target: [5.7, 0, 0.5] },
    Side: { azim: -90, elev: 6, dist: 12, target: [5.6, 0, 1] },
    Chase: { azim: -158, elev: 22, dist: 4.5, follow: true }
  }, "Top", { tour: false });
  const scene = S.createView(sceneCanvas, rig);
  const ALTITUDE = data.planner.altitude;
  let hoverPlan = null;
  const spatial = (row) => [row[1], row[2], ALTITUDE];
  const planPath = (plan) => plan.spatial ||= plan.trajectory.map(spatial);

  // Attitude from the flat outputs: thrust balances gravity plus planar acceleration.
  function poseAt(plan, value) {
    const T = plan.trajectory, step = data.horizon / (T.length - 1);
    const i = Math.max(1, Math.min(T.length - 2, Math.round(value / step)));
    const acc = [1, 2].map((k) => (T[i + 1][k] - 2 * T[i][k] + T[i - 1][k]) / step ** 2);
    const row = sampleAt(T, value), unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
    const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const z = unit([acc[0], acc[1], 9.81]);
    const y = unit(cross(z, [Math.cos(row[3]), Math.sin(row[3]), 0])), x = cross(y, z);
    return { p: spatial(row), R: [0, 1, 2].map((k) => [x[k], y[k], z[k]]) };
  }
  const disc = (p, r) => Array.from({ length: 48 }, (_, n) => [p[0] + r * Math.cos(n / 24 * Math.PI), p[1] + r * Math.sin(n / 24 * Math.PI), p[2]]);

  function drawTrajectory() {
    if (!scene.visible) return;
    scene.dirty = false;
    const keys = activeKeys();
    scene.begin(poseAt(selectedCase(keys[0]), time).p);
    scene.grid({ x: [0, 12, 1], y: [-2, 2, 1] });
    [0, 5, 10].forEach((x) => scene.label([x, -2, 0], `${x} m`, { dy: 14 }));

    const baseline = data.geometries.centre.cases[0];
    const base = sampleAt(baseline.trajectory, time);
    scene.line(planPath(baseline), { color: S.rgba(S.colours.soft, 0.75), width: 1.3, dash: [5, 4] });
    scene.picks = [];
    const rings = [];

    keys.forEach((key) => {
      const geometry = data.geometries[key], plan = selectedCase(key), colour = colours[key];
      const landmark = geometry.landmark, pose = poseAt(plan, time), points = planPath(plan);
      geometry.cases.forEach((other, index) => {
        if (other === plan) return;
        const hovered = hoverPlan && hoverPlan.key === key && hoverPlan.index === index;
        scene.line(planPath(other), { color: hovered ? S.colours.plum : S.rgba(colour, 0.2), width: hovered ? 2.4 : 1 });
        if (hovered) scene.pill(planPath(other)[55], other.epsilon === null ? "motion-only" : `ε = ${other.epsilon} · click to select`, S.colours.plum);
        for (let i = 12; i < 90; i += 3) {
          const q = scene.project(planPath(other)[i]);
          if (q) scene.picks.push({ key, index, x: q.x, y: q.y });
        }
      });

      // One earlier sightline per 0.5 s: their spread is the parallax the plan has bought.
      for (let t = 0; t < time; t += 0.5) {
        scene.line([spatial(sampleAt(plan.trajectory, t)), landmark], { color: S.rgba(colour, 0.28), width: 1 });
      }
      const past = prefix(plan.trajectory, time, spatial);
      scene.line(points.map((p) => [p[0], p[1], 0]), { color: S.rgba(colour, 0.22), width: 1.3 });
      scene.line([pose.p, [pose.p[0], pose.p[1], 0]], { color: S.rgba(colour, 0.5), dash: [2, 3] });
      scene.line([landmark, [landmark[0], landmark[1], 0]], { color: S.rgba(colour, 0.5), dash: [2, 3] });
      scene.line(points, { color: S.rgba(colour, 0.7), width: 1.5 });
      scene.line(past, { color: colour, width: 2.8 });

      // Horizontal uncertainty at true scale: radius is the square root of Pxx + Pyy.
      const baseRadius = Math.sqrt(sampleAt(geometry.cases[0].covariance, time)[1]);
      scene.line(disc([base[1], base[2], ALTITUDE], baseRadius), { color: S.rgba(S.colours.soft, 0.7), width: 1.1, dash: [3, 3], close: true });
      const ring = disc(pose.p, Math.sqrt(sampleAt(plan.covariance, time)[1]));
      scene.fill(ring, S.rgba(colour, 0.16)); scene.line(ring, { color: colour, width: 1.4, close: true });

      const pixel = sampleAt(plan.pixels, time), depth = Math.min(1.6, pixel[3] * 0.8);
      const apex = scene.frustum(pose, depth, colour);
      scene.sightline(apex, landmark, S.bodyToWorld(pose, S.pixelToBody(pixel[1], pixel[2], depth)), "", S.colours.amber);
      scene.quadrotor(pose, 0.26);
      scene.label(landmark, keys.length > 1 ? geometry.label : "landmark", { color: "#B45309", dy: -16, halo: true });
      rings.push({ plan, pose, label: keys.length > 1 ? geometry.label : "this plan", colour });
    });

    // Name each ring where it is drawn. Dashes always mean the cheapest path.
    const slide = { align: "left" }, nameRing = (x, y, side, radius, text, color) => {
      const p = [x, y + side * radius, ALTITUDE], q = scene.project(p), c = scene.project([x, y, ALTITUDE]);
      if (q && c) scene.label(p, text, { ...slide, color, halo: true, dx: -6.7 * text.length * time / data.horizon, dy: q.y < c.y ? -7 : 15 });
    };
    const sides = keys.length > 1 ? [-1, 1] : rings.map(({ pose }) => pose.p[1] > base[2] + 0.02 ? 1 : -1);
    rings.forEach(({ plan, pose, label, colour }, i) => {
      const radius = Math.sqrt(sampleAt(plan.covariance, time)[1]);
      nameRing(pose.p[0], pose.p[1], sides[i], radius, `${label} · ${radius.toFixed(2)} m${keys.length > 1 ? "" : " uncertainty"}`, colour);
    });
    const cheapest = Math.sqrt(sampleAt(data.geometries[keys[0]].cases[0].covariance, time)[1]);
    if (keys.length === 1) nameRing(base[1], base[2], -sides[0], cheapest, `cheapest path · ${cheapest.toFixed(2)} m`, S.colours.soft);
    else scene.label([0, 0, ALTITUDE], "cheapest path", { align: "left", color: S.colours.soft, dx: 60, dy: -5, halo: true });
    scene.dot([0, 0, ALTITUDE], 3.6, "#FFFFFF", S.colours.ink);
    scene.dot([10, 0, ALTITUDE], 3.6, S.colours.ink);
    scene.gizmo();
  }

  scene.onHover = (q) => {
    let best = null, distance = 9;
    (q ? scene.picks || [] : []).forEach((p) => { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < distance) { distance = d; best = p; } });
    hoverPlan = best; sceneCanvas.classList.toggle("is-target", Boolean(best));
  };
  scene.onPick = (q) => { scene.onHover(q); if (hoverPlan) { const { index } = hoverPlan; hoverPlan = null; setAllowanceIndex(index); } };

  function drawImage() {
    clear(imageSvg);
    const W=PHONE?340:470,H=PHONE?285:370,m={l:50,r:18,t:28,b:46};
    imageSvg.setAttribute("viewBox",`0 0 ${W} ${H}`);
    const sx=(u)=>m.l+u/data.image.width*(W-m.l-m.r);
    const sy=(v)=>m.t+v/data.image.height*(H-m.t-m.b);
    imageSvg.append(element("rect",{x:m.l,y:m.t,width:W-m.l-m.r,height:H-m.t-m.b,class:"optimizer-image-frame"}));
    imageSvg.append(element("line",{x1:sx(data.image.cx)-7,x2:sx(data.image.cx)+7,y1:sy(data.image.cy),y2:sy(data.image.cy),class:"optimizer-principal"}));
    imageSvg.append(element("line",{x1:sx(data.image.cx),x2:sx(data.image.cx),y1:sy(data.image.cy)-7,y2:sy(data.image.cy)+7,class:"optimizer-principal"}));
    [0,320,640].forEach((u)=>imageSvg.append(element("text",{x:sx(u),y:H-23,class:"optimizer-tick","text-anchor":"middle"},`${u}`)));
    [0,240,480].forEach((v)=>imageSvg.append(element("text",{x:m.l-9,y:sy(v)+4,class:"optimizer-tick","text-anchor":"end"},`${v}`)));
    imageSvg.append(element("text",{x:(m.l+W-m.r)/2,y:H-5,class:"optimizer-axis","text-anchor":"middle"},"u [px]"));
    imageSvg.append(element("text",{x:7,y:14,class:"optimizer-axis"},"v [px]"));

    activeKeys().forEach((key)=>{
      const geometry=data.geometries[key], current=selectedCase(key), colour=sensorColours[key];
      const baseline=geometry.cases[0].pixels.map((d)=>[sx(d[1]),sy(d[2])]);
      const full=current.pixels.map((d)=>[sx(d[1]),sy(d[2])]);
      const travelled=prefix(current.pixels,time,(d)=>[sx(d[1]),sy(d[2])]);
      const pixel=sampleAt(current.pixels,time);
      imageSvg.append(element("path",{d:path(baseline),class:"optimizer-pixel baseline",stroke:colour}));
      imageSvg.append(element("path",{d:path(full),class:"optimizer-pixel future",stroke:colour}));
      imageSvg.append(element("path",{d:path(travelled),class:"optimizer-pixel active",stroke:colour}));
      imageSvg.append(element("circle",{cx:sx(pixel[1]),cy:sy(pixel[2]),r:5,class:"optimizer-pixel-point",fill:colour}));
    });
  }

  function drawCovariance() {
    clear(covarianceSvg);
    covarianceSvg.setAttribute("viewBox",`0 0 ${PLOT_W} 235`);
    const W=PLOT_W,H=235,m={l:52,r:16,t:26,b:44};
    const sx=(t)=>m.l+t/data.horizon*(W-m.l-m.r);
    const lo=Math.log10(.001),hi=Math.log10(1.2);
    const sy=(v)=>H-m.b-(Math.log10(v)-lo)/(hi-lo)*(H-m.t-m.b);
    [0.001,0.01,0.1,1].forEach((v)=>{
      covarianceSvg.append(element("line",{x1:m.l,x2:W-m.r,y1:sy(v),y2:sy(v),class:"optimizer-gridline"}));
      covarianceSvg.append(element("text",{x:m.l-8,y:sy(v)+4,class:"optimizer-tick","text-anchor":"end"},v.toString()));
    });
    [0,2.5,5].forEach((t)=>covarianceSvg.append(element("text",{x:sx(t),y:H-22,class:"optimizer-tick","text-anchor":"middle"},`${t}`)));
    covarianceSvg.append(element("text",{x:(m.l+W-m.r)/2,y:H-4,class:"optimizer-axis","text-anchor":"middle"},"t [s]"));
    covarianceSvg.append(element("text",{x:6,y:13,class:"optimizer-axis"},"position variance [m²] · log scale"));
    covarianceSvg.append(element("line",{x1:sx(time),x2:sx(time),y1:m.t,y2:H-m.b,class:"optimizer-time-line"}));
    activeKeys().forEach((key)=>{
      const geometry=data.geometries[key], current=selectedCase(key), colour=colours[key];
      const baseline=geometry.cases[0].covariance.map((d)=>[sx(d[0]),sy(d[1])]);
      const active=current.covariance.map((d)=>[sx(d[0]),sy(d[1])]);
      const now=sampleAt(current.covariance,time);
      covarianceSvg.append(element("path",{d:path(baseline),class:"optimizer-path baseline",stroke:colour}));
      covarianceSvg.append(element("path",{d:path(active),class:"optimizer-path active",stroke:colour}));
      covarianceSvg.append(element("circle",{cx:sx(time),cy:sy(now[1]),r:3.5,class:"optimizer-current-covariance",fill:colour}));
    });
  }

  function drawFrontier() {
    clear(frontierSvg);
    frontierSvg.setAttribute("viewBox",`0 0 ${PLOT_W} 235`);
    const W=PLOT_W,H=235,m={l:52,r:16,t:26,b:44};
    const xMax=Math.log10(301);
    const sx=(v)=>m.l+Math.log10(1+v)/xMax*(W-m.l-m.r);
    const sy=(v)=>H-m.b-(v-.015)/(.30-.015)*(H-m.t-m.b);
    [0.02,0.1,0.2,0.3].forEach((v)=>{
      frontierSvg.append(element("line",{x1:m.l,x2:W-m.r,y1:sy(v),y2:sy(v),class:"optimizer-gridline"}));
      frontierSvg.append(element("text",{x:m.l-8,y:sy(v)+4,class:"optimizer-tick","text-anchor":"end"},v.toString()));
    });
    [0,1,10,100,300].forEach((v)=>frontierSvg.append(element("text",{x:sx(v),y:H-22,class:"optimizer-tick","text-anchor":"middle"},`${v}`)));
    frontierSvg.append(element("text",{x:(m.l+W-m.r)/2,y:H-4,class:"optimizer-axis","text-anchor":"middle"},"motion-cost increase [%] · log scale"));
    frontierSvg.append(element("text",{x:6,y:13,class:"optimizer-axis"},"mean covariance [m²]"));
    activeKeys().forEach((key)=>{
      const geometry=data.geometries[key], current=selectedCase(key), colour=colours[key];
      const points=geometry.cases.map((d)=>[sx(d.motionIncrease),sy(d.savedMeanCovariance)]);
      frontierSvg.append(element("path",{d:path(points),class:"optimizer-frontier-line",stroke:colour}));
      geometry.cases.forEach((d,i)=>frontierSvg.append(element("circle",{cx:points[i][0],cy:points[i][1],r:2,class:"optimizer-frontier-point",fill:colour})));
      frontierSvg.append(element("circle",{cx:sx(current.motionIncrease),cy:sy(current.savedMeanCovariance),r:4.7,class:"optimizer-frontier-active",fill:colour}));
    });
    const selected=selectedCase(activeKeys()[0]);
    if(selected.epsilon!==null){
      const x=sx(selected.epsilon*100);
      frontierSvg.append(element("line",{x1:x,x2:x,y1:m.t,y2:H-m.b,class:"optimizer-budget"}));
    }
  }

  function updateLabels() {
    const keys=activeKeys(), selected=selectedCase(keys[0]);
    const epsText=autoBudget?`ε = ${(selected.epsilon??0).toFixed(selected.epsilon>0&&selected.epsilon<.01?3:2)}`:selected.epsilon===null?"motion-only":`ε = ${selected.epsilon.toFixed(selected.epsilon<.1?2:1)}`;
    allowanceValue.textContent=epsText;
    if (scrubEps) {
      scrubEps.textContent = epsText;
      scrubEps.setAttribute("aria-valuenow", allowanceSlider.value);
      scrubEps.setAttribute("aria-valuetext", epsText);
    }
    if (scrubReduction) {
      const base = data.geometries[keys[0]].cases[0].savedMeanCovariance;
      const pct = Math.max(0, 100 * (1 - selected.savedMeanCovariance / base));
      scrubReduction.textContent = selected.epsilon === 0 ? "0% (baseline)" : `${pct.toFixed(1)}% lower covariance`;
    }
    meanValue.textContent="mean "+keys.map((key)=>`${data.geometries[key].label} ${selectedCase(key).savedMeanCovariance.toFixed(selectedCase(key).savedMeanCovariance<.1?4:3)}`).join(" · ")+" m²";
    motionValue.textContent=`+${selected.motionIncrease.toFixed(0)}% motion cost`;
    timeValue.textContent=`${time.toFixed(1)} s`;
  }

  function render() {
    updateLabels();
    drawTrajectory(); drawImage(); drawCovariance(); drawFrontier();
  }

  function svgPoint(svg, event) {
    const pt = svg.createSVGPoint();
    pt.x = event.clientX;
    pt.y = event.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }

  function setAllowanceIndex(index) {
    setAutoBudget(false);
    const maxIndex = data.geometries.centre.cases.length - 1;
    const clamped = Math.max(0, Math.min(maxIndex, Math.round(index)));
    allowanceSlider.value = String(clamped);
    budget = AXIS[clamped];
    render();
  }

  // Direct manipulation on the motion-uncertainty frontier SVG: click or drag to pick epsilon.
  let draggingFrontier = false;
  function pickFrontierFromPointer(event) {
    const p = svgPoint(frontierSvg, event);
    const W = PLOT_W, m = { l: 52, r: 16 };
    const xMax = Math.log10(301);
    const sx = (v) => m.l + Math.log10(1 + v) / xMax * (W - m.l - m.r);
    const cases = data.geometries[activeKeys()[0]].cases;
    let bestIndex = 0, bestDist = Infinity;
    cases.forEach((c, i) => {
      const d = Math.abs(sx(c.motionIncrease) - p.x);
      if (d < bestDist) { bestDist = d; bestIndex = i; }
    });
    setAllowanceIndex(bestIndex);
  }
  frontierSvg.addEventListener("pointerdown", (event) => {
    draggingFrontier = true;
    frontierSvg.setPointerCapture(event.pointerId);
    pickFrontierFromPointer(event);
  });
  frontierSvg.addEventListener("pointermove", (event) => {
    if (!draggingFrontier) return;
    pickFrontierFromPointer(event);
  });
  frontierSvg.addEventListener("pointerup", () => { draggingFrontier = false; });
  frontierSvg.addEventListener("pointercancel", () => { draggingFrontier = false; });

  // Direct manipulation on the covariance rollout SVG: click or drag to scrub trajectory time.
  let draggingCov = false;
  function scrubTimeFromCov(event) {
    const p = svgPoint(covarianceSvg, event);
    const W = PLOT_W, m = { l: 52, r: 16 };
    const frac = Math.max(0, Math.min(1, (p.x - m.l) / (W - m.l - m.r)));
    time = frac * data.horizon;
    timeSlider.value = time.toFixed(2);
    playing = false;
    playButton.textContent = "Play";
    updateLabels(); drawTrajectory(); drawImage(); drawCovariance();
  }
  covarianceSvg.addEventListener("pointerdown", (event) => {
    draggingCov = true;
    covarianceSvg.setPointerCapture(event.pointerId);
    scrubTimeFromCov(event);
  });
  covarianceSvg.addEventListener("pointermove", (event) => {
    if (!draggingCov) return;
    scrubTimeFromCov(event);
  });
  covarianceSvg.addEventListener("pointerup", () => { draggingCov = false; });
  covarianceSvg.addEventListener("pointercancel", () => { draggingCov = false; });

  // Bret Victor / Tangle-style inline scrubbable epsilon in prose.
  if (scrubEps) {
    let startX = 0, startIndex = 0;
    scrubEps.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      scrubEps.setPointerCapture(event.pointerId);
      scrubEps.classList.add("is-dragging");
      startX = event.clientX;
      startIndex = Number(allowanceSlider.value);
    });
    scrubEps.addEventListener("pointermove", (event) => {
      if (!scrubEps.hasPointerCapture(event.pointerId)) return;
      const stepDelta = Math.round((event.clientX - startX) / 18);
      setAllowanceIndex(startIndex + stepDelta);
    });
    scrubEps.addEventListener("pointerup", () => scrubEps.classList.remove("is-dragging"));
    scrubEps.addEventListener("pointercancel", () => scrubEps.classList.remove("is-dragging"));
    scrubEps.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight" || event.key === "ArrowUp") {
        event.preventDefault();
        setAllowanceIndex(Number(allowanceSlider.value) + 1);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
        event.preventDefault();
        setAllowanceIndex(Number(allowanceSlider.value) - 1);
      }
    });
  }

  allowanceSlider.max=data.geometries.centre.cases.length-1;
  allowanceSlider.addEventListener("input",()=>setAllowanceIndex(Number(allowanceSlider.value)));
  autoButton.addEventListener("click",()=>{
    if(autoBudget)setAllowanceIndex(Number(allowanceSlider.value));
    else setAutoBudget(true);
  });
  setAutoBudget(autoBudget);
  timeSlider.addEventListener("input",()=>{
    time=Number(timeSlider.value); playing=false; playButton.textContent="Play"; render();
  });
  playButton.addEventListener("click",()=>{
    playing=!playing; playButton.textContent=playing?"Pause":"Play"; lastFrame=performance.now();
  });
  modeButtons.forEach((button)=>button.addEventListener("click",()=>{
    mode=button.dataset.optimizerMode;
    modeButtons.forEach((item)=>item.setAttribute("aria-pressed",item===button?"true":"false"));
    render();
  }));
  if("IntersectionObserver" in window){
    new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;lastFrame=performance.now();},{threshold:.05}).observe($(".optimizer-story"));
  }

  function tick(now){
    const delta=Math.max(0,Math.min(50,now-lastFrame)); lastFrame=now;
    // Hold the budget while the pointer is over the scene, so a plan can be picked.
    const sweeping=autoBudget&&visible&&!scene.pointer;
    if(sweeping)sweepBudget(delta);
    if(playing&&visible){time=(time+delta/(sweeping?4000:1600))%data.horizon;timeSlider.value=time;}
    if(sweeping)render();
    else if(playing&&visible){updateLabels();drawTrajectory();drawImage();drawCovariance();}
    else if(visible&&scene.dirty)drawTrajectory();
    window.requestAnimationFrame(tick);
  }
  playButton.textContent=playing?"Pause":"Play";
  render();
  window.requestAnimationFrame(tick);
})();
