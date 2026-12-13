const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const url = (process.env.PREVIEW_URL || 'https://opticoreai.github.io/site-static/').replace(/\/?$/, '/');
const routes = [
  '', 'solucoes.html', 'sobre.html', 'como-trabalhamos.html', 'contato.html',
  'atendimento-whatsapp-ia.html', 'automacao-processos-empresariais.html',
  'qualificacao-de-leads.html', 'criacao-de-sites-e-landing-pages.html',
  'api-oficial-whatsapp.html', 'marketing-e-automacao-de-publicacoes.html',
  'diagnostico-operacional-com-ia.html', 'privacy.html', 'terms.html'
];
const folder = path.resolve('evidencias-publicas');
fs.mkdirSync(folder, { recursive: true });
const results = { url, timestamp: new Date().toISOString(), tests: [], failures: [], warnings: [] };
const fail = (message) => results.failures.push(message);
(async () => {
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || chromium.executablePath(),
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});

try {
  for (const [mode, dimensions] of [
    ['desktop', { width: 1440, height: 900 }],
    ['mobile', { width: 390, height: 844 }]
  ]) {
    const context = await browser.newContext({
      viewport: dimensions,
      isMobile: mode === 'mobile',
      hasTouch: mode === 'mobile'
    });
    const page = await context.newPage();
    const internalErrors = [];
    page.on('pageerror', error => internalErrors.push(error.message));
    page.on('response', response => {
      if (response.url().startsWith(url) && response.status() >= 400) {
        internalErrors.push('HTTP ' + response.status() + ' ' + response.url());
      }
    });
    page.on('requestfailed', request => {
      if (request.url().startsWith(url)) {
        internalErrors.push('Request failed ' + request.url() + ' ' + (request.failure()?.errorText || 'unknown'));
      }
    });

    for (const route of routes) {
      const target = url + route;
      let response;
      try {
        response = await page.goto(target, { waitUntil: 'load', timeout: 30000 });
        await page.evaluate(() => document.fonts.ready);
      } catch (e) {
        fail(mode + '/' + (route || 'index') + ': cannot navigate: ' + e.message);
        continue;
      }

      const state = await page.evaluate(() => ({
        title: document.title,
        h1: document.querySelectorAll('h1').length,
        width: innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        robots: document.querySelector('meta[name=robots]')?.getAttribute('content') || '',
        formModes: Array.from(document.forms).map(el => el.getAttribute('data-simulated-form')),
        inViewBrokenImages: Array.from(document.images).filter(img => {
          const rect = img.getBoundingClientRect();
          return rect.top < innerHeight + 200 && rect.bottom >= -100 && img.complete && img.naturalWidth === 0;
        }).map(img => img.currentSrc),
        stylesApplied: getComputedStyle(document.body).backgroundColor,
        brandFont: getComputedStyle(document.body).fontFamily
      }));
      results.tests.push({ mode, route: '/' + route, status: response?.status(), ...state });
      const label = mode + '/' + (route || 'index');
      if (response?.status() !== 200) fail(label + ' HTTP ' + response?.status());
      if (state.h1 !== 1) fail(label + ' h1=' + state.h1);
      if (!state.robots.includes('noindex')) fail(label + ' meta robots noindex absent');
      if (state.documentWidth > state.width + 2) fail(label + ' horizontal overflow ' + state.documentWidth + '/' + state.width);
      if (state.inViewBrokenImages.length) fail(label + ' broken first-screen image: ' + state.inViewBrokenImages.join(','));
      if (state.formModes.some(s => s !== 'true')) fail(label + ' form not simulated');
      if (!state.title.startsWith('PRÉVIA')) fail(label + ' preview title flag absent');

      if (['', 'solucoes.html', 'contato.html', 'api-oficial-whatsapp.html'].includes(route)) {
        const name = (route || 'home').replace(/\.html$/, '');
        await page.screenshot({ path: path.join(folder, mode + '-' + name + '.png'), fullPage: false, animations: 'disabled' });
      }
    }
    // Do not submit forms or visit WhatsApp/Portal destinations.
    await context.clearCookies();
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    if (await page.locator('#cookie-open-config').count()) {
      try {
        await page.locator('#cookie-open-config').click({ timeout: 5000 });
        await page.locator('#cookie-save-prefs').click({ timeout: 5000 });
        const bannerVisible = await page.locator('#cookie-banner').isVisible();
        if (bannerVisible) fail(mode + ' cookie banner remains after saving consent');
        results.tests.push({ mode, interaction: 'cookies', outcome: bannerVisible ? 'FAIL' : 'PASS' });
      } catch (e) { fail(mode + ' cookie interaction: ' + e.message); }
    } else { fail(mode + ' cookie settings controls absent'); }
    if (mode === 'mobile') {
      try {
        await page.locator('#mobile-menu-toggle').click({ timeout: 5000 });
        const expanded = await page.locator('#mobile-menu-toggle').getAttribute('aria-expanded');
        if (expanded !== 'true') fail('mobile menu did not expand');
        results.tests.push({ mode, interaction: 'menu', expanded });
        await page.screenshot({ path: path.join(folder, 'mobile-menu-open.png'), animations: 'disabled' });
      } catch (e) { fail('mobile menu interaction: ' + e.message); }
    }
    for (const err of new Set(internalErrors)) fail(mode + ' browser: ' + err);
    await context.close();
  }

  const robotsResponse = await fetch(url + 'robots.txt');
  const robotsText = await robotsResponse.text();
  results.tests.push({ route: '/robots.txt', status: robotsResponse.status, allowCrawlToSeeNoindex: robotsText.includes('Allow: /') });
  if (robotsResponse.status !== 200 || !robotsText.includes('Allow: /')) fail('robots.txt unavailable or prevents reading noindex.');
} catch (error) {
  fail('Unexpected runtime error: ' + error.stack);
} finally {
  await browser.close();
  fs.writeFileSync(path.join(folder, 'live-preview-report.json'), JSON.stringify(results, null, 2));
}
console.log('LIVE_PREVIEW_PAGES_CHECKED=' + results.tests.filter(t=>t.hasOwnProperty('h1')).length);
console.log('LIVE_PREVIEW_FAILURES=' + results.failures.length);
for (const failure of results.failures.slice(0, 35)) console.error('FAIL: ' + failure);
if (results.failures.length > 0) process.exit(1);
console.log('LIVE_PREVIEW_SMOKE=PASS');

})().catch(error => { console.error('LIVE_PREVIEW_RUNNER_ERROR',error); process.exit(1); });
