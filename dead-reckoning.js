(() => {
  "use strict";

  const visual = document.querySelector(".dead-reckoning-visual");
  if (!visual) return;

  const NS = "http://www.w3.org/2000/svg";
  const svg = visual.querySelector("svg");
  const truePath = svg.querySelector(".true-guide");
  const estimatePath = svg.querySelector(".estimate-guide");
  const ribbon = svg.querySelector(".dead-reckoning-ribbon");
  const uncertainty = svg.querySelector(".dead-reckoning-uncertainty");
  const errorLine = svg.querySelector(".dead-reckoning-error");
  const correctionLine = svg.querySelector(".dead-reckoning-correction");
  const rayGroup = svg.querySelector(".dead-reckoning-rays");
  const rays = [...rayGroup.querySelectorAll("line")];
  const trueMarker = svg.querySelector(".dead-reckoning-true");
  const estimateMarker = svg.querySelector(".dead-reckoning-estimate");
  const steps = svg.querySelector(".dead-reckoning-steps");
  const status = visual.querySelector(".dead-reckoning-status");
  const playButton = visual.querySelector("[data-dead-reckoning-play]");
  const scrubInput = visual.querySelector("[data-dead-reckoning-scrub]");

  // Keep reference geometry paths so partial path rendering never relies on
  // stroke-dasharray + non-scaling-stroke (which can overshoot markers when scaled).
  function makeReferencePath(d) {
    const ref = document.createElementNS(NS, "path");
    ref.setAttribute("d", d);
    return ref;
  }

  const trueRef = makeReferencePath(truePath.getAttribute("d"));
  const estimateRef = makeReferencePath(estimatePath.getAttribute("d"));
  const trueLength = trueRef.getTotalLength();
  const estimateLength = estimateRef.getTotalLength();

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let playing = !reducedMotion;
  let phase = reducedMotion ? 0.68 : 0.18;
  let lastTime = null;
  let visible = true;
  let lastMessage = "";

  function syncPlayButton() {
    playButton.textContent = playing ? "Pause" : "Play";
    playButton.setAttribute("aria-label", `${playing ? "Pause" : "Play"} dead reckoning animation`);
  }

  function clamp(value, min = 0, max = 1) {
    return Math.max(min, Math.min(max, value));
  }

  function smooth(value) {
    const x = clamp(value);
    return x * x * (3 - 2 * x);
  }

  function point(refPath, length, progress) {
    return refPath.getPointAtLength(clamp(progress) * length);
  }

  function partialPath(refPath, length, progress) {
    if (progress <= 0.002) return "";
    const segments = Math.max(2, Math.ceil(progress * 64));
    const commands = [];
    for (let i = 0; i <= segments; i += 1) {
      const p = refPath.getPointAtLength((progress * i / segments) * length);
      commands.push(`${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
    }
    return commands.join(" ");
  }

  function mixPoint(a, b, amount) {
    return {
      x: a.x + (b.x - a.x) * amount,
      y: a.y + (b.y - a.y) * amount
    };
  }

  function positionGroup(group, p, dx, dy, showLabel) {
    group.setAttribute("transform", `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})`);
    const label = group.querySelector("text");
    label.setAttribute("x", dx);
    label.setAttribute("y", dy);
    label.style.opacity = showLabel ? 1 : 0;
  }

  function lineBetween(line, a, b) {
    line.setAttribute("x1", a.x);
    line.setAttribute("y1", a.y);
    line.setAttribute("x2", b.x);
    line.setAttribute("y2", b.y);
  }

  function ribbonFor(progress, fade) {
    if (progress <= 0.01) return "";
    const upper = [];
    const lower = [];
    const count = 32;

    for (let i = 0; i <= count; i += 1) {
      const u = progress * i / count;
      const length = u * estimateLength;
      const p = estimateRef.getPointAtLength(length);
      const before = estimateRef.getPointAtLength(Math.max(0, length - 1));
      const after = estimateRef.getPointAtLength(Math.min(estimateLength, length + 1));
      const dx = after.x - before.x;
      const dy = after.y - before.y;
      const magnitude = Math.hypot(dx, dy) || 1;
      const width = (2 + 29 * u) * fade;
      const nx = -dy / magnitude;
      const ny = dx / magnitude;
      upper.push({ x: p.x + nx * width, y: p.y + ny * width });
      lower.push({ x: p.x - nx * width, y: p.y - ny * width });
    }

    const points = upper.concat(lower.reverse());
    return points.map((p, index) => `${index ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ") + " Z";
  }

  function drawSteps(progress) {
    const count = Math.floor(progress * 8);
    const lines = [];
    for (let i = 1; i <= count; i += 1) {
      const u = i / 8;
      const p = point(estimateRef, estimateLength, u);
      const q = point(estimateRef, estimateLength, Math.min(1, u + 0.018));
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const magnitude = Math.hypot(dx, dy) || 1;
      const nx = -dy / magnitude;
      const ny = dx / magnitude;
      lines.push(`<line x1="${(p.x - nx * 5).toFixed(1)}" y1="${(p.y - ny * 5).toFixed(1)}" x2="${(p.x + nx * 5).toFixed(1)}" y2="${(p.y + ny * 5).toFixed(1)}" />`);
    }
    steps.innerHTML = lines.join("");
  }

  function setStatus(message) {
    if (message === lastMessage) return;
    lastMessage = message;
    status.textContent = message;
  }

  function draw() {
    const travel = smooth((phase - 0.03) / 0.62);
    const correction = smooth((phase - 0.72) / 0.14);
    const truePoint = point(trueRef, trueLength, travel);
    const rawEstimate = point(estimateRef, estimateLength, travel);
    const correctedEstimate = mixPoint(rawEstimate, truePoint, correction);
    const uncertaintyScale = Math.max(0.15, travel * (1 - 0.72 * correction));

    truePath.setAttribute("d", partialPath(trueRef, trueLength, travel));
    estimatePath.setAttribute("d", partialPath(estimateRef, estimateLength, travel));
    ribbon.setAttribute("d", ribbonFor(travel, 1 - 0.58 * correction));
    drawSteps(travel);

    const showLabels = travel > 0.06;
    positionGroup(trueMarker, truePoint, 12, 20, showLabels);
    positionGroup(estimateMarker, correctedEstimate, 12, -14, showLabels);
    lineBetween(errorLine, truePoint, correctedEstimate);
    errorLine.style.opacity = travel > 0.04 ? 0.25 + 0.75 * (1 - correction) : 0;

    uncertainty.setAttribute("cx", correctedEstimate.x);
    uncertainty.setAttribute("cy", correctedEstimate.y);
    uncertainty.setAttribute("rx", 10 + 31 * uncertaintyScale);
    uncertainty.setAttribute("ry", 7 + 20 * uncertaintyScale);
    uncertainty.setAttribute("transform", `rotate(-18 ${correctedEstimate.x} ${correctedEstimate.y})`);

    lineBetween(correctionLine, rawEstimate, truePoint);
    correctionLine.style.opacity = correction > 0.02 && correction < 0.98 ? 1 : 0;

    rays.forEach((ray, index) => {
      ray.setAttribute("x1", truePoint.x);
      ray.setAttribute("y1", truePoint.y);
      if (index === 0) {
        ray.setAttribute("x2", 830);
        ray.setAttribute("y2", 70);
      } else {
        ray.setAttribute("x2", 856);
        ray.setAttribute("y2", 218);
      }
    });
    rayGroup.style.opacity = correction;

    if (scrubInput) {
      scrubInput.value = (phase * 100).toFixed(1);
    }

    if (phase < 0.08) setStatus("Begin from a known position.");
    else if (phase < 0.45) setStatus("Measured motion advances the previous estimate.");
    else if (phase < 0.72) setStatus("Small heading and inertial errors accumulate into position drift.");
    else if (phase < 0.87) setStatus("Visual feature observations constrain the accumulated drift.");
    else setStatus("The corrected estimate becomes the next starting point.");
  }

  playButton.addEventListener("click", () => {
    playing = !playing;
    syncPlayButton();
    lastTime = null;
  });

  if (scrubInput) {
    scrubInput.addEventListener("input", () => {
      playing = false;
      syncPlayButton();
      phase = clamp(Number(scrubInput.value) / 100, 0, 1);
      lastTime = null;
      draw();
    });
  }

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        visible = entry.isIntersecting;
      });
      lastTime = null;
    }, { threshold: 0 });
    observer.observe(visual);
  }

  function tick(now) {
    const delta = lastTime === null ? 0 : Math.max(0, Math.min(50, now - lastTime));
    lastTime = now;
    if (playing && visible) {
      phase = (phase + delta / 9000) % 1;
      draw();
    }
    window.requestAnimationFrame(tick);
  }

  syncPlayButton();
  draw();
  window.requestAnimationFrame(tick);
})();
