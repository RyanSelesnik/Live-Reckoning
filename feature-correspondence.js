(() => {
  "use strict";

  const dataset = window.EXPERIMENT_DATA;
  if (!dataset) return;

  const cases = [
    {key: "straight", title: "Nominal cruise"},
    {key: "weave_3d", title: "3D oscillation"}
  ];
  const S = window.Scene3D, F = window.FlightScene;
  if (!S || !F) return;
  const rows = document.querySelector("#feature-rows");
  const slider = document.querySelector("#feature-time");
  const clock = document.querySelector("#feature-clock");
  const play = document.querySelector("#feature-play");
  const heroSlider = document.querySelector("#hero-feature-time");
  const heroClock = document.querySelector("#hero-feature-clock");
  const heroPlay = document.querySelector("#hero-feature-play");
  let playing = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let previous = performance.now();

  function setPlaying(value) {
    playing = value;
    play.textContent = value ? "Pause" : "Play";
    play.setAttribute("aria-label", `${value ? "Pause" : "Play"} feature playback`);
    if (heroPlay) {
      heroPlay.textContent = value ? "Pause" : "Play";
      heroPlay.setAttribute("aria-label", `${value ? "Pause" : "Play"} 3D playback`);
    }
  }

  function context(canvas) {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const box = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(box.width * dpr));
    const h = Math.max(1, Math.round(box.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return [ctx, box.width, box.height];
  }

  function build() {
    for (const item of cases) {
      const article = document.createElement("article");
      article.className = "feature-row";
      article.innerHTML = `
        <header><h3>${item.title}</h3></header>
        <figure class="image-plane"><canvas aria-label="${item.title}: matching features in the image plane"></canvas></figure>`;
      rows.appendChild(article);
      item.motion = dataset.motions[item.key];
      item.image = article.querySelector(".image-plane canvas");
      new IntersectionObserver(([entry]) => { item.visible = entry.isIntersecting; item.last = null; }, { rootMargin: "80px" }).observe(item.image);
      item.imageTarget = { canvas: item.image, picks: [] };
      F.bindPicks(item.key, item.imageTarget, 18);
      const at = e => { const b = item.image.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
      item.image.addEventListener("pointermove", e => item.imageTarget.onHover(at(e)));
      item.image.addEventListener("pointerleave", () => item.imageTarget.onHover(null));
      item.image.addEventListener("click", e => item.imageTarget.onPick(at(e)));
    }
  }

  // The sensor is drawn at its true 4:3 aspect ratio, centred in the panel.
  function drawImage(item, time) {
    const [ctx, W, H] = context(item.image);
    const now = F.sample(item.key, time), active = F.activeId(item.key, now);
    const k = Math.min(W / S.CAM.w, H / S.CAM.h), x0 = (W - S.CAM.w * k) / 2, y0 = (H - S.CAM.h * k) / 2;
    const at = (u, v) => [x0 + u * k, y0 + v * k];
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#151A26"; ctx.fillRect(x0, y0, S.CAM.w * k, S.CAM.h * k);
    ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, S.CAM.w * k, S.CAM.h * k); ctx.clip();

    const [cx, cy] = at(S.CAM.cx, S.CAM.cy);
    ctx.strokeStyle = "rgba(148, 163, 184, .45)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx - 7, cy); ctx.lineTo(cx + 7, cy); ctx.moveTo(cx, cy - 7); ctx.lineTo(cx, cy + 7); ctx.stroke();

    const tracks = new Map(), features = item.motion.features;
    for (let n = Math.max(0, now.n - 18); n <= now.n; n++) {
      features[n].forEach(f => {
        if (!tracks.has(f[0])) tracks.set(f[0], []);
        tracks.get(f[0]).push([...at(f[1], f[2]), n]);
      });
    }
    item.imageTarget.picks = [];
    tracks.forEach((track, id) => {
      const last = track[track.length - 1], current = last[2] === now.n;
      const colour = id === active ? "#FBBF24" : "#CBD5E1";
      ctx.strokeStyle = colour; ctx.globalAlpha = current ? 0.85 : 0.22; ctx.lineWidth = id === active ? 2.4 : 1.4;
      ctx.beginPath();
      track.forEach((p, i) => i && p[2] === track[i - 1][2] + 1 ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
      ctx.stroke(); ctx.globalAlpha = 1;
      if (!current) return;
      ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(last[0], last[1], id === active ? 5.5 : 3.6, 0, Math.PI * 2); ctx.fill();
      if (id === active) {
        ctx.strokeStyle = "rgba(251, 191, 36, .5)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(last[0], last[1], 10, 0, Math.PI * 2); ctx.stroke();
        const right = last[0] > W - 110;
        ctx.font = `11px ${S.MONO}`; ctx.textAlign = right ? "right" : "left";
        ctx.fillText(`${F.depthOf(now.truth, dataset.landmarks[id]).toFixed(1)} m away`, last[0] + (right ? -15 : 15), Math.max(14, last[1] - 8));
      }
      item.imageTarget.picks.push({ id, x: last[0], y: last[1] });
    });
    ctx.restore();
  }

  function draw() {
    clock.value = `${Number(slider.value).toFixed(1)} s`;
    if (heroSlider) heroSlider.value = slider.value;
    if (heroClock) heroClock.value = clock.value;
  }

  // Images repaint only when on screen and the time or selection changed.
  function paint() {
    const time = Number(slider.value);
    for (const item of cases) {
      const l = F.link(item.key), state = `${slider.value}|${l.hover}|${l.pin}`;
      if (!item.visible || state === item.last) continue;
      item.last = state;
      drawImage(item, time);
    }
  }

  function animate(now) {
    if (playing) {
      const dt = Math.min(.1, (now - previous) / 1000);
      let t = Number(slider.value) + dt * 3;
      if (t > Number(slider.max)) t = Number(slider.min);
      slider.value = t; draw();
    }
    paint(); previous = now; requestAnimationFrame(animate);
  }

  play.addEventListener("click", () => setPlaying(!playing));
  heroPlay?.addEventListener("click", () => setPlaying(!playing));
  slider.addEventListener("input", () => { setPlaying(false); draw(); });
  heroSlider?.addEventListener("input", () => {
    slider.value = heroSlider.value;
    setPlaying(false);
    draw();
  });
  setPlaying(playing);
  build(); draw(); requestAnimationFrame(animate);
})();
