// The storyboard: eight pictures of the whole story. It sits large under the title, docks to the top
// as you scroll, and fills in caption by caption. Space and the arrow keys step between captions.
(() => {
  "use strict";
  const board = document.getElementById("reading-timeline"), K = window.StoryKit;
  if (!board || !K) return;
  const still = K.still, clamp = K.clamp, details = document.getElementById("details"), cue = document.getElementById("scroll-cue");
  const frames = [...board.querySelectorAll("nav a")].map((link) => {
    const ticks = link.querySelector(".board-ticks"), steps = [];
    link.dataset.sections.split(" ").forEach((id) => {
      const section = document.getElementById(id);
      (K.beats.get(section) || []).forEach((beat) => { const tick = document.createElement("i"); ticks.append(tick); steps.push({ section, beat, tick }); });
    });
    return { link, steps };
  });
  const all = frames.flatMap((f) => f.steps);
  const topOf = (node) => node.getBoundingClientRect().top + scrollY;
  const startOf = ({ section, beat }) => topOf(section) + beat.start * innerHeight, restOf = ({ section, beat }) => topOf(section) + beat.rest * innerHeight;

  let waiting = false;
  function update() {
    waiting = false;
    if (cue) cue.style.setProperty("--cue", clamp(1 - scrollY / (innerHeight * 0.12)).toFixed(3));
    const y = scrollY, dock = innerWidth <= 780 ? 1 : clamp(y / (innerHeight * 0.55));
    board.style.setProperty("--dock", (dock * dock * (3 - 2 * dock)).toFixed(4)); board.classList.toggle("is-docked", dock > 0.95);
    const starts = [...all.map(startOf), topOf(details)];
    all.forEach((s, i) => s.tick.style.setProperty("--fill", clamp((y - starts[i]) / (starts[i + 1] - starts[i])).toFixed(3)));
    const now = y > starts[all.length] - innerHeight * 0.5 ? null : all.findLast((_, i) => y >= starts[i] - innerHeight * 0.3);
    frames.forEach(({ link, steps }) => { if (now && steps.includes(now)) link.setAttribute("aria-current", "step"); else link.removeAttribute("aria-current"); });
  }
  const schedule = () => { if (!waiting) { waiting = true; requestAnimationFrame(update); } };
  const go = (top) => scrollTo({ top, behavior: still ? "auto" : "smooth" });

  // One caption forwards or back. Returns false once the story is over, so the key does its usual job.
  let heading = null, until = 0;
  function step(direction) {
    const from = performance.now() < until ? heading : scrollY, stops = [0, ...all.slice(1).map(restOf), topOf(details) - 60];
    const next = direction > 0 ? stops.find((s) => s > from + 12) : stops.findLast((s) => s < from - 12);
    if (next === undefined || from > stops.at(-1) + 12) return false;
    heading = next; until = performance.now() + 700; go(next); return true;
  }
  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.target.closest("input, select, textarea, button, summary, [contenteditable]")) return;
    const forward = e.key === "PageDown" || e.key === "ArrowRight" || (e.key === " " && !e.shiftKey), back = e.key === "PageUp" || e.key === "ArrowLeft" || (e.key === " " && e.shiftKey);
    if ((forward || back) && step(forward ? 1 : -1)) e.preventDefault();
  });
  document.querySelectorAll(".scroll-skip").forEach((link) => link.addEventListener("click", (e) => { if (step(1)) e.preventDefault(); }));
  board.querySelectorAll('a[href^="#"]').forEach((link) => link.addEventListener("click", (e) => {
    const id = link.hash.slice(1), target = document.getElementById(id); if (!target) return;
    e.preventDefault(); go(id === "top" ? 0 : topOf(target) - (id === "details" ? 60 : 0)); history.replaceState(null, "", id === "top" ? location.pathname : link.hash);
  }));
  addEventListener("scroll", schedule, { passive: true }); addEventListener("resize", schedule); addEventListener("load", schedule);
  update();
})();
