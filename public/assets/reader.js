(() => {
  const slug = location.pathname.split('/').pop().replace('.html', '');
  const sections = [...document.querySelectorAll('main section')];
  const menu = document.getElementById('menu');
  const nav = document.querySelector('nav');
  menu.setAttribute('aria-controls', 'reader-contents');
  nav.id = 'reader-contents';
  const syncMenu = () => menu.setAttribute('aria-expanded', String(matchMedia('(max-width:1070px)').matches ? document.body.classList.contains('open') : !document.body.classList.contains('off')));
  new MutationObserver(syncMenu).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', syncMenu); syncMenu();
  let queued = false;
  function savePosition() {
    let current = sections[0];
    for (const section of sections) { if (section.getBoundingClientRect().top > innerHeight * .35) break; current = section; }
    if (current && current.id !== 'cover') {
      try { localStorage.setItem('bvs.resume.' + slug, JSON.stringify({ id: current.id, title: current.dataset.title })); } catch {}
    }
    queued = false;
  }
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(savePosition); } }, { passive: true });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && !document.getElementById('search').value && document.body.classList.contains('open')) { document.body.classList.remove('open'); menu.focus(); }
    if (e.key === 'Tab' && document.body.classList.contains('open')) {
      const items = [...nav.querySelectorAll('a,input,button')].filter(el => el.getClientRects().length);
      const first = items[0], last = items.at(-1);
      if (e.shiftKey && (document.activeElement === first || !nav.contains(document.activeElement))) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !nav.contains(document.activeElement))) { e.preventDefault(); first?.focus(); }
    }
  }, true);
  document.getElementById('list').addEventListener('click', e => {
    const anchor = e.target.closest('a[href^="#"]');
    const target = anchor && document.getElementById(anchor.hash.slice(1));
    if (target) { target.tabIndex = -1; target.focus({ preventScroll: true }); }
  });
  menu.addEventListener('click', () => { if (document.body.classList.contains('open')) nav.querySelector('input')?.focus(); });
})();
