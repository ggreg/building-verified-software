import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import { lessons } from '../content/lessons/index.mjs';
import { renderLesson } from './render-lessons.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const read = p => readFile(root + p, 'utf8');
const put = (p, s) => writeFile(root + 'dist/' + p, s);
const books = JSON.parse(await read('content/manifest.json'));
await rm(root + 'dist', { recursive: true, force: true });
await mkdir(root + 'dist/books', { recursive: true });
await cp(root + 'public', root + 'dist', { recursive: true });
const esc = s => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const plain = s => s.replace(/<[^>]*>/g, '').trim();
const header = (active = '', prefix = '') => `<a class="skip-link" href="#main">Skip to content</a><header class="site-header"><a class="wordmark" href="${prefix}index.html"><span class="brand-icon" aria-hidden="true">⊢</span><span>Building<br><strong>Verified Software</strong></span></a><nav aria-label="Main navigation"><a ${active === 'books' ? 'aria-current="page"' : ''} href="${prefix}index.html#books">The books</a><a ${active === 'problems' ? 'aria-current="page"' : ''} href="${prefix}problems.html">Problem map</a><a href="${prefix}index.html#downloads">Downloads</a><a ${active === 'project' ? 'aria-current="page"' : ''} href="${prefix}project.html">Capstone</a><a class="nav-source" href="https://github.com/ggreg/building-verified-software">Source</a></nav></header>`;
const footer = `<footer class="site-footer"><a class="footer-brand" href="index.html">Building Verified Software</a><span>From a useful guarantee to a trustworthy system.</span><a href="https://github.com/ggreg/building-verified-software">View source</a></footer>`;
const head = (title, desc) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${title}</title><meta name="description" content="${desc}"><link rel="icon" href="assets/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="assets/fonts.css"><link rel="stylesheet" href="assets/site.css"><link rel="stylesheet" href="assets/lessons.css"><link rel="stylesheet" href="assets/project.css"></head>`;
let chapterIndex = [];
for (const [i, book] of books.entries()) {
  const original = await read(`content/${book.slug}.html`);
  if (createHash('sha256').update(original).digest('hex') !== book.htmlSha256) throw Error('Source checksum mismatch: ' + book.slug);
  await put(`downloads/${book.title.replaceAll(' ', '_')}.html`, original);
  let html = original.replace('</head>', '<link rel="stylesheet" href="../assets/reader.css"><link rel="icon" href="../assets/favicon.svg" type="image/svg+xml"></head>');
  html = html.replace('<body>', `<body><a class="reader-skip" href="#cover">Skip to book</a><div class="library-bar"><a href="../index.html">⊢ <strong>Library</strong></a><a href="../problems.html">Problem map</a><a href="${books[1-i].slug}.html">${i === 0 ? 'Formal verification' : 'Dependent types'}</a><a href="../index.html#downloads">Downloads</a></div>`);
  html = html.replace('</body>', '<script src="../assets/reader.js"></script></body>');
  await put(`books/${book.slug}.html`, html);
  const nav = original.match(/<div id="list">([\s\S]*?)<\/nav>/)[1];
  for (const m of nav.matchAll(/<a href="#(c\d\d)"[^>]*><b>(\d+)<\/b><span>(.*?)<\/span><\/a>/g)) {
    chapterIndex.push({ book: book.slug, volume: i + 1, id: m[1], number: m[2], title: plain(m[3]) });
  }
}
await put('assets/chapters.json', JSON.stringify(chapterIndex));
await cp(root + 'content/Engineering_Problem_Map.html', root + 'dist/downloads/Engineering_Problem_Map.html');
const originalMap = await read('content/Engineering_Problem_Map.html');
const problems = [...originalMap.matchAll(/<button class="item" data-n="(\d+)" data-area="([^"]+)"><b>\d+<\/b>(.*?)<\/button>/g)].map(m => ({id: 'p' + m[1], area: m[2], title: plain(m[3])}));
const lessonMap = new Map(lessons.map(l => [l.id,l]));
if (problems.length !== lessons.length || problems.some(p => !lessonMap.has(p.id))) throw Error('Lesson coverage mismatch');
await put('assets/lessons.json', JSON.stringify(lessons.map(({id,roles,broken,fixed})=>({id,roles,broken,fixed}))));
const cases = [...originalMap.matchAll(/<article class="case" id="(p\d+)"[^>]*>([\s\S]*?)<\/article>/g)].map(m => {
  const meta = problems.find(p => p.id === m[1]);
  let body = m[2].replace(/<button class="([^"]+)" data-vol="([12])" data-id="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g, (_, cls, vol, id, text) => `<a class="${cls}" href="books/${books[Number(vol)-1].slug}.html#${id}">${text.replaceAll('↗','').replaceAll('→','')}</a>`).replaceAll(' ↗', '');
  return `<article class="problem-case" id="${m[1]}" data-area="${esc(meta.area)}" tabindex="-1">${body}${renderLesson(lessonMap.get(m[1]))}</article>`;
});
await put('problems.html', `${head('Engineering Problem Map · Building Verified Software','Explore 28 engineering problems, compare type guarantees with system properties, and jump directly into both books.')}
<body>${header('problems')}<main id="main"><section class="map-intro"><p class="eyebrow">A field guide to better guarantees</p><h1>Start with a real problem.</h1><p>One engineering challenge. Two ways to reason about it.<br>Find the type contract, the system property, and the experiment that tests both.</p><p class="guide-note">Each problem now includes guided hints, animated failure and repair traces, a detailed solution, code, and checks. Finish by building a real reservation service.</p><div class="guide-steps"><span>Think it through</span><span>Step through the failure</span><span>Explain the repair</span><span>Build the capstone</span></div><a class="quiet-link" href="downloads/Engineering_Problem_Map.html" download>Download the original offline map</a></section>
<div class="map-layout"><aside class="problem-sidebar" aria-label="Engineering problems"><label for="problem-search">Find a problem</label><input type="search" id="problem-search" placeholder="GPU, retry, cache, Raft…"><label for="problem-area">Engineering area</label><select id="problem-area"><option value="">All areas</option>${[...new Set(problems.map(p=>p.area))].map(a=>`<option>${a}</option>`).join('')}</select><div class="filter-status"><span id="problem-count" role="status">28 problems</span><button id="reset-filters" type="button">Reset</button></div><nav id="problem-list" aria-label="Problem list">${problems.map(p=>`<a href="#${p.id}" data-problem="${p.id}"><span>${p.area}</span>${p.title}</a>`).join('')}</nav></aside><div class="problem-content"><div id="case-toolbar" hidden><span id="case-area" class="eyebrow"></span><div><button id="prev-problem" aria-label="Previous problem">Previous</button><button id="next-problem" aria-label="Next problem">Next</button></div></div><p id="no-problems" hidden>No matching problems. Try another search or reset the filters.</p>${cases.join('')}<noscript><p>All problems are shown. Follow any chapter link to read the books.</p></noscript></div></div><section class="capstone-banner" id="capstone"><div><p class="eyebrow">The final project</p><h2>Build Claim Ledger.</h2><p>A GPU reservation service that survives retries, competing claims, cancellation, and stale releases. Includes a starter, a complete reference solution, a bounded explorer, and tests.</p></div><a class="button light" href="project.html">Start the capstone</a></section></main>${footer}<script src="assets/problems.js"></script><script src="assets/lessons.js"></script></body></html>`);
const home = await read('content/home.html');
await put('index.html', `${head('Building Verified Software · Two books. One engineering practice.','Read Dependent Types for Engineers and Formal Verification for Engineers: 74 chapters, interactive investigations, and 28 cross-book engineering problems.')}<body>${header('books')}${home}${footer}<script src="assets/home.js"></script></body></html>`);
execFileSync('python3', ['scripts/package-project.py', root + 'dist/downloads/Claim_Ledger_Capstone.zip'], { cwd: root, stdio: 'inherit' });
const project = (await read('content/project.html')).replace('{{REFERENCE_CODE}}', esc(await read('projects/claim-ledger/ledger.py')));
await put('project.html', `${head('Claim Ledger · The capstone project','Build and test a transactional GPU reservation service with idempotency, fencing, cancellation, and executable failure cases.')}<body>${header('project')}${project}${footer}<script src="assets/project.js"></script></body></html>`);
await put('.nojekyll', '');
await put('404.html', `${head('Page not found · Building Verified Software','Return to the verified software library.')}<body><main class="not-found"><p class="eyebrow">Page not found</p><h1>Let’s get you back to the books.</h1><p>This page may have moved.</p><a class="button primary" href="/building-verified-software/">Open the library</a></main></body></html>`);
console.log(`Built 2 complete books, ${chapterIndex.length} chapters, ${problems.length} guided cross-book problems, 168 illustrated steps, and a runnable capstone.`);
