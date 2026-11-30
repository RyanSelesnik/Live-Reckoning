(() => {
  "use strict";

  const svg = document.querySelector("#view-demo");
  if (!svg) return;

  const handle = svg.getElementById("camera-handle");
  const playButton = document.querySelector("#view-demo-play");
  const resetButton = document.querySelector("#view-demo-reset");
  const scene = {
    field: svg.getElementById("camera-field"),
    wedge1: svg.getElementById("wedge-1"),
    wedge2: svg.getElementById("wedge-2"),
    overlap: svg.getElementById("wedge-overlap"),
    rayA: svg.getElementById("ray-a"),
    rayB: svg.getElementById("ray-b"),
    pixelA: svg.getElementById("pixel-a"),
    pixelB: svg.getElementById("pixel-b"),
    labelA: svg.getElementById("pixel-a-label"),
    labelB: svg.getElementById("pixel-b-label"),
    caption: svg.getElementById("camera-caption"),
    metric: document.querySelector("#parallax-metric"),
    status: document.querySelector("#view-state")
  };

  const landmarks = [
    { x: 350, y: 190 },
    { x: 350, y: 95 }
  ];
  const worldBounds = { minX: 20, maxX: 590, minY: 52, maxY: 382 };
  const initialCamera = { x: 350, y: 315 };
  const offsetCamera = { x: 256, y: 315 };
  const camera = { ...offsetCamera };
  const wedgeHalfAngle = 0.068; // ~3.9 deg schematic +/-1 px angular uncertainty cone
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const smooth = (u) => {
    const x = clamp(u, 0, 1);
    return x * x * (3 - 2 * x);
  };

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let playing = !reducedMotion;
  let visible = true;
  let phase = 0.58; // Start mid-sideways glide so crossing wedges are immediately legible
  let lastTime = null;
  const cycleMs = 13500; // Slow, calm 13.5 s demonstration loop

  function syncPlayButton() {
    if (!playButton) return;
    playButton.textContent = playing ? "Pause" : "Play";
    playButton.setAttribute("aria-label", `${playing ? "Pause" : "Play"} parallax demonstration`);
  }

  function pauseAuto() {
    if (!playing) return;
    playing = false;
    lastTime = null;
    syncPlayButton();
  }

  // Slow choreography:
  // 0.00-0.36: move straight forward along the ray & back (shows depth stays ambiguous)
  // 0.36-0.44: brief hold at view 1
  // 0.44-0.92: glide sideways to the left, pause briefly to read, glide back
  // 0.92-1.00: brief hold at view 1
  function demoPosition(p) {
    if (p < 0.16) {
      const k = smooth(p / 0.16);
      return { x: initialCamera.x, y: initialCamera.y - 60 * k };
    }
    if (p < 0.24) {
      return { x: initialCamera.x, y: initialCamera.y - 60 };
    }
    if (p < 0.36) {
      const k = smooth((p - 0.24) / 0.12);
      return { x: initialCamera.x, y: initialCamera.y - 60 * (1 - k) };
    }
    if (p < 0.44) {
      return { ...initialCamera };
    }
    if (p < 0.64) {
      const k = smooth((p - 0.44) / 0.20);
      return { x: initialCamera.x - 118 * k, y: initialCamera.y };
    }
    if (p < 0.78) {
      return { x: initialCamera.x - 118, y: initialCamera.y };
    }
    if (p < 0.92) {
      const k = smooth((p - 0.78) / 0.14);
      return { x: initialCamera.x - 118 * (1 - k), y: initialCamera.y };
    }
    return { ...initialCamera };
  }

  // Build a large convex triangle for an angular wedge from origin toward target.
  function wedgeTriangle(origin, target, halfAngle) {
    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const baseAngle = Math.atan2(dy, dx);
    const reach = 720;
    const a1 = baseAngle - halfAngle;
    const a2 = baseAngle + halfAngle;
    return [
      { x: origin.x, y: origin.y },
      { x: origin.x + Math.cos(a1) * reach, y: origin.y + Math.sin(a1) * reach },
      { x: origin.x + Math.cos(a2) * reach, y: origin.y + Math.sin(a2) * reach }
    ];
  }

  // Sutherland-Hodgman convex polygon clipping.
  function signedArea(poly) {
    let area = 0;
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      area += a.x * b.y - b.x * a.y;
    }
    return area * 0.5;
  }

  function ensureCCW(poly) {
    return signedArea(poly) < 0 ? [...poly].reverse() : poly;
  }

  function clipPolygon(subject, clip) {
    let output = ensureCCW(subject);
    const clipper = ensureCCW(clip);
    for (let i = 0; i < clipper.length; i += 1) {
      const cp1 = clipper[i];
      const cp2 = clipper[(i + 1) % clipper.length];
      const input = output;
      output = [];
      if (!input.length) break;

      const inside = (p) => (cp2.x - cp1.x) * (p.y - cp1.y) - (cp2.y - cp1.y) * (p.x - cp1.x) >= -1e-9;
      const intersect = (s, e) => {
        const dcX = cp1.x - cp2.x, dcY = cp1.y - cp2.y;
        const dpX = s.x - e.x, dpY = s.y - e.y;
        const denom = dcX * dpY - dcY * dpX;
        if (Math.abs(denom) < 1e-9) return e;
        const n1 = cp1.x * cp2.y - cp1.y * cp2.x;
        const n2 = s.x * e.y - s.y * e.x;
        return {
          x: (n1 * dpX - n2 * dcX) / denom,
          y: (n1 * dpY - n2 * dcY) / denom
        };
      };

      let s = input[input.length - 1];
      for (const e of input) {
        if (inside(e)) {
          if (!inside(s)) output.push(intersect(s, e));
          output.push(e);
        } else if (inside(s)) {
          output.push(intersect(s, e));
        }
        s = e;
      }
    }
    return output;
  }

  const worldBoxPoly = [
    { x: worldBounds.minX, y: worldBounds.minY },
    { x: worldBounds.maxX, y: worldBounds.minY },
    { x: worldBounds.maxX, y: worldBounds.maxY },
    { x: worldBounds.minX, y: worldBounds.maxY }
  ];

  function toSvgPoints(poly) {
    return poly.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  }

  const wedge1Poly = clipPolygon(
    wedgeTriangle(initialCamera, landmarks[0], wedgeHalfAngle),
    worldBoxPoly
  );
  const maxOverlapArea = Math.abs(signedArea(wedge1Poly)) || 1;
  if (scene.wedge1) scene.wedge1.setAttribute("points", toSvgPoints(wedge1Poly));

  function drawView() {
    handle.setAttribute("transform", `translate(${camera.x.toFixed(1)} ${camera.y.toFixed(1)})`);
    const dxFromOrigin = camera.x - initialCamera.x;
    if (dxFromOrigin < -15) {
      scene.caption.setAttribute("x", (camera.x - 22).toFixed(1));
      scene.caption.setAttribute("text-anchor", "end");
    } else {
      scene.caption.setAttribute("x", (camera.x + 22).toFixed(1));
      scene.caption.setAttribute("text-anchor", "start");
    }
    scene.caption.setAttribute("y", (camera.y + 5).toFixed(1));
    scene.field.setAttribute(
      "d",
      `M${camera.x.toFixed(1)} ${camera.y.toFixed(1)} L${(camera.x - 155).toFixed(1)} 78 L${(camera.x + 155).toFixed(1)} 78 Z`
    );

    const wedge2Poly = clipPolygon(
      wedgeTriangle(camera, landmarks[0], wedgeHalfAngle),
      worldBoxPoly
    );
    const overlapPoly = clipPolygon(wedge1Poly, wedge2Poly);
    const overlapArea = Math.abs(signedArea(overlapPoly));
    const areaPct = clamp(Math.round((overlapArea / maxOverlapArea) * 100), 1, 100);
    const lateralMeters = Math.abs(camera.x - initialCamera.x) / 64;

    if (scene.wedge2) scene.wedge2.setAttribute("points", toSvgPoints(wedge2Poly));
    if (scene.overlap) scene.overlap.setAttribute("points", toSvgPoints(overlapPoly));

    let visibleCount = 0;
    const imagePositions = [];
    landmarks.forEach((landmark, index) => {
      const ray = index ? scene.rayB : scene.rayA;
      const pixel = index ? scene.pixelB : scene.pixelA;
      const label = index ? scene.labelB : scene.labelA;

      ray.setAttribute("x1", camera.x.toFixed(1));
      ray.setAttribute("y1", camera.y.toFixed(1));

      const imageX = 802 + (108 * (landmark.x - camera.x)) / (camera.y - landmark.y);
      imagePositions.push(imageX);

      const inFrame = imageX >= 702 && imageX <= 902;
      if (inFrame) visibleCount += 1;

      pixel.setAttribute("cx", imageX.toFixed(1));
      label.setAttribute("x", clamp(imageX, 718, 886).toFixed(1));
      label.setAttribute("text-anchor", "middle");
      pixel.style.opacity = inFrame ? "1" : "0";
      label.style.opacity = inFrame ? "1" : "0";
    });

    const separation = Math.abs(imagePositions[0] - imagePositions[1]);
    if (scene.metric) {
      scene.metric.textContent =
        `lateral shift ${lateralMeters.toFixed(1)} m · overlap ${areaPct}%`;
    }

    if (visibleCount < 2) {
      scene.status.textContent =
        "At least one depth hypothesis projects outside the camera field of view.";
    } else if (separation < 2) {
      const forward = initialCamera.y - camera.y > 8;
      scene.status.textContent = forward
        ? "Moving straight along the ray leaves both ±1 px wedges overlapping—near and far still project to one pixel."
        : "Along the original ray, both ±1 px wedges overlap into a long sliver—depth remains unconstrained.";
    } else if (areaPct > 35) {
      scene.status.textContent =
        "Small sideways shift begins to narrow the intersection region and separate the projected pixels.";
    } else {
      scene.status.textContent =
        "Wide sideways motion crosses the ±1 px wedges at an angle, collapsing depth uncertainty into a tight diamond.";
    }

    if (resetButton) {
      const aligned = Math.abs(camera.x - initialCamera.x) < 4;
      resetButton.textContent = aligned ? "Shift sideways" : "Align on ray";
    }
  }

  function moveTo(x, y) {
    camera.x = clamp(x, 110, 510);
    camera.y = clamp(y, 235, 355);
    drawView();
  }

  function pointerPosition(event) {
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    return point.matrixTransform(svg.getScreenCTM().inverse());
  }

  let dragOffset = { x: 0, y: 0 };

  handle.addEventListener("pointerdown", (event) => {
    pauseAuto();
    handle.setPointerCapture(event.pointerId);
    const p = pointerPosition(event);
    dragOffset = { x: camera.x - p.x, y: camera.y - p.y };
  });

  handle.addEventListener("pointermove", (event) => {
    if (!handle.hasPointerCapture(event.pointerId)) return;
    const p = pointerPosition(event);
    moveTo(p.x + dragOffset.x, p.y + dragOffset.y);
  });

  handle.addEventListener("keydown", (event) => {
    const changes = {
      ArrowLeft: [-12, 0],
      ArrowRight: [12, 0],
      ArrowUp: [0, -12],
      ArrowDown: [0, 12]
    };
    if (!changes[event.key]) return;
    event.preventDefault();
    pauseAuto();
    const [dx, dy] = changes[event.key];
    moveTo(camera.x + dx, camera.y + dy);
  });

  if (playButton) {
    playButton.addEventListener("click", () => {
      playing = !playing;
      lastTime = null;
      syncPlayButton();
    });
  }

  if (resetButton) {
    resetButton.addEventListener("click", () => {
      pauseAuto();
      const aligned = Math.abs(camera.x - initialCamera.x) < 4;
      const target = aligned ? offsetCamera : initialCamera;
      moveTo(target.x, target.y);
    });
  }

  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      entries.forEach((entry) => { visible = entry.isIntersecting; });
      lastTime = null;
    }, { threshold: 0 }).observe(svg);
  }

  function tick(now) {
    const delta = lastTime === null ? 0 : Math.max(0, Math.min(50, now - lastTime));
    lastTime = now;
    if (playing && visible) {
      phase = (phase + delta / cycleMs) % 1;
      const pos = demoPosition(phase);
      camera.x = pos.x;
      camera.y = pos.y;
      drawView();
    }
    window.requestAnimationFrame(tick);
  }

  if (playing) {
    const pos = demoPosition(phase);
    camera.x = pos.x;
    camera.y = pos.y;
  }
  syncPlayButton();
  drawView();
  window.requestAnimationFrame(tick);
})();
