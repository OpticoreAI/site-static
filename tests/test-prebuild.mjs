import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(root,p),'utf8');
const pageNames = fs.readdirSync(path.join(root,'src/pages')).filter((n)=>n.endsWith('.astro'));
assert.equal(pageNames.length,15,'Expected 15 Astro page routes including 404');
const expected = pageNames.filter(n=>n!=='404.astro').map(n => n==='index.astro'?'/':`/${n.slice(0,-6)}.html`);
const xml = read('public/sitemap.xml');
const sitemapPaths = [...xml.matchAll(/<loc>https:\/\/www\.opticoreai\.com\.br([^<]*)<\/loc>/g)].map(x=>x[1]);
assert.equal(sitemapPaths.length,14,'Sitemap should contain 14 routes');
assert.deepEqual([...sitemapPaths].sort(),[...expected].sort(),'Sitemap routes and Astro pages should agree');
assert.equal(new Set(sitemapPaths).size,14,'No duplicate sitemap URLs');
assert.match(read('public/robots.txt'),/Sitemap:\s*https:\/\/www\.opticoreai\.com\.br\/sitemap\.xml/);
assert.match(read('src/layouts/BaseLayout.astro'),/rel="canonical"/);
assert.match(read('src/pages/404.astro'),/noindex/);
assert.match(read('src/pages/index.astro'),/form-home-diagnostico/);
assert.match(read('src/pages/index.astro'),/WhatsAppIcon/);
assert.match(read('src/pages/index.astro'),/id="solucoes"/);
assert.match(read('src/pages/index.astro'),/id="diagnostico"/);
assert.match(read('src/components/Footer.astro'),/SITE_CONFIG\.whatsapp\.ctaLabel/);
assert.doesNotMatch(read('src/layouts/BaseLayout.astro'),/<WhatsAppFloat/);
assert.match(read('src/components/ContactForm.astro'),/preferredContactChannel/);
assert.match(read('src/components/ContactForm.astro'),/serviceNoticeAcknowledged/);
assert.match(read('src/components/ContactForm.astro'),/Desejo receber novidades, ofertas e informa/);
for(const name of pageNames){
  const src = read(`src/pages/${name}`);
  assert.doesNotMatch(src,/alt="(?:Equipe|Especialistas|Profissionais) da Opticore AI/i,`Potentially misleading alt: ${name}`);
  const cp = src.match(/canonicalPath="([^\"]+)"/);
  assert.ok(cp,`Missing canonicalPath: ${name}`);
  const url = name === 'index.astro'?'/':`/${name.slice(0,-6)}.html`;
  assert.equal(cp[1],url,`Canonical route does not match ${name}`);
  for(const m of src.matchAll(/\b(?:src|href)="(\/images\/[^\"]+)"/g)){
    assert.ok(fs.existsSync(path.join(root,'public',m[1])),`Missing image ${m[1]} on ${name}`);
  }
}
console.log(JSON.stringify({status:'PASS',pages:15,sitemapEntries:14,canonicalRoutes:15,notes:'Static source prebuild checks only; does not replace Astro build, browser or backend tests.'},null,2));
