(() => {
  "use strict";

  const svg = document.querySelector("#vins-world");
  const plannedPath = svg.querySelector("#planned-path");
  const estimatedPath = svg.querySelector("#estimated-path");
  const vehicle = svg.querySelector("#vehicle");
  const estimate = svg.querySelector("#estimate");
  const uncertainty = svg.querySelector("#uncertainty");
  const landmarksGroup = svg.querySelector("#landmarks");
  const raysGroup = svg.querySelector("#view-rays");
  const imagePointsGroup = svg.querySelector("#image-points");
  const slider = document.querySelector("#excitation");
  const sliderOutput = document.querySelector("#excitation-output");
  const diversityBar = document.querySelector("#diversity-bar");
  const uncertaintyBar = document.querySelector("#uncertainty-bar");
  const diversityValue = document.querySelector("#diversity-value");
  const uncertaintyValue = document.querySelector("#uncertainty-value");
  const figureKicker = document.querySelector("#figure-kicker");
  const figureStatus = document.querySelector("#figure-status");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ns = "http://www.w3.org/2000/svg";

  const landmarks = [
    {x: 522, y: 118, label: "feature A"},
    {x: 616, y: 238, label: "feature B"},
    {x: 454, y: 405, label: "feature C"}
  ];

  landmarks.forEach((landmark, index) => {
    const group = document.createElementNS(ns, "g");
    group.classList.add("landmark");
    group.innerHTML = `
      <circle cx="${landmark.x}" cy="${landmark.y}" r="9" />
      <path d="M${landmark.x - 15} ${landmark.y}H${landmark.x + 15}M${landmark.x} ${landmark.y - 15}V${landmark.y + 15}" />
      <text x="${landmark.x + 18}" y="${landmark.y - 15}">${landmark.label}</text>`;
    landmarksGroup.appendChild(group);

    const ray = document.createElementNS(ns, "line");
    ray.dataset.index = String(index);
    raysGroup.appendChild(ray);

    const point = document.createElementNS(ns, "circle");
    point.classList.add("image-point");
    point.setAttribute("r", index === 0 ? "7" : "5");
    imagePointsGroup.appendChild(point);
  });

  const stages = {
    opening: {
      kicker: "Motion changes the measurement",
      status: "A camera and IMU moving through one world",
      defaultExcitation: 35,
      time: .62
    },
    imu: {
      kicker: "Propagate",
      status: "IMU integration carries bias and noise forward",
      defaultExcitation: 12,
      time: .76
    },
    camera: {
      kicker: "Observe",
      status: "Image features constrain viewing direction",
      defaultExcitation: 22,
      time: .58
    },
    observability: {
      kicker: "Compare possibilities",
      status: "Similar viewpoints leave some directions weak",
      defaultExcitation: 4,
      time: .7
    },
    motion: {
      kicker: "Design the motion",
      status: "Varied viewpoints strengthen the visual constraint",
      defaultExcitation: 66,
      time: .72
    }
  };

  let stage = "opening";
  let time = stages.opening.time;
  let targetTime = time;
  let sliderTouched = false;
  let previous = performance.now();

  function pointAt(t, excitation) {
    const x = 93 + 492 * t;
    const amplitude = 94 * excitation;
    const y = 340 + amplitude * Math.sin(t * Math.PI * 2.15) * (.72 + .28 * t);
    return {x, y};
  }

  function estimateAt(t, excitation) {
    const truth = pointAt(t, excitation);
    const drift = (stage === "imu" ? 1 : .54) * (1 - .62 * excitation);
    return {
      x: truth.x + 47 * t * t * drift,
      y: truth.y + 58 * t * t * drift
    };
  }

  function pathUntil(end, excitation, estimated = false) {
    const count = 84;
    return Array.from({length: count + 1}, (_, index) => {
      const t = end * index / count;
      const point = estimated ? estimateAt(t, excitation) : pointAt(t, excitation);
      return `${index ? "L" : "M"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
    }).join(" ");
  }

  function update() {
    const excitation = Number(slider.value) / 100;
    const truth = pointAt(time, excitation);
    const estimated = estimateAt(time, excitation);
    const angle = Math.atan2(
      pointAt(Math.min(1, time + .01), excitation).y - pointAt(Math.max(0, time - .01), excitation).y,
      pointAt(Math.min(1, time + .01), excitation).x - pointAt(Math.max(0, time - .01), excitation).x
    ) * 180 / Math.PI;

    plannedPath.setAttribute("d", pathUntil(1, excitation));
    estimatedPath.setAttribute("d", pathUntil(time, excitation, true));
    vehicle.setAttribute("transform", `translate(${truth.x.toFixed(1)} ${truth.y.toFixed(1)}) rotate(${angle.toFixed(1)})`);
    estimate.setAttribute("transform", `translate(${estimated.x.toFixed(1)} ${estimated.y.toFixed(1)})`);

    const uncertaintyAmount = Math.round(94 - excitation * 58);
    uncertainty.setAttribute("cx", estimated.x);
    uncertainty.setAttribute("cy", estimated.y);
    uncertainty.setAttribute("rx", 16 + uncertaintyAmount * .38 * time);
    uncertainty.setAttribute("ry", 11 + uncertaintyAmount * .22 * time);
    uncertainty.setAttribute("transform", `rotate(${angle.toFixed(1)} ${estimated.x.toFixed(1)} ${estimated.y.toFixed(1)})`);

    raysGroup.querySelectorAll("line").forEach((ray, index) => {
      const landmark = landmarks[index];
      ray.setAttribute("x1", truth.x);
      ray.setAttribute("y1", truth.y);
      ray.setAttribute("x2", landmark.x);
      ray.setAttribute("y2", landmark.y);
    });

    imagePointsGroup.querySelectorAll("circle").forEach((point, index) => {
      const landmark = landmarks[index];
      const bearing = Math.atan2(landmark.y - truth.y, landmark.x - truth.x) - angle * Math.PI / 180;
      const px = 775 + Math.max(-52, Math.min(52, Math.tan(bearing) * 44));
      const py = 154 + index * 44 + Math.sin(time * 5 + index) * 4;
      point.setAttribute("cx", px.toFixed(1));
      point.setAttribute("cy", py.toFixed(1));
    });

    const diversity = Math.round(14 + excitation * 83);
    sliderOutput.value = `${Math.round(excitation * 100)}%`;
    diversityValue.textContent = `${diversity}%`;
    uncertaintyValue.textContent = `${uncertaintyAmount}%`;
    diversityBar.setAttribute("width", (212 * diversity / 100).toFixed(1));
    uncertaintyBar.setAttribute("width", (212 * uncertaintyAmount / 100).toFixed(1));
  }

  function setStage(nextStage) {
    if (stage === nextStage) return;
    stage = nextStage;
    document.body.dataset.stage = stage;
    figureKicker.textContent = stages[stage].kicker;
    figureStatus.textContent = stages[stage].status;
    targetTime = stages[stage].time;
    if (!sliderTouched || stage !== "motion") slider.value = stages[stage].defaultExcitation;
    document.querySelectorAll(".story-step").forEach(step => {
      step.classList.toggle("is-active", step.dataset.stage === stage);
    });
    update();
  }

  slider.addEventListener("input", () => {
    sliderTouched = true;
    update();
  });

  const steps = [...document.querySelectorAll(".story-step")];
  const observer = new IntersectionObserver(entries => {
    const visible = entries
      .filter(entry => entry.isIntersecting)
      .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (visible) setStage(visible.target.dataset.stage);
  }, {rootMargin: "-32% 0px -42% 0px", threshold: [0, .25, .5, .75]});
  steps.forEach(step => observer.observe(step));

  function animate(now) {
    if (!reducedMotion) {
      const dt = Math.min(.05, (now - previous) / 1000);
      time += (targetTime - time) * Math.min(1, dt * 4.5);
      if (stage === "opening" || stage === "camera") {
        time = Math.max(.08, Math.min(.92, time + Math.sin(now / 1450) * .00038));
      }
      update();
    }
    previous = now;
    requestAnimationFrame(animate);
  }

  document.body.dataset.stage = stage;
  steps[0].classList.add("is-active");
  update();
  requestAnimationFrame(animate);
})();
