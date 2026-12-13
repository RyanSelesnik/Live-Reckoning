// Opening scene: world → quadrotor → exploded sensors → straight and weaving runs compared.
(() => {
  "use strict";
  const S = window.Scene3D, F = window.FlightScene, K = window.StoryKit;
  const runs = window.CHASE_DATA, experiment = window.EXPERIMENT_DATA, story = document.querySelector("#opening");
  if (!S || !F || !K || !story) return;
  const { key, clamp, lerp, add, turn, parts, still } = K, C = S.colours;
  const RUN = "weave_3d", HOLD_TIME = 20.2, LANDMARK = 1966;

  const track = {
    time: key([[0, 14], [0.3, HOLD_TIME], [0.76, HOLD_TIME], [0.97, 38.4]]),
    azim: key([[0, -116], [0.3, -58], [0.48, -52], [0.62, -62], [0.74, -70], [0.86, -112]]),
    elev: key([[0, 28], [0.3, 24], [0.46, 22], [0.74, 20], [0.86, 34]]),
    logDist: key([[0, Math.log(34)], [0.06, Math.log(32)], [0.3, Math.log(1.75)], [0.44, Math.log(1.7)], [0.58, Math.log(1.6)], [0.67, Math.log(1.9)], [0.74, Math.log(2)], [0.87, Math.log(12)]]),
    onDrone: key([[0.03, 0], [0.24, 1]]),
    compare: key([[0.75, 0], [0.86, 1]]),
    explode: key([[0.3, 0], [0.42, 1], [0.73, 1], [0.8, 0]]),
    names: key([[0.36, 0], [0.42, 1], [0.46, 1], [0.49, 0]]),
    imu: key([[0.46, 0], [0.5, 1], [0.58, 1], [0.61, 0]]),
    camera: key([[0.58, 0], [0.63, 1], [0.71, 1], [0.75, 0]]),
    modelScale: key([[0, 2.6], [0.28, 1], [0.76, 1], [0.88, 1.9]])
  };


  const paths = (runKey, column) => runs.cases[runKey].map((f) => f[column].slice(0, 3));
  const truth = { straight: paths("straight", 1), weave_3d: paths(RUN, 1) };
  const guess = { straight: paths("straight", 2), weave_3d: paths(RUN, 2) };
  const errorOf = (now) => Math.hypot(...add(now.truth.p, now.estimate.p, -1));

  function drawRun(view, runKey, now, alpha, withEstimate) {
    const { i } = now;
    view.line([now.truth.p, ...truth[runKey].slice(i + 1)], { color: S.rgba(C.ink, 0.28 * alpha), width: 1.1, dash: [4, 4] });
    view.line([...truth[runKey].slice(0, i + 1), now.truth.p], { color: S.rgba(C.ink, 0.9 * alpha), width: 1.9 });
    if (withEstimate > 0.02) view.line([...guess[runKey].slice(0, i + 1), now.estimate.p], { color: S.rgba(C.alert, withEstimate), width: 1.9 });
  }

  const meters = Object.fromEntries([...story.querySelectorAll("[data-meter]")].map((n) => [n.dataset.meter, { bar: n.querySelector("i"), value: n.querySelector("b") }]));

  function draw(stage, p, clock) {
    const { view, ctx, rig, text, drawModel } = stage;
    const time = track.time(p), compare = track.compare(p), explode = track.explode(p), imu = track.imu(p), camera = track.camera(p);
    const now = F.sample(RUN, time), other = F.sample("straight", time);
    const phone = stage.isPhone();

    const drone = add(now.truth.p, turn(now.truth.R, [0.07 * explode, 0, 0.12 * explode]));
    const between = [(now.truth.p[0] + other.truth.p[0]) / 2 - 2.2, 0, 4];
    stage.camera({
      azim: track.azim(p), elev: track.elev(p), clock,
      dist: Math.exp(track.logDist(p)) * (phone ? lerp(1.25, 0.85, track.onDrone(p) * (1 - compare)) : 1),
      target: [0, 1, 2].map((i) => lerp(lerp([17, 0, 2.6][i], drone[i], track.onDrone(p)), between[i], compare))
    });
    const near = clamp((10 - rig.dist) / 7), far = 1 - near * 0.75;
    view.grid({ x: [0, 36, 4], y: [-8, 8, 4] });
    view.cloud(experiment.landmarks, `rgba(100, 116, 139, ${0.36 * far})`, 1.7);
    drawRun(view, RUN, now, 1, compare);
    if (compare > 0.02) drawRun(view, "straight", other, compare, compare);

    const scale = track.modelScale(p), spin = still ? 0.6 : clock / 1000 * 5 * (1 - explode * 0.93);
    const focus = imu > camera ? { id: "imu", amount: imu } : { id: "camera", amount: camera };
    if (compare > 0.02) {
      [[other, "straight"], [now, "weaving"]].forEach(([run, name]) => {
        view.ellipsoid(run.estimate.p, run.frame[3].map((v) => v * compare), run.frame[4], C.alert);
        view.line([run.truth.p, run.estimate.p], { color: S.rgba(C.alert, compare), width: 1.4, dash: [2, 2] });
        text(run.truth.p, `${name} · ${errorOf(run).toFixed(2)} m off`, { alpha: compare, dy: -34, align: "center", weight: 600 });
      });
      ctx.save(); ctx.globalAlpha = clamp(compare * 2 - 0.6); drawModel(other.truth, scale, 0, { amount: 0 }, spin); ctx.restore();
    }

    // Camera: a pixel fixes a ray, not a distance along it.
    const model = () => drawModel(now.truth, scale, explode, focus, spin);
    const lens = add(add([0.142, 0, 0.018], parts[3].away, explode), [0, 0, 0]);
    const eyePose = { p: S.bodyToWorld(now.truth, lens), R: now.truth.R };
    const feature = experiment.motions[RUN].features[now.n].find((f) => f[0] === LANDMARK);
    const shown = model();
    if (camera > 0.02 && feature) {
      ctx.save(); ctx.globalAlpha = camera;
      view.frustum(eyePose, 0.42);
      const along = (d) => S.bodyToWorld(eyePose, S.pixelToBody(feature[1], feature[2], d));
      view.line([along(0), along(6)], { color: S.rgba(C.amber, 0.2), width: 6 });
      view.line([along(0), along(6)], { color: C.amber, width: 1.8 });
      view.dot(along(0.42), 4.5, C.amber, "#FFFFFF");
      ctx.restore();
      text(along(0.42), "one pixel", { color: "#B45309", alpha: camera, dx: -8, dy: -22, align: "right", leader: true });
      [0.62, 0.86].forEach((d, i) => {
        ctx.save(); ctx.globalAlpha = camera; view.dot(along(d), 6, "#FAF9F6", C.amber); ctx.restore();
        if (!phone || !i) text(along(d), i ? "or here?" : "here?", { color: "#B45309", alpha: camera, dx: 8, dy: 18 });
      });
    }
    // IMU: the specific force computed from the recorded motion at this instant.
    if (imu > 0.02) {
      const seat = shown.at(add([0, 0, 0.026], shown.offset("imu"))), size = 0.026;
      ctx.save(); ctx.globalAlpha = imu;
      view.arrow(seat, add(seat, [0, 0, -9.81 * size]), C.soft, 1.6);
      view.arrow(seat, add(seat, now.force, size), C.plum, 2.6);
      ctx.restore();
      text(add(seat, now.force, size), `feels ${Math.hypot(...now.force).toFixed(1)} m/s²`, { color: C.plum, alpha: imu, dx: 8, dy: 4, weight: 600 });
      text(add(seat, [0, 0, -9.81 * size]), "gravity", { color: C.soft, alpha: imu, dx: 8, dy: 4 });
    }
    const names = track.names(p);
    if (names > 0.02) parts.filter((q) => q.name && (!phone || ["imu", "camera", "computer"].includes(q.id))).forEach((q) => {
      const strong = q.id === "imu" || q.id === "camera", reach = phone ? 26 : 62;
      text(shown.at(add(q.at, q.away, explode)), phone ? q.name.split(":")[0] : q.name, {
        alpha: names * (strong ? 1 : 0.72), color: q.id === "imu" ? C.plum : q.id === "camera" ? C.teal : C.soft,
        dx: q.side * reach, dy: q.id === "camera" ? 34 : -6, align: q.side > 0 ? "left" : "right", leader: true, weight: strong ? 600 : 400
      });
    });

    [["straight", other], ["weave", now]].forEach(([name, run]) => {
      meters[name].value.textContent = `${errorOf(run).toFixed(2)} m`; meters[name].bar.style.width = `${Math.min(100, errorOf(run) / 0.6 * 100)}%`;
    });
  }

  // The contents rail waits until the opening has scrolled away.
  const hideRail = () => document.body.classList.toggle("in-opening", story.getBoundingClientRect().bottom > window.innerHeight * 1.02);
  addEventListener("scroll", hideRail, { passive: true }); addEventListener("resize", hideRail); hideRail();
  K.createStage(story, draw);
})();
