(() => {
  "use strict";

  const svg = document.querySelector("#hero-error-sparkline");
  const data = window.CHASE_DATA;
  const heroSlider = document.querySelector("#hero-feature-time");
  const readout = document.querySelector("#hero-sparkline-readout");
  if (!svg || !data?.cases?.straight || !data?.cases?.weave_3d || !heroSlider) return;

  const NS = "http://www.w3.org/2000/svg";
  const straight = data.cases.straight;
  const weave = data.cases.weave_3d;
  const tStart = data.meta.start;
  const tEnd = data.meta.end;

  const errOf = (row) => Math.hypot(
    row[1][0] - row[2][0],
    row[1][1] - row[2][1],
    row[1][2] - row[2][2]
  );

  const straightSeries = straight.map((row) => [row[0], errOf(row)]);
  const weaveSeries = weave.map((row) => [row[0], errOf(row)]);
  const maxErr = Math.max(
    0.5,
    ...straightSeries.map((p) => p[1]),
    ...weaveSeries.map((p) => p[1])
  );
  const yCeiling = Math.ceil(maxErr * 10) / 10;

  // Phones get a narrower drawing, so labels are not scaled down to nothing.
  const W = window.innerWidth <= 780 ? 340 : 960;
  const H = 68;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const pad = { l: 42, r: 74, t: 10, b: 14 };
  const sx = (t) => pad.l + ((t - tStart) / (tEnd - tStart)) * (W - pad.l - pad.r);
  const sy = (e) => H - pad.b - (e / yCeiling) * (H - pad.t - pad.b);

  const el = (tag, attrs = {}, text = "") => {
    const node = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    if (text) node.textContent = text;
    return node;
  };

  const toPath = (series) => series
    .map((p, i) => `${i ? "L" : "M"}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`)
    .join(" ");

  // Subtle top/bottom reference ticks (Tufte minimal range frame)
  svg.append(
    el("line", { x1: pad.l, x2: W - pad.r, y1: sy(0), y2: sy(0), class: "spark-axis" }),
    el("line", { x1: pad.l, x2: W - pad.r, y1: sy(yCeiling), y2: sy(yCeiling), class: "spark-grid" }),
    el("text", { x: pad.l - 7, y: sy(yCeiling) + 4, class: "spark-tick", "text-anchor": "end" }, `${yCeiling.toFixed(1)} m`),
    el("text", { x: pad.l - 7, y: sy(0) + 3, class: "spark-tick", "text-anchor": "end" }, "0")
  );

  // Subtle shaded advantage band between nominal cruise and 3D oscillation
  const bandPoints = straightSeries
    .map((p) => `${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`)
    .concat(
      [...weaveSeries]
        .reverse()
        .map((p) => `${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`)
    )
    .join(" ");
  svg.append(el("polygon", { points: bandPoints, class: "spark-band" }));

  svg.append(
    el("path", { d: toPath(straightSeries), class: "spark-line spark-cruise" }),
    el("path", { d: toPath(weaveSeries), class: "spark-line spark-weave" })
  );

  // Direct end-of-line Tufte labels (separated gently if close)
  const lastStraight = straightSeries[straightSeries.length - 1];
  const lastWeave = weaveSeries[weaveSeries.length - 1];
  let yLabelStraight = sy(lastStraight[1]) + 3;
  let yLabelWeave = sy(lastWeave[1]) + 3;
  if (Math.abs(yLabelStraight - yLabelWeave) < 12) {
    yLabelStraight -= 6;
    yLabelWeave += 6;
  }
  svg.append(
    el("text", { x: W - pad.r + 8, y: yLabelStraight, class: "spark-label spark-label-cruise" }, "cruise"),
    el("text", { x: W - pad.r + 8, y: yLabelWeave, class: "spark-label spark-label-weave" }, "3D osc.")
  );

  const cursor = el("line", { y1: pad.t - 2, y2: H - pad.b + 2, class: "spark-cursor" });
  const dotStraight = el("circle", { r: 3.5, class: "spark-dot spark-dot-cruise" });
  const dotWeave = el("circle", { r: 3.5, class: "spark-dot spark-dot-weave" });
  svg.append(cursor, dotStraight, dotWeave);

  function nearestIndex(series, t) {
    let lo = 0;
    let hi = series.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (series[mid][0] < t) lo = mid + 1;
      else hi = mid;
    }
    return lo && Math.abs(series[lo - 1][0] - t) < Math.abs(series[lo][0] - t) ? lo - 1 : lo;
  }

  let lastRendered = NaN;
  function syncCursor() {
    const t = Number(heroSlider.value);
    if (Math.abs(t - lastRendered) < 1e-4) return;
    lastRendered = t;

    const iS = nearestIndex(straightSeries, t);
    const iW = nearestIndex(weaveSeries, t);
    const pS = straightSeries[iS];
    const pW = weaveSeries[iW];
    const cx = sx(t);

    cursor.setAttribute("x1", cx.toFixed(1));
    cursor.setAttribute("x2", cx.toFixed(1));
    dotStraight.setAttribute("cx", sx(pS[0]).toFixed(1));
    dotStraight.setAttribute("cy", sy(pS[1]).toFixed(1));
    dotWeave.setAttribute("cx", sx(pW[0]).toFixed(1));
    dotWeave.setAttribute("cy", sy(pW[1]).toFixed(1));

    if (readout) {
      readout.innerHTML =
        `Instantaneous 3D error at <strong>${t.toFixed(1)} s</strong>: ` +
        `<span class="readout-cruise">cruise ${pS[1].toFixed(2)} m</span> · ` +
        `<span class="readout-weave">3D osc. ${pW[1].toFixed(2)} m</span>`;
    }
  }

  function timeFromPointer(event) {
    const pt = svg.createSVGPoint();
    pt.x = event.clientX;
    pt.y = event.clientY;
    const local = pt.matrixTransform(svg.getScreenCTM().inverse());
    const frac = Math.max(0, Math.min(1, (local.x - pad.l) / (W - pad.l - pad.r)));
    return tStart + frac * (tEnd - tStart);
  }

  function scrubTo(event) {
    const t = timeFromPointer(event);
    heroSlider.value = t.toFixed(2);
    heroSlider.dispatchEvent(new Event("input", { bubbles: true }));
    syncCursor();
  }

  let dragging = false;
  svg.addEventListener("pointerdown", (event) => {
    dragging = true;
    svg.setPointerCapture(event.pointerId);
    scrubTo(event);
  });
  svg.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    scrubTo(event);
  });
  svg.addEventListener("pointerup", () => { dragging = false; });
  svg.addEventListener("pointercancel", () => { dragging = false; });

  function loop() {
    syncCursor();
    window.requestAnimationFrame(loop);
  }

  syncCursor();
  window.requestAnimationFrame(loop);
})();
