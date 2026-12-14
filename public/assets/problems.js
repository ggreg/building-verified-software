const search = document.getElementById('problem-search');
const area = document.getElementById('problem-area');
const links = [...document.querySelectorAll('[data-problem]')];
const entries = links.map(link => ({ link, article: document.getElementById(link.dataset.problem) }));
let visible = entries;
let current;
document.body.classList.add('map-js');
function select(entry, navigate = false) {
  document.dispatchEvent(new CustomEvent('problemchange'));
  current = entry;
  for (const item of entries) {
    item.article.hidden = item !== entry;
    item.link.setAttribute('aria-current', String(item === entry));
  }
  document.getElementById('case-toolbar').hidden = !entry;
  if (!entry) return;
  document.getElementById('case-area').textContent = entry.article.dataset.area;
  const url = new URL(location.href);
  url.hash = entry.article.id;
  if (navigate) history.pushState(null, '', url);
  else history.replaceState(null, '', url);
  if (navigate) {
    entry.article.focus({ preventScroll: true });
    entry.article.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
}
function filter(preferred) {
  const words = search.value.toLowerCase().trim().split(/\s+/);
  visible = entries.filter(entry => {
    const text = `${entry.article.textContent} ${entry.article.dataset.area}`.toLowerCase();
    const matches = (!area.value || area.value === entry.article.dataset.area) && words.every(w => text.includes(w));
    entry.link.hidden = !matches;
    return matches;
  });
  document.getElementById('problem-count').textContent = `${visible.length} of ${entries.length} problems`;
  document.getElementById('no-problems').hidden = visible.length > 0;
  const url = new URL(location.href);
  if (search.value) url.searchParams.set('q', search.value); else url.searchParams.delete('q');
  if (area.value) url.searchParams.set('area', area.value); else url.searchParams.delete('area');
  history.replaceState(null, '', url);
  select(visible.find(x => x.article.id === preferred) || (visible.includes(current) ? current : visible[0]));
}
for (const entry of entries) entry.link.addEventListener('click', e => { e.preventDefault(); select(entry, true); });
search.addEventListener('input', () => filter());
area.addEventListener('change', () => filter());
document.getElementById('reset-filters').addEventListener('click', () => { search.value = area.value = ''; current = null; filter(); });
for (const [id, direction] of [['prev-problem', -1], ['next-problem', 1]]) {
  document.getElementById(id).addEventListener('click', () => { if (visible.length) select(visible[(visible.indexOf(current) + visible.length + direction) % visible.length], true); });
}
function restore() {
  const url = new URL(location.href);
  search.value = url.searchParams.get('q') || '';
  area.value = url.searchParams.get('area') || '';
  filter(url.hash.slice(1));
}
addEventListener('popstate', restore);
restore();
