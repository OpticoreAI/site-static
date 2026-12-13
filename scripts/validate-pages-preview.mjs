import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
const PREFIX = '/site-static/';
async function collect(dir) {
  const children = await readdir(dir, { withFileTypes: true });
  const results = await Promise.all(children.map(async (child) => child.isDirectory() ? collect(join(dir, child.name)) : [join(dir, child.name)]));
  return results.flat();
}
const files = await collect('dist');
const htmls = files.filter(f => f.endsWith('.html'));
if (htmls.length !== 15) throw new Error('Unexpected HTML total: ' + htmls.length);
let links = 0;
let assets = 0;
for (const file of htmls) {
  const html = await readFile(file, 'utf8');
  if (!/<meta name="robots" content="noindex, nofollow, noarchive"/.test(html)) throw new Error(file + ': noindex missing');
  if (!html.includes('PRÉVIA —')) throw new Error(file + ': not labeled as preview');
  for (const match of html.matchAll(/\b(href|src|poster|action|formaction)=(["'])(\/(?!\/)[^"']*)\2/gi)) {
    const url = match[3];
    if (!url.startsWith(PREFIX)) throw new Error(file + ': root URL is not under GitHub Pages project path: ' + url);
    links++;
    const pathname = url.split(/[?#]/)[0];
    const relativePath = pathname.slice(PREFIX.length);
    if (!relativePath || relativePath.endsWith('/')) continue;
    if (/(\.(html?|css|js|png|jpe?g|webp|svg|ico|woff2?|json))$/i.test(relativePath)) {
      try { await stat(join('dist', relativePath)); assets++; }
      catch { throw new Error(file + ': referenced resource missing: ' + pathname); }
    }
  }
  for (const match of html.matchAll(/\b(srcset|imagesrcset)=(["'])([^"']*)\2/gi)) {
    for (const item of match[3].split(',')) {
      const url = item.trim().split(/\s+/)[0];
      if (url.startsWith('/') && !url.startsWith(PREFIX)) throw new Error(file + ': srcset root not prefixed: ' + url);
    }
  }
}
const home = await readFile('dist/index.html', 'utf8');
if (!home.includes('data-simulated-form="true"')) throw new Error('The preview must not transmit real leads.');
const robots = await readFile('dist/robots.txt', 'utf8');
if (robots.includes('Disallow: /')) throw new Error('Robots must be able to read page-level noindex tags.');
console.log('GITHUB_PAGES_PREVIEW_VALIDATION=PASS pages=' + htmls.length + ' links=' + links + ' fileRefs=' + assets);
