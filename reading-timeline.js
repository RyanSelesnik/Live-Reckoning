(() => {
  const header = document.getElementById('reading-timeline');
  const nav = header ? header.querySelector('.timeline-toc') : null;
  if (!header || !nav) return;

  const links = Array.from(nav.querySelectorAll('a[href^="#"]'));
  const track = nav.querySelector('.timeline-track');
  const fill = nav.querySelector('.timeline-fill');
  const counter = header.querySelector('.timeline-counter');
  if (!links.length || !track || !fill) return;

  const stops = links
    .map((link) => {
      const id = link.getAttribute('href').slice(1);
      const target = document.getElementById(id);
      const dot = link.querySelector('.timeline-dot');
      return { link, id, target, dot };
    })
    .filter((s) => s.target && s.dot);

  if (stops.length < 2) return;

  let dotCenters = [];
  let trackStart = 0;
  let trackSpan = 0;
  let ticking = false;
  let vertical = false; // left rail on wide screens, top bar otherwise

  function measureTrack() {
    vertical = getComputedStyle(header).position === 'fixed';
    const navRect = nav.getBoundingClientRect();
    dotCenters = stops.map(({ dot }) => {
      const r = dot.getBoundingClientRect();
      return vertical
        ? r.top - navRect.top + r.height * 0.5
        : r.left - navRect.left + r.width * 0.5;
    });
    trackStart = dotCenters[0];
    trackSpan = Math.max(0, dotCenters[dotCenters.length - 1] - trackStart);
    const [start, size] = vertical ? ['top', 'height'] : ['left', 'width'];
    track.removeAttribute('style');
    fill.removeAttribute('style');
    track.style[start] = `${trackStart}px`;
    track.style[size] = `${trackSpan}px`;
    fill.style[start] = `${trackStart}px`;
  }

  function update() {
    ticking = false;
    const scrollY = window.scrollY || window.pageYOffset || 0;
    const maxScroll = Math.max(
      1,
      document.documentElement.scrollHeight - window.innerHeight
    );

    header.classList.toggle('is-scrolled', scrollY > 18);

    // Reading reference line slightly below the sticky bar (or the window top, beside the rail)
    const headerH = vertical ? 0 : header.getBoundingClientRect().height || 52;
    const anchorOffset = headerH + Math.min(140, window.innerHeight * 0.22);
    const anchorY = scrollY + anchorOffset;

    // Gather current section document tops
    // Anchor #top at the initial anchorOffset so progress starts cleanly at 0 px when scrollY === 0
    const tops = stops.map(({ target, id }, idx) => {
      if (idx === 0 && id === 'top') return anchorOffset;
      return target.getBoundingClientRect().top + scrollY;
    });

    // If user is at the very bottom of the page, complete the timeline cleanly
    const atBottom = scrollY >= maxScroll - 4;
    let activeIdx = 0;
    let progress = trackStart;

    if (atBottom) {
      activeIdx = stops.length - 1;
      progress = dotCenters[stops.length - 1] ?? trackStart + trackSpan;
    } else {
      for (let i = 0; i < stops.length; i++) {
        if (anchorY >= tops[i]) activeIdx = i;
      }

      if (activeIdx >= stops.length - 1) {
        progress = dotCenters[stops.length - 1] ?? trackStart + trackSpan;
      } else {
        const segStart = tops[activeIdx];
        const segEnd = Math.max(segStart + 1, tops[activeIdx + 1]);
        const frac = Math.max(0, Math.min(1, (anchorY - segStart) / (segEnd - segStart)));
        const x0 = dotCenters[activeIdx] ?? trackStart;
        const x1 = dotCenters[activeIdx + 1] ?? x0;
        progress = x0 + (x1 - x0) * frac;
      }
    }

    const fillLength = Math.max(0, Math.min(trackSpan, progress - trackStart));
    fill.style[vertical ? 'height' : 'width'] = `${fillLength}px`;

    stops.forEach(({ link }, i) => {
      let state = 'future';
      if (i < activeIdx) state = 'past';
      else if (i === activeIdx) state = 'current';
      if (link.dataset.state !== state) {
        link.dataset.state = state;
        if (state === 'current') link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      }
    });

    if (counter) {
      counter.textContent = `${activeIdx + 1} / ${stops.length}`;
    }
  }

  function scheduleUpdate() {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(update);
    }
  }

  // Smooth scrolling on timeline click (respects reduced motion)
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  stops.forEach(({ link, target, id }) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      if (id === 'top') {
        window.scrollTo({
          top: 0,
          behavior: reduceMotion.matches ? 'auto' : 'smooth',
        });
      } else {
        target.scrollIntoView({
          behavior: reduceMotion.matches ? 'auto' : 'smooth',
          block: 'start',
        });
      }
      if (history.replaceState) {
        history.replaceState(null, '', `#${id}`);
      }
    });
  });

  function initLayout() {
    measureTrack();
    update();
  }

  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', () => {
    measureTrack();
    scheduleUpdate();
  });

  // Re-measure when collapsible details (e.g. #sensing) toggle or fonts finish loading
  document.querySelectorAll('details').forEach((d) => {
    d.addEventListener('toggle', scheduleUpdate);
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(initLayout);
  }
  window.addEventListener('load', initLayout);
  initLayout();
})();
