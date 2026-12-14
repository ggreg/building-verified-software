import { readFile, readdir, stat } from 'node:fs/promises';
import { resolve, dirname, extname } from 'node:path';
import { Script } from 'node:vm';
import assert from 'node:assert/strict';
const root = resolve(new URL('../dist', import.meta.url).pathname);
async function walk(dir) {
  const files = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, item.name);
    if (item.isDirectory()) files.push(...await walk(path)); else files.push(path);
  }
  return files;
}
const files = await walk(root);
const documents = new Map();
for (const file of files.filter(f => f.endsWith('.html'))) {
  const text = await readFile(file, 'utf8');
  const ids = new Set([...text.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  documents.set(file, { text, ids });
}
let links = 0;
const failures = [];
for (const [file, { text }] of documents) {
  // Original offline editions are preserved exactly; validate their anchors too.
  for (const match of text.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
    const href = match[1];
    if (/^(?:https?:|data:|mailto:|about:|blob:|\/)/.test(href)) continue;
    const [local, hash] = href.split('#');
    const target = local ? resolve(dirname(file), decodeURIComponent(local.split('?')[0])) : file;
    try {
      await stat(target);
      if (hash && documents.has(target) && !documents.get(target).ids.has(decodeURIComponent(hash))) {
        failures.push(`${file.slice(root.length)}: missing anchor ${href}`);
      }
    } catch { failures.push(`${file.slice(root.length)}: missing file ${href}`); }
    links++;
  }
  for (const m of text.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    new Script(m[1], { filename: file });
  }
}
for (const file of files.filter(f => extname(f) === '.js')) new Script(await readFile(file, 'utf8'), { filename: file });
const chapters = JSON.parse(await readFile(root + '/assets/chapters.json', 'utf8'));
assert.equal(chapters.filter(c => c.volume === 1).length, 30);
assert.equal(chapters.filter(c => c.volume === 2).length, 44);
for (const chapter of chapters) assert(documents.get(root + `/books/${chapter.book}.html`).ids.has(chapter.id));
const lessons = JSON.parse(await readFile(root + '/assets/lessons.json','utf8'));
assert.equal(lessons.length,28);
assert.equal(new Set(lessons.map(l=>l.id)).size,28);
for(const lesson of lessons){
  assert.equal(lesson.roles.length,3);
  for(const mode of ['broken','fixed']){
    assert(lesson[mode].length >= 3);
    for(const frame of lesson[mode]){
      assert.equal(frame.state.length,3);
      assert(frame.title && frame.note);
      assert(['pending','safe','danger'].includes(frame.status));
      assert(frame.edge.length === 2 && frame.edge.every(i=>Number.isInteger(i)&&i>=0&&i<3));
    }
    assert.equal(lesson[mode].at(-1).status,mode==='broken'?'danger':'safe');
  }
}
const map = documents.get(root + '/problems.html').text;
assert.equal([...map.matchAll(/class="problem-case"/g)].length, 28);
assert.equal([...map.matchAll(/class="hint"/g)].length,84);
assert.equal([...map.matchAll(/class="worked-solution"/g)].length,28);
assert.equal([...map.matchAll(/class="trace-player"/g)].length,28);
assert(documents.has(root+'/project.html'));
assert(!documents.get(root+'/project.html').text.includes('{{REFERENCE_CODE}}'));
for (const file of files.filter(f => /\.(epub|zip)$/.test(f))) {
  const bytes = await readFile(file);
  assert.equal(bytes.subarray(0,2).toString(), 'PK', 'Invalid archive: ' + file);
}
assert.equal(failures.length, 0, failures.join('\n'));
console.log(`Passed: ${links} local links and anchors, 74 chapter targets, 28 guided labs, 84 hints, 168 animation frames, capstone coverage, JavaScript syntax, and download archive signatures.`);
