// Hero: the two recorded runs in paired, orbitable 3D scenes that share one camera.
(() => {
  "use strict";
  const S = window.Scene3D, F = window.FlightScene;
  const slider = document.querySelector("#feature-time");
  if (!S || !F || !slider) return;

  const rig = S.createRig(F.presets, "Chase");
  const views = [...document.querySelectorAll("[data-chase]")].map(element => {
    const key = element.dataset.chase, view = S.createView(element.querySelector("canvas"), rig);
    F.bindPicks(key, view);
    return { key, view, last: "" };
  });

  function tick() {
    for (const item of views) {
      const { key, view } = item, l = F.link(key), state = `${slider.value}|${l.hover}|${l.pin}`;
      const now = F.sample(key, Number(slider.value)).truth.p;
      const settling = rig.followMix > 0 && view.followAt && Math.hypot(...now.map((v, i) => v - view.followAt[i])) > 0.004;
      if (view.visible && (view.dirty || settling || state !== item.last)) {
        view.dirty = false; item.last = state;
        F.draw(view, key, Number(slider.value), { frustum: 3, showForce: rig.followMix > 0.5 });
      }
    }
    requestAnimationFrame(tick);
  }
  tick();
})();
