import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const DIST = 'dist';
const PREFIX = '/site-static';

async function listFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const all = await Promise.all(entries.map(async (entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  }));
  return all.flat();
}

function addPrefix(url) {
  if (!url.startsWith('/') || url.startsWith('//')) return url;
  if (url === PREFIX || url.startsWith(PREFIX + '/')) return url;
  return PREFIX + url;
}

function replaceUrlFunctions(text) {
  return text.replace(/url\(\s*(["']?)\/(?!\/)/gi, function (_match, quote) {
    return 'url(' + quote + PREFIX + '/';
  });
}

function replaceHtml(text) {
  let result = text.replace(/\b(href|src|poster|action|formaction)=(["'])(\/(?!\/)[^"']*)\2/gi, function (_match, attr, quote, url) {
    return attr + '=' + quote + addPrefix(url) + quote;
  });
  result = result.replace(/\b(srcset|imagesrcset)=(["'])([^"']*)\2/gi, function (_match, attr, quote, value) {
    const updated = value.replace(/(^|,\s*)\/(?!\/)/g, function (_match, start) {
      return start + PREFIX + '/';
    });
    return attr + '=' + quote + updated + quote;
  });
  result = replaceUrlFunctions(result);
  if (!result.includes('<head')) throw new Error('HTML without a head tag');
  // Even 404 pages can already have a noindex meta tag. Add the preview tag consistently.
  result = result.replace(/<\/head>/i, '<meta name="robots" content="noindex, nofollow, noarchive" /><meta name="googlebot" content="noindex, nofollow" /></head>');
  result = result.replace(/<title>([^<]+)<\/title>/i, '<title>PRÉVIA — $1</title>');
  return result;
}

const files = await listFiles(DIST);
let pages = 0;
let styles = 0;
for (const file of files) {
  if (file.endsWith('.html')) {
    const before = await readFile(file, 'utf8');
    const after = replaceHtml(before);
    await writeFile(file, after);
    pages++;
  } else if (file.endsWith('.css')) {
    const before = await readFile(file, 'utf8');
    await writeFile(file, replaceUrlFunctions(before));
    styles++;
  }
}
if (pages !== 15) throw new Error('Expected exactly 15 compiled pages; found ' + pages);
const home = await readFile(join(DIST, 'index.html'), 'utf8');
if (!home.includes('data-simulated-form="true"')) throw new Error('Lead form is not in simulation mode.');
await writeFile(join(DIST, 'robots.txt'), 'User-agent: *\nAllow: /\n# All HTML pages explicitly carry a noindex meta tag.\n');
await writeFile(join(DIST, '.nojekyll'), '');
console.log('GITHUB_PAGES_PREVIEW_PREPARED=PASS pages=' + pages + ' css=' + styles + ' base=' + PREFIX);
