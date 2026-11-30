(() => {
  const featureTime = document.querySelector("#feature-time");
  const featureClock = document.querySelector("#feature-clock");
  const featurePlay = document.querySelector("#feature-play");
  let featurePlaying = false;
  let previousFrame = performance.now();
  const setPlayback = playing => {
    featurePlaying = playing;
    featurePlay.textContent = playing ? "Pause" : "Play";
    featurePlay.setAttribute("aria-label", `${playing ? "Pause" : "Play"} recorded run`);
  };
  featurePlay.addEventListener("click", () => setPlayback(!featurePlaying));
  featureTime.addEventListener("input", () => {
    setPlayback(false);
    featureClock.value = `${Number(featureTime.value).toFixed(1)} s`;
  });
  function advanceFeature(now) {
    if (featurePlaying && !document.hidden) {
      const delta = Math.min(.1, (now - previousFrame) / 1000);
      let time = Number(featureTime.value) + delta * 3;
      if (time > Number(featureTime.max)) time = Number(featureTime.min);
      featureTime.value = time;
      featureClock.value = `${time.toFixed(1)} s`;
    }
    previousFrame = now;
    requestAnimationFrame(advanceFeature);
  }
  requestAnimationFrame(advanceFeature);

  const progress = document.querySelector("#drift-progress");
  const driftSvg = document.querySelector("#drift-demo");
  const driftState = document.querySelector("#drift-state");
  const driftParts = Object.fromEntries([
    "future-path", "actual-path", "estimated-path", "drift-uncertainty",
    "drift-gap", "actual-point", "estimated-point", "actual-label", "estimated-label"
  ].map(id => [id, driftSvg.getElementById(id)]));

  const sample = (t, estimated = false) => {
    const x = 112 + 730 * t;
    const y = 270 - 110 * Math.sin(Math.PI * t) + 13 * Math.sin(3 * Math.PI * t);
    if (!estimated) return {x, y};
    return {x: x + 76 * t * t, y: y + 61 * t * t};
  };
  const pathTo = (end, estimated) => {
    const steps = Math.max(1, Math.ceil(end * 90));
    return Array.from({length: steps + 1}, (_, i) => {
      const p = sample(end * i / steps, estimated);
      return `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
    }).join(" ");
  };

  driftParts["future-path"].setAttribute("d", pathTo(1, false));
  function drawDrift() {
    const t = Number(progress.value) / 100;
    const actual = sample(t);
    const estimated = sample(t, true);
    driftParts["actual-path"].setAttribute("d", pathTo(t, false));
    driftParts["estimated-path"].setAttribute("d", pathTo(t, true));
    driftParts["drift-uncertainty"].setAttribute("cx", estimated.x);
    driftParts["drift-uncertainty"].setAttribute("cy", estimated.y);
    driftParts["drift-uncertainty"].setAttribute("rx", 9 + 42 * t * t);
    driftParts["drift-uncertainty"].setAttribute("ry", 6 + 26 * t * t);
    for (const [id, p] of [["actual-point", actual], ["estimated-point", estimated]]) {
      driftParts[id].setAttribute("cx", p.x);
      driftParts[id].setAttribute("cy", p.y);
    }
    for (const [id, p, offset] of [["actual-label", actual, -15], ["estimated-label", estimated, 31]]) {
      driftParts[id].setAttribute("x", p.x + 11);
      driftParts[id].setAttribute("y", p.y + offset);
    }
    const gap = driftParts["drift-gap"];
    gap.setAttribute("x1", actual.x);
    gap.setAttribute("y1", actual.y);
    gap.setAttribute("x2", estimated.x);
    gap.setAttribute("y2", estimated.y);
    driftState.textContent = t < .03 ? "The paths begin at the same position." :
      t < .45 ? "Small errors begin to accumulate." :
      t < .8 ? "The estimate continues, unaware of its offset." :
      "The position gap grows with continued integration.";
  }
  progress.addEventListener("input", drawDrift);
  drawDrift();

  const viewSvg = document.querySelector("#view-demo");
  const handle = viewSvg.getElementById("camera-handle");
  const scene = {
    field: viewSvg.getElementById("camera-field"),
    rayA: viewSvg.getElementById("ray-a"), rayB: viewSvg.getElementById("ray-b"),
    pixelA: viewSvg.getElementById("pixel-a"), pixelB: viewSvg.getElementById("pixel-b"),
    labelA: viewSvg.getElementById("pixel-a-label"), labelB: viewSvg.getElementById("pixel-b-label"),
    caption: viewSvg.getElementById("camera-caption"), status: document.querySelector("#view-state")
  };
  const landmarks = [{x: 350, y: 190}, {x: 350, y: 95}];
  const camera = {x: 350, y: 315};
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  function drawView() {
    handle.setAttribute("transform", `translate(${camera.x} ${camera.y})`);
    scene.caption.setAttribute("x", camera.x + 24);
    scene.caption.setAttribute("y", camera.y + 6);
    scene.field.setAttribute("d", `M${camera.x} ${camera.y} L${camera.x - 130} 78 L${camera.x + 130} 78 Z`);
    let visible = 0;
    const imagePositions = [];
    landmarks.forEach((landmark, index) => {
      const ray = index ? scene.rayB : scene.rayA;
      const pixel = index ? scene.pixelB : scene.pixelA;
      const label = index ? scene.labelB : scene.labelA;
      ray.setAttribute("x1", camera.x);
      ray.setAttribute("y1", camera.y);
      const imageX = 802 + 200 * (landmark.x - camera.x) / (camera.y - landmark.y);
      imagePositions.push(imageX);
      const inFrame = imageX >= 702 && imageX <= 902;
      if (inFrame) visible += 1;
      pixel.setAttribute("cx", imageX);
      label.setAttribute("x", clamp(imageX + 12, 703, 897));
      pixel.style.opacity = inFrame ? "1" : "0";
      label.style.opacity = inFrame ? "1" : "0";
    });
    const separation = Math.abs(imagePositions[0] - imagePositions[1]);
    scene.status.textContent = visible < 2 ? "At least one depth hypothesis now projects outside this camera image." :
      separation < 2 ? "Both possible depths predict the same image point. This view cannot choose between them." :
      "The predictions separate: the nearer candidate shifts farther across the image.";
  }

  function moveTo(x, y) {
    camera.x = clamp(x, 110, 510);
    camera.y = clamp(y, 235, 355);
    drawView();
  }
  function pointerPosition(event) {
    const point = viewSvg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    return point.matrixTransform(viewSvg.getScreenCTM().inverse());
  }
  let dragOffset = {x: 0, y: 0};
  handle.addEventListener("pointerdown", event => {
    handle.setPointerCapture(event.pointerId);
    const p = pointerPosition(event);
    dragOffset = {x: camera.x - p.x, y: camera.y - p.y};
  });
  handle.addEventListener("pointermove", event => {
    if (!handle.hasPointerCapture(event.pointerId)) return;
    const p = pointerPosition(event);
    moveTo(p.x + dragOffset.x, p.y + dragOffset.y);
  });
  handle.addEventListener("keydown", event => {
    const changes = {ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10]};
    if (!changes[event.key]) return;
    event.preventDefault();
    const [dx, dy] = changes[event.key];
    moveTo(camera.x + dx, camera.y + dy);
  });
  drawView();

  const recording = window.CHASE_DATA;
  const comparisonSlider = document.querySelector("#comparison-time");
  if (!recording?.cases?.straight || !recording?.cases?.weave_3d) {
    document.querySelector("#comparison-clock").textContent = "Recording unavailable";
    comparisonSlider.disabled = true;
    return;
  }

  const grid = document.querySelector("#comparison-grid");
  const svgNS = "http://www.w3.org/2000/svg";
  const start = recording.meta.start;
  const end = recording.meta.end;
  const maxError = .6;
  const plotX = time => 86 + 806 * (time - start) / (end - start);
  const plotY = error => 352 - 260 * error / maxError;
  const positionError = row => Math.hypot(...row[1].slice(0, 3).map((value, axis) => value - row[2][axis]));
  const add = (tag, attrs, label) => {
    const element = document.createElementNS(svgNS, tag);
    Object.entries(attrs).forEach(([name, value]) => element.setAttribute(name, value));
    if (label != null) element.textContent = label;
    grid.appendChild(element);
  };
  for (const value of [0, .2, .4, .6]) {
    const y = plotY(value);
    add("line", {x1: 86, y1: y, x2: 892, y2: y, class: "chart-gridline"});
    add("text", {x: 68, y: y + 5, "text-anchor": "end", class: "chart-tick"}, value.toFixed(1));
  }
  for (const time of [8, 16, 24, 32, 40]) {
    const x = plotX(time);
    add("line", {x1: x, y1: 92, x2: x, y2: 352, class: "chart-gridline vertical"});
    add("text", {x, y: 380, "text-anchor": "middle", class: "chart-tick"}, String(time));
  }
  const cases = [
    {key: "straight", path: "cruise-error-line", point: "cruise-error-point", output: "cruise-error-value"},
    {key: "weave_3d", path: "oscillation-error-line", point: "oscillation-error-point", output: "oscillation-error-value"}
  ];
  cases.forEach(item => {
    const d = recording.cases[item.key].map((row, index) =>
      `${index ? "L" : "M"}${plotX(row[0]).toFixed(2)} ${plotY(positionError(row)).toFixed(2)}`
    ).join(" ");
    document.getElementById(item.path).setAttribute("d", d);
  });
  function drawComparison() {
    const time = Number(comparisonSlider.value);
    const index = Math.max(0, Math.min(recording.cases.straight.length - 1, Math.round((time - start) * 10)));
    const cursorX = plotX(recording.cases.straight[index][0]);
    const cursor = document.querySelector("#comparison-cursor");
    cursor.setAttribute("x1", cursorX);
    cursor.setAttribute("x2", cursorX);
    document.querySelector("#comparison-clock").textContent = `${time.toFixed(1)} s`;
    cases.forEach(item => {
      const row = recording.cases[item.key][index];
      const error = positionError(row);
      const point = document.getElementById(item.point);
      point.setAttribute("cx", plotX(row[0]));
      point.setAttribute("cy", plotY(error));
      document.getElementById(item.output).textContent = `${error.toFixed(3)} m`;
    });
  }
  comparisonSlider.addEventListener("input", drawComparison);
  drawComparison();
})();
