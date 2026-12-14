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
    // Two sensors: each is picked out as its word comes up. Camera: pixel, then ray, then "anywhere".
    sayImu: key([[0.375, 0], [0.395, 1], [0.42, 1], [0.432, 0]]), sayCamera: key([[0.428, 0], [0.44, 1], [0.47, 1], [0.485, 0]]),
    pixel: key([[0.6, 0], [0.625, 1], [0.645, 1], [0.665, 0]]), ray: key([[0.645, 0], [0.675, 1]]), anywhere: key([[0.675, 0], [0.7, 1]]),
    modelScale: key([[0, 2.6], [0.28, 1], [0.76, 1], [0.88, 1.9]])
  };


  // The hook: both recorded flights replay on a loop, side by side, each leaving its 95% uncertainty
  // behind as beads. The straight flight is moved sideways so the two can be told apart.
  const FROM = 8, TO = 41, PLAY = 7500, REST = 3200, LANE = 6, BEAD = 35, PICK = 210;
  const PAIR = [["straight", C.alert, "flying straight"], [RUN, C.teal, "weaving"]];
  // Light up one oval and tie the words to it. The outline is the ellipsoid's silhouette on screen.
  function explainOval(stage, lane, f, colour, alpha) {
    if (alpha < 0.02) return;
    const { view, ctx, text } = stage, p = lane(f[2].slice(0, 3)), o = view.project(p); if (!o) return;
    let xx = 0, xy = 0, yy = 0;
    for (let k = 0; k < 3; k++) {
      const q = view.project(p.map((v, m) => v + f[4][k + 3 * m] * f[3][k])); if (!q) return;
      const x = q.x - o.x, y = q.y - o.y; xx += x * x; xy += x * y; yy += y * y;
    }
    const mid = (xx + yy) / 2, d = Math.hypot((xx - yy) / 2, xy), up = stage.isPhone() ? 62 : 82, top = Math.sqrt(yy) + 3;
    K.faded(ctx, alpha, () => {
      ctx.beginPath(); ctx.ellipse(o.x, o.y, Math.sqrt(mid + d) + 2, Math.sqrt(Math.max(0, mid - d)) + 2, Math.atan2(2 * xy, xx - yy) / 2, 0, Math.PI * 2);
      ctx.fillStyle = S.rgba(colour, 0.3); ctx.fill(); ctx.strokeStyle = colour; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(o.x, o.y - top); ctx.lineTo(o.x, o.y - up + 7); ctx.lineWidth = 1.2; ctx.stroke();
    });
    text(p, "bigger oval = less sure where it is", { color: C.ink, align: "center", dy: -up, alpha });
  }
  function drawHook(stage, time, alpha, spin, done) {
    const { view, ctx, text, drawModel } = stage;
    PAIR.forEach(([run, colour, name]) => {
      const now = F.sample(run, time), lane = ([x, y, z]) => [x, y + (run === "straight" ? LANE : 0), z], { i } = now;
      K.faded(ctx, alpha, () => {
        view.line(truth[run].slice(i).map(lane), { color: S.rgba(C.ink, 0.22), width: 1.1, dash: [4, 4] });
        view.line([...truth[run].slice(0, i + 1), now.truth.p].map(lane), { color: C.ink, width: 1.8 });
        for (let n = 0; n <= i; n += BEAD) { const f = runs.cases[run][n]; view.ellipsoid(lane(f[2].slice(0, 3)), f[3], f[4], colour); }
        view.ellipsoid(lane(now.estimate.p), now.frame[3], now.frame[4], colour);
      });
      K.faded(ctx, alpha, () => drawModel({ p: lane(now.truth.p), R: now.truth.R }, 2.6, 0, { amount: 0 }, spin));
      const pick = stage.isPhone() ? PICK - 2 * BEAD : PICK;
      if (run === "straight") explainOval(stage, lane, runs.cases[run][pick], colour, alpha * clamp((i - pick - 25) / 18));
      text(lane(now.truth.p), done > 0.02 ? `${name}: ${errorOf(now).toFixed(2)} m off` : name, { color: colour, weight: 600, align: "center", dy: run === "straight" ? -40 : 46, alpha });
    });
  }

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
    const hook = 1 - clamp((p - 0.04) / 0.07), beat = clock % (PLAY + REST), played = still ? 1 : clamp(beat / PLAY);
    const looped = lerp(FROM, TO, played), pulse = still ? 1 : clamp(beat / 250) * clamp((PLAY + REST - beat) / 250);
    const time = track.time(p), compare = track.compare(p), explode = track.explode(p), imu = track.imu(p), camera = track.camera(p);
    const now = F.sample(RUN, time), other = F.sample("straight", time);
    const phone = stage.isPhone();

    const drone = add(now.truth.p, turn(now.truth.R, [0.07 * explode, 0, 0.12 * explode]));
    const between = [(now.truth.p[0] + other.truth.p[0]) / 2 - 2.2, 0, 4];
    stage.camera({
      azim: lerp(track.azim(p), -84, hook), elev: lerp(track.elev(p), 58, hook), clock,
      dist: lerp(Math.exp(track.logDist(p)), phone ? 27 : 29, hook) * (phone ? lerp(1.25, 0.85, track.onDrone(p) * (1 - compare)) : 1),
      target: [0, 1, 2].map((i) => lerp(lerp(lerp([17, 0, 2.6][i], (phone ? [15, 3, 2] : [15.2, -0.6, 1])[i], hook), drone[i], track.onDrone(p)), between[i], compare))
    });
    const near = clamp((10 - rig.dist) / 7), far = 1 - near * 0.75;
    view.grid({ x: [0, 36, 4], y: [-8, 8, 4] });
    view.cloud(experiment.landmarks, `rgba(118, 123, 126, ${0.36 * far * (1 - 0.45 * hook)})`, 1.7);
    // Pointing at a row in the comparison quietens the other run.
    const quiet = (id) => 1 - 0.75 * compare * stage.linked(id);
    K.faded(ctx, quiet("straight") * (1 - hook), () => drawRun(view, RUN, now, 1, compare));
    if (compare > 0.02) K.faded(ctx, quiet("weave"), () => drawRun(view, "straight", other, compare, compare));

    const scale = track.modelScale(p), spin = still ? 0.6 : clock / 1000 * 5 * (1 - explode * 0.93);
    if (hook > 0.02) drawHook(stage, looped, hook * pulse, still ? 0.6 : clock / 200, played >= 1 ? 1 : 0);
    const open = track.names(p), onImu = Math.max(imu, stage.linked("imu", Math.max(imu, track.sayImu(p))) * 0.8 * Math.max(open, imu));
    const onCamera = Math.max(camera, stage.linked("camera", Math.max(camera, track.sayCamera(p))) * 0.8 * Math.max(open, camera));
    const focus = onImu > onCamera ? { id: "imu", amount: onImu } : { id: "camera", amount: onCamera };
    const force = stage.linked("force", imu), pixel = stage.linked("pixel", track.pixel(p)), anywhere = track.anywhere(p), ray = track.ray(p);
    const rayOn = stage.linked("ray", ray * (1 - anywhere)), anyOn = stage.linked("anywhere", anywhere);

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
    let shown; if (hook < 0.98) { ctx.save(); ctx.globalAlpha = 1 - hook; shown = model(); ctx.restore(); }
    if (camera > 0.02 && feature) {
      ctx.save(); ctx.globalAlpha = camera;
      view.frustum(eyePose, 0.42);
      const along = (d) => S.bodyToWorld(eyePose, S.pixelToBody(feature[1], feature[2], d));
      const reach = 0.42 + 5.58 * ray;
      view.line([along(0), along(reach)], { color: S.rgba(C.amber, 0.2), width: 6 + 5 * rayOn });
      view.line([along(0), along(reach)], { color: C.amber, width: 1.8 + 0.8 * rayOn });
      view.dot(along(0.42), 4.5 + 2.5 * pixel, C.amber, "#FFFFFF");
      ctx.restore();
      text(along(0.42), "one pixel", { color: "#86683A", alpha: camera, dx: -8, dy: -22, align: "right", leader: true });
      [0.62, 0.86].forEach((d, i) => {
        K.faded(ctx, camera * anywhere, () => view.dot(along(d), 5.5 + 2 * anyOn, "#FAF9F6", C.amber));
        if (!phone || !i) text(along(d), i ? "or here?" : "here?", { color: "#86683A", alpha: camera * anywhere, dx: 8, dy: 18 });
      });
    }
    // IMU: the specific force computed from the recorded motion at this instant.
    if (imu > 0.02) {
      const seat = shown.at(add([0, 0, 0.026], shown.offset("imu"))), size = 0.026;
      ctx.save(); ctx.globalAlpha = imu;
      view.arrow(seat, add(seat, [0, 0, -9.81 * size]), C.soft, 1.6);
      view.arrow(seat, add(seat, now.force, size), C.plum, 2.2 + 1.2 * force);
      ctx.restore();
      text(add(seat, now.force, size), `feels ${Math.hypot(...now.force).toFixed(1)} m/s²`, { color: C.plum, alpha: imu, dx: 8, dy: 4, weight: 600 });
      text(add(seat, [0, 0, -9.81 * size]), "gravity", { color: C.soft, alpha: imu, dx: 8, dy: 4 });
    }
    const names = track.names(p);
    if (names > 0.02) parts.filter((q) => q.name && (!phone || ["imu", "camera", "computer"].includes(q.id))).forEach((q) => {
      const strong = q.id === "imu" || q.id === "camera", reach = phone ? 26 : 62;
      text(shown.at(add(q.at, q.away, explode)), phone ? q.name.split(":")[0] : q.name, {
        alpha: names * (strong ? 1 : 0.72) * (q.id === focus.id ? 1 : 1 - 0.65 * focus.amount), color: q.id === "imu" ? C.plum : q.id === "camera" ? C.teal : C.soft,
        dx: q.side * reach, dy: q.id === "camera" ? 34 : -6, align: q.side > 0 ? "left" : "right", leader: true, weight: strong ? 600 : 400
      });
    });

    [["straight", other], ["weave", now]].forEach(([name, run]) => {
      meters[name].value.textContent = `${errorOf(run).toFixed(2)} m`; meters[name].bar.style.width = `${Math.min(100, errorOf(run) / 0.6 * 100)}%`;
    });
  }

  K.createStage(story, draw);
})();
