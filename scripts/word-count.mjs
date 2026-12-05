// Kullanım: node scripts/word-count.mjs <makale.html> [<makale2.html> ...]
// CLAUDE.md "Reading Time" kuralına göre kelime sayısı ve okuma süresi (220 kelime/dk) hesaplar.
// head, script, style, yorumlar ve standart chrome blokları sayılmaz.
import { readFileSync } from 'node:fs';

const CHROME = ['toc-rail', 'share-toggle', 'theme-toggle', 'home-toggle', 'home-logo', 'grain',
  'back-fab', 'fab-back', 'references', 'feedback', 'track-optout', 'toc-toggle', 'toc-backdrop'];

function removeElement(html, attrRe) {
  for (;;) {
    const m = attrRe.exec(html);
    if (!m) return html;
    const tag = m[1];
    const start = m.index;
    const tagRe = new RegExp(`<(/?)${tag}\\b[^>]*?(/?)>`, 'gi');
    tagRe.lastIndex = start;
    let depth = 0;
    let end = -1;
    let t;
    while ((t = tagRe.exec(html))) {
      if (t[2] === '/') { if (depth === 0) { end = tagRe.lastIndex; break; } continue; }
      depth += t[1] ? -1 : 1;
      if (depth === 0) { end = tagRe.lastIndex; break; }
    }
    if (end === -1) return html;
    html = html.slice(0, start) + html.slice(end);
    attrRe.lastIndex = 0;
  }
}

function count(file) {
  let html = readFileSync(file, 'utf8');
  html = html.replace(/<head[\s\S]*?<\/head>/i, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  for (const name of CHROME) {
    html = removeElement(html, new RegExp(`<([a-z0-9]+)\\b[^>]*\\b(?:class="[^"]*\\b${name}\\b[^"]*"|id="${name}")`, 'i'));
  }
  const text = html.replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&#\d+;/g, ' ');
  const words = text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
  const minutes = Math.max(1, Math.round(words / 220));
  return { words, minutes };
}

for (const file of process.argv.slice(2)) {
  const { words, minutes } = count(file);
  console.log(`${file}\tword-count=${words}\treading-time=${minutes}`);
}
