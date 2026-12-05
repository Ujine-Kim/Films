/*
 * Motion layer shared by all pages (see motion.css):
 *  - smooth scrolling (Lenis) on devices with a mouse/trackpad;
 *  - headings and labels slide up word by word when they come into view,
 *    including ones the pages re-render (hero slides, language switch);
 *  - logo letters hop on hover;
 *  - a short intro on the home page, once per browser session (click to skip).
 * Off with prefers-reduced-motion. Nothing here is needed for the site to work.
 */
(function () {
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) { root.classList.remove('m-motion', 'm-intro-pending'); return; }
  window.__motionReady = true;

  const finePointer = matchMedia('(pointer: fine)').matches;
  const SPLIT = '[data-split], .hero-film-title, .film-card-title, .section-label, .card-title, main h1, .content h1';
  const lang = (() => {
    const q = new URLSearchParams(location.search).get('lang');
    return q === 'ru' || q === 'en' ? q : (localStorage.getItem('lang') || 'en');
  })();

  // ── Word reveal ──
  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (e.isIntersecting) { e.target.classList.add('m-in'); io.unobserve(e.target); }
    }
  }, { threshold: 0.15, rootMargin: '0px 0px -5% 0px' });

  function wrapWords(node, counter) {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) {
        const parts = child.textContent.split(/(\s+)/);
        if (!parts.some(p => p.trim())) continue;
        const frag = document.createDocumentFragment();
        for (const part of parts) {
          if (!part) continue;
          if (!part.trim()) { frag.appendChild(document.createTextNode(part)); continue; }
          const outer = document.createElement('span');
          outer.className = 'm-w';
          const inner = document.createElement('span');
          inner.className = 'm-wi';
          inner.style.setProperty('--i', counter.n++);
          inner.textContent = part;
          outer.appendChild(inner);
          frag.appendChild(outer);
        }
        child.replaceWith(frag);
      } else if (child.nodeType === Node.ELEMENT_NODE && !child.classList.contains('m-w')) {
        wrapWords(child, counter);
      }
    }
  }

  function split(el) {
    // Already split and untouched since? Skip.
    if (el.dataset.mSplit && el.querySelector('.m-w') && !hasLooseText(el)) return;
    el.classList.remove('m-in');
    wrapWords(el, { n: 0 });
    el.dataset.mSplit = '1';
    io.observe(el);
  }
  function hasLooseText(el) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.textContent.trim() && !n.parentElement.closest('.m-wi')) return true;
    }
    return false;
  }

  let busy = false;
  function scan(root) {
    busy = true;
    if (root.matches?.(SPLIT)) split(root);
    root.querySelectorAll?.(SPLIT).forEach(split);
    mo.takeRecords();
    busy = false;
  }
  const mo = new MutationObserver(records => {
    if (busy) return;
    const targets = new Set();
    for (const r of records) {
      const host = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      const owner = host?.closest(SPLIT);
      if (owner) targets.add(owner);
      r.addedNodes.forEach(n => { if (n.nodeType === 1) targets.add(n); });
    }
    targets.forEach(scan);
  });

  // ── Logo hop ──
  function setupLogo() {
    const link = document.querySelector('.nav-logo');
    if (!link) return;
    const el = link.querySelector('span') || link;
    const text = el.textContent.trim();
    if (!text || el.querySelector('.m-l')) return;
    link.setAttribute('aria-label', link.textContent.replace(/\s+/g, ' ').trim());
    el.textContent = '';
    [...text].forEach((ch, i) => {
      const s = document.createElement('span');
      s.className = 'm-l';
      s.style.setProperty('--i', i);
      s.textContent = ch;
      el.appendChild(s);
    });
    let timer = null;
    const hop = () => {
      if (timer) return;
      el.classList.add('m-hop');
      timer = setTimeout(() => { el.classList.remove('m-hop'); timer = null; }, 860 + text.length * 28);
    };
    link.addEventListener('mouseenter', hop);
    link.addEventListener('focus', hop);
  }

  // ── Smooth scroll ──
  let lenis = null;
  function setupLenis() {
    if (!finePointer) return Promise.resolve();
    return new Promise(resolve => {
      const s = document.createElement('script');
      s.src = '/vendor/lenis.min.js';
      s.onload = () => {
        try {
          lenis = new window.Lenis({ autoRaf: true, anchors: true, lerp: 0.09 });
          if (introOpen) lenis.stop();
        } catch (e) { /* plain scrolling then */ }
        resolve();
      };
      s.onerror = resolve;
      document.head.appendChild(s);
    });
  }

  // ── Intro ──
  let introOpen = false;
  function setupIntro() {
    const params = new URLSearchParams(location.search);
    if (location.pathname !== '/' || location.hash || params.has('signin') || params.has('payment')) return;
    if (sessionStorage.getItem('m-intro')) return;
    sessionStorage.setItem('m-intro', '1');
    introOpen = true;

    const ru = lang === 'ru';
    const intro = document.createElement('div');
    intro.className = 'm-intro';
    intro.setAttribute('aria-hidden', 'true');
    intro.innerHTML = `
      <div class="m-intro-title" data-split>Phenomenon</div>
      <div class="m-intro-sub" data-split>${ru ? 'Авторское кино · <em>режиссёр Арменак</em>' : 'Independent films · <em>by Armenak</em>'}</div>
      <div class="m-intro-tc">00:00:00:00</div>
      <div class="m-intro-skip">${ru ? '[ пропустить ]' : '[ skip ]'}</div>
      <div class="m-intro-bar"></div>`;
    document.body.appendChild(intro);
    root.classList.remove('m-intro-pending');
    document.documentElement.style.overflow = 'hidden';

    // letters of the title rise one by one
    const title = intro.querySelector('.m-intro-title');
    title.innerHTML = [...'PHENOMENON'].map((ch, i) =>
      `<span class="m-w"><span class="m-wi" style="--i:${i};--d:150ms">${ch}</span></span>`).join('');
    title.dataset.mSplit = '1';
    const sub = intro.querySelector('.m-intro-sub');
    sub.style.setProperty('--d', '700ms');
    scan(sub);
    sub.querySelectorAll('.m-wi').forEach(w => w.style.setProperty('--d', '700ms'));

    // Commit the start state first, then start the transitions
    // (a timer, not rAF: rAF can stall while the tab is still loading).
    void intro.offsetHeight;
    setTimeout(() => {
      title.classList.add('m-in');
      sub.classList.add('m-in');
      intro.classList.add('m-run');
    }, 30);

    // timecode hh:mm:ss:ff at 24 fps
    const tc = intro.querySelector('.m-intro-tc');
    const t0 = performance.now();
    const pad = n => String(n).padStart(2, '0');
    const raf = setInterval(() => {
      const frames = Math.floor((performance.now() - t0) / 1000 * 24);
      tc.textContent = `00:00:${pad(Math.floor(frames / 24))}:${pad(frames % 24)}`;
    }, 1000 / 24);

    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      clearInterval(raf);
      intro.classList.add('m-out');
      document.documentElement.style.overflow = '';
      introOpen = false;
      lenis?.start();
      setTimeout(() => intro.remove(), 1200);
      removeEventListener('keydown', close);
      removeEventListener('wheel', close);
      removeEventListener('touchstart', close);
    }
    const auto = setTimeout(close, 2600);
    intro.addEventListener('click', () => { clearTimeout(auto); close(); });
    addEventListener('keydown', close);
    addEventListener('wheel', close, { passive: true });
    addEventListener('touchstart', close, { passive: true });
  }

  function init() {
    setupIntro();
    root.classList.remove('m-intro-pending');
    setupLogo();
    scan(document.body);
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    setupLenis();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
