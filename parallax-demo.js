(() => {
  "use strict";

  const svg = document.querySelector("#view-demo");
  if (!svg) return;

  const handle = svg.getElementById("camera-handle");
  const resetButton = document.querySelector("#view-demo-reset");
  const scene = {
    field: svg.getElementById("camera-field"),
    rayA: svg.getElementById("ray-a"),
    rayB: svg.getElementById("ray-b"),
    pixelA: svg.getElementById("pixel-a"),
    pixelB: svg.getElementById("pixel-b"),
    labelA: svg.getElementById("pixel-a-label"),
    labelB: svg.getElementById("pixel-b-label"),
    caption: svg.getElementById("camera-caption"),
    status: document.querySelector("#view-state")
  };

  const landmarks = [
    { x: 350, y: 190 },
    { x: 350, y: 95 }
  ];
  const initialCamera = { x: 350, y: 315 };
  const camera = { ...initialCamera };
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  function drawView() {
    handle.setAttribute("transform", `translate(${camera.x} ${camera.y})`);
    scene.caption.setAttribute("x", camera.x + 24);
    scene.caption.setAttribute("y", camera.y + 6);
    scene.field.setAttribute(
      "d",
      `M${camera.x} ${camera.y} L${camera.x - 130} 78 L${camera.x + 130} 78 Z`
    );

    let visible = 0;
    const imagePositions = [];
    landmarks.forEach((landmark, index) => {
      const ray = index ? scene.rayB : scene.rayA;
      const pixel = index ? scene.pixelB : scene.pixelA;
      const label = index ? scene.labelB : scene.labelA;

      ray.setAttribute("x1", camera.x);
      ray.setAttribute("y1", camera.y);

      const imageX = 802 + (200 * (landmark.x - camera.x)) / (camera.y - landmark.y);
      imagePositions.push(imageX);

      const inFrame = imageX >= 702 && imageX <= 902;
      if (inFrame) visible += 1;

      pixel.setAttribute("cx", imageX);
      label.setAttribute("x", clamp(imageX + 12, 703, 885));
      pixel.style.opacity = inFrame ? "1" : "0";
      label.style.opacity = inFrame ? "1" : "0";
    });

    const separation = Math.abs(imagePositions[0] - imagePositions[1]);
    if (visible < 2) {
      scene.status.textContent =
        "At least one depth hypothesis now projects outside this camera image.";
    } else if (separation < 2) {
      scene.status.textContent =
        "Both candidate depths project to the same pixel, so this view cannot distinguish them.";
    } else {
      scene.status.textContent =
        "Sideways motion creates parallax: the nearer candidate shifts farther across the image plane.";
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
      ArrowLeft: [-10, 0],
      ArrowRight: [10, 0],
      ArrowUp: [0, -10],
      ArrowDown: [0, 10]
    };
    if (!changes[event.key]) return;
    event.preventDefault();
    const [dx, dy] = changes[event.key];
    moveTo(camera.x + dx, camera.y + dy);
  });

  if (resetButton) {
    resetButton.addEventListener("click", () => {
      moveTo(initialCamera.x, initialCamera.y);
    });
  }

  drawView();
})();
