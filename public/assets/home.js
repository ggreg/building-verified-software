const slugs = ['dependent-types', 'formal-verification'];
for (const slug of slugs) {
  try {
    const saved = JSON.parse(localStorage.getItem('bvs.resume.' + slug));
    if (saved && /^[\w-]+$/.test(saved.id)) {
      const link = document.getElementById('resume-' + slug);
      link.href = `books/${slug}.html#${saved.id}`;
      link.textContent = `Continue reading · ${saved.title || 'Last reading position'}`;
      link.hidden = false;
    }
  } catch { /* Reading is still available when storage is disabled. */ }
}
const browser = document.getElementById('chapter-browser');
let chapters;
async function renderChapters() {
  const result = document.getElementById('chapter-results');
  try {
    if (!chapters) {
      const response = await fetch('assets/chapters.json');
      if (!response.ok) throw Error('Chapter list unavailable');
      chapters = await response.json();
    }
    const query = document.getElementById('chapter-search').value.trim().toLowerCase();
    const matches = chapters.filter(c => `${c.title} ${c.book} ${c.number}`.toLowerCase().includes(query));
    result.replaceChildren();
    document.getElementById('chapter-count').textContent = `${matches.length} of ${chapters.length} chapters`;
    for (const chapter of matches) {
      const a = document.createElement('a');
      a.href = `books/${chapter.book}.html#${chapter.id}`;
      const tag = document.createElement('span');
      tag.textContent = `${chapter.volume === 1 ? 'I' : 'II'} / ${chapter.number}`;
      a.append(tag, document.createTextNode(chapter.title));
      result.append(a);
    }
    if (!matches.length) result.textContent = 'No matching chapters. Try another title or topic.';
  } catch { result.textContent = 'The chapter list could not load. Open either book’s contents above to browse every chapter.'; }
}
browser.addEventListener('toggle', () => { if (browser.open) renderChapters(); });
document.getElementById('chapter-search').addEventListener('input', renderChapters);
