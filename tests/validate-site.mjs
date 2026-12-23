import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const STITCH_PAGES = [
  { slug: '01-home', route: '/' },
  { slug: '02-solucoes', route: '/solucoes.html' },
  { slug: '03-sobre', route: '/sobre.html' },
  { slug: '04-como-trabalhamos', route: '/como-trabalhamos.html' },
  { slug: '05-contato', route: '/contato.html' },
  { slug: '06-atendimento-whatsapp-ia', route: '/atendimento-whatsapp-ia.html' },
  { slug: '07-automacao-processos-empresariais', route: '/automacao-processos-empresariais.html' },
  { slug: '08-qualificacao-de-leads', route: '/qualificacao-de-leads.html' },
  { slug: '09-criacao-de-sites-e-landing-pages', route: '/criacao-de-sites-e-landing-pages.html' },
  { slug: '10-api-oficial-whatsapp', route: '/api-oficial-whatsapp.html' },
  { slug: '11-marketing-e-automacao-de-publicacoes', route: '/marketing-e-automacao-de-publicacoes.html' },
];

const EXTRA_PAGES = [
  { slug: '12-diagnostico-operacional-com-ia', route: '/diagnostico-operacional-com-ia.html' },
  { slug: '13-privacy', route: '/privacy.html' },
  { slug: '14-terms', route: '/terms.html' },
];

const ALL_INDEXABLE = [...STITCH_PAGES, ...EXTRA_PAGES];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const relative = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
      const fullPath = path.join(DIST_DIR, relative);

      if (fullPath.startsWith(DIST_DIR) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        fs.createReadStream(fullPath).pipe(res);
        return;
      }

      const fallback404 = path.join(DIST_DIR, '404.html');
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(fallback404).pipe(res);
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

async function run() {
  if (!fs.existsSync(CHROME_PATH)) {
    throw new Error(`Google Chrome nao encontrado em: ${CHROME_PATH}`);
  }

  ensureDir(path.join(ROOT, 'evidencias', 'desktop'));
  ensureDir(path.join(ROOT, 'evidencias', 'mobile'));
  ensureDir(path.join(ROOT, 'reports'));

  const { server, baseUrl } = await startStaticServer();
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const report = {
    executedAt: new Date().toISOString(),
    baseUrl,
    pagesChecked: [],
    seoSummary: {
      uniqueTitles: true,
      uniqueDescriptions: true,
      duplicateTitles: [],
      duplicateDescriptions: [],
      orphanPages: [],
      robotsValid: false,
      sitemapValid: false,
      notFoundValid: false,
    },
    interactiveTests: [],
    failures: [],
  };

  try {
    // 1. Validate robots.txt and sitemap.xml
    const robotsResp = await fetch(`${baseUrl}/robots.txt`);
    const robotsText = await robotsResp.text();
    const sitemapResp = await fetch(`${baseUrl}/sitemap.xml`);
    const sitemapText = await sitemapResp.text();

    report.seoSummary.robotsValid =
      robotsResp.status === 200 &&
      robotsText.includes('Disallow: /portal/') &&
      !robotsText.includes('Disallow: /404.html') &&
      robotsText.includes('Sitemap: https://www.opticoreai.com.br/sitemap.xml');

    const locMatches = [...sitemapText.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    const expectedSitemapUrls = ALL_INDEXABLE.map((p) => `https://www.opticoreai.com.br${p.route}`);
    const missingInSitemap = expectedSitemapUrls.filter((u) => !locMatches.includes(u));
    const has404OrPortal = locMatches.some((u) => u.includes('404') || u.includes('/portal'));
    report.seoSummary.sitemapValid =
      sitemapResp.status === 200 && missingInSitemap.length === 0 && !has404OrPortal && locMatches.length === 14;

    if (!report.seoSummary.robotsValid) report.failures.push('robots.txt fora do padrao esperado');
    if (!report.seoSummary.sitemapValid) {
      report.failures.push(`sitemap.xml invalido (faltando=${missingInSitemap.join(', ')}, total=${locMatches.length})`);
    }

    const inboundLinks = new Map(ALL_INDEXABLE.map((p) => [p.route, new Set()]));
    const titlesMap = new Map();
    const descriptionsMap = new Map();

    const desktopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await desktopContext.addInitScript(() => window.sessionStorage.setItem('opticore_cookie_dismissed_session', '1'));
    await mobileContext.addInitScript(() => window.sessionStorage.setItem('opticore_cookie_dismissed_session', '1'));

    for (const pageInfo of ALL_INDEXABLE) {
      const desktopPage = await desktopContext.newPage();
      const pageErrors = [];
      const localFailedAssets = [];

      desktopPage.on('pageerror', (err) => pageErrors.push(err.message));
      desktopPage.on('response', (resp) => {
        const u = resp.url();
        if (u.includes('fonts.googleapis') || u.includes('fonts.gstatic')) {
          localFailedAssets.push(`CHAMADA_EXTERNA_FONTE ${u}`);
        }
        if (u.startsWith(baseUrl) && resp.status() >= 400) {
          localFailedAssets.push(`${resp.status()} ${u}`);
        }
      });

      const resp = await desktopPage.goto(`${baseUrl}${pageInfo.route}`, { waitUntil: 'domcontentloaded' });
      await desktopPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await desktopPage.waitForTimeout(250);
      await desktopPage.evaluate(() => window.scrollTo(0, 0));
      await desktopPage.waitForTimeout(200);

      const desktopMetrics = await desktopPage.evaluate(() => {
        const htmlLang = document.documentElement.getAttribute('lang');
        const title = document.title.trim();
        const desc = document.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() || '';
        const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim() || '';
        const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() || '';
        const ogDesc = document.querySelector('meta[property="og:description"]')?.getAttribute('content')?.trim() || '';
        const ogUrl = document.querySelector('meta[property="og:url"]')?.getAttribute('content')?.trim() || '';
        const ogImage = document.querySelector('meta[property="og:image"]')?.getAttribute('content')?.trim() || '';
        const h1List = [...document.querySelectorAll('h1')].map((el) => el.textContent.trim());
        const jsonLdScripts = [...document.querySelectorAll('script[type="application/ld+json"]')];
        const jsonLdValid = jsonLdScripts.every((s) => {
          try {
            JSON.parse(s.textContent || '');
            return true;
          } catch {
            return false;
          }
        });
        const imgs = [...document.querySelectorAll('img')];
        const brokenImgs = imgs.filter((img) => !img.complete || img.naturalWidth === 0).map((i) => i.getAttribute('src'));
        const missingAlt = imgs.filter((img) => !img.getAttribute('alt')?.trim()).map((i) => i.getAttribute('src'));
        const photosWithoutSrcset = imgs
          .filter((img) => {
            const s = img.getAttribute('src') || '';
            return s.includes('.webp') && !(img.getAttribute('srcset') || '').includes('-640w.webp');
          })
          .map((i) => i.getAttribute('src'));
        const anchors = [...document.querySelectorAll('a')];
        const hashOnlyLinks = anchors.filter((a) => a.getAttribute('href') === '#').length;
        const brokenFragments = anchors
          .map((a) => a.getAttribute('href') || '')
          .filter((h) => h.startsWith('#') && h.length > 1 && !document.getElementById(h.slice(1)));
        const internalHrefs = [...new Set(anchors.map((a) => a.getAttribute('href') || '').filter((h) => h.startsWith('/')))];
        const waLinks = anchors.map((a) => a.getAttribute('href') || '').filter((h) => h.includes('wa.me/'));
        const waValid = waLinks.length > 0 && waLinks.every((h) => h.startsWith('https://wa.me/551151927579'));
        const waSvgs = [...document.querySelectorAll('a[href*="wa.me/"] svg[viewBox="0 0 24 24"]')].length;
        const bodyText = document.body.innerText || '';
        const rawHtml = document.documentElement.outerHTML;
        const hasForbiddenText =
          /iso\s*ready/i.test(bodyText) ||
          rawHtml.includes('cdn.tailwindcss.com') ||
          rawHtml.includes('lh3.googleusercontent.com') ||
          rawHtml.includes('5511951927579');
        const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;

        return {
          htmlLang,
          title,
          desc,
          canonical,
          ogComplete: Boolean(ogTitle && ogDesc && ogUrl && ogImage),
          h1Count: h1List.length,
          jsonLdCount: jsonLdScripts.length,
          jsonLdValid,
          imgCount: imgs.length,
          brokenImgs,
          missingAlt,
          photosWithoutSrcset,
          hashOnlyLinks,
          brokenFragments,
          internalHrefs,
          waLinkCount: waLinks.length,
          waValid,
          waSvgs,
          hasForbiddenText,
          overflowX,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        };
      });

      // Capture desktop screenshot
      await desktopPage.screenshot({
        path: path.join(ROOT, 'evidencias', 'desktop', `${pageInfo.slug}.png`),
        fullPage: true,
      });
      await desktopPage.close();

      // Mobile pass
      const mobilePage = await mobileContext.newPage();
      const mobileErrors = [];
      mobilePage.on('pageerror', (err) => mobileErrors.push(err.message));
      await mobilePage.goto(`${baseUrl}${pageInfo.route}`, { waitUntil: 'domcontentloaded' });
      await mobilePage.waitForTimeout(350);

      const mobileOverflow = await mobilePage.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));

      await mobilePage.screenshot({
        path: path.join(ROOT, 'evidencias', 'mobile', `${pageInfo.slug}.png`),
        fullPage: true,
      });
      await mobilePage.close();

      // Track uniqueness & inbound links
      if (!titlesMap.has(desktopMetrics.title)) titlesMap.set(desktopMetrics.title, []);
      titlesMap.get(desktopMetrics.title).push(pageInfo.route);

      if (!descriptionsMap.has(desktopMetrics.desc)) descriptionsMap.set(desktopMetrics.desc, []);
      descriptionsMap.get(desktopMetrics.desc).push(pageInfo.route);

      for (const target of desktopMetrics.internalHrefs) {
        const cleanTarget = target.split('#')[0];
        if (inboundLinks.has(cleanTarget) && cleanTarget !== pageInfo.route) {
          inboundLinks.get(cleanTarget).add(pageInfo.route);
        }
        // Check internal link resolves
        if (!cleanTarget.startsWith('/portal')) {
          const checkResp = await fetch(`${baseUrl}${cleanTarget}`);
          if (checkResp.status !== 200) {
            report.failures.push(`${pageInfo.route}: link interno quebrado (${target}) status ${checkResp.status}`);
          }
        }
      }

      const expectedCanonical = `https://www.opticoreai.com.br${pageInfo.route}`;
      const pageFailures = [];
      if (resp?.status() !== 200) pageFailures.push(`HTTP ${resp?.status()}`);
      if (pageErrors.length) pageFailures.push(`JS errors: ${pageErrors.join(' | ')}`);
      if (mobileErrors.length) pageFailures.push(`Mobile JS errors: ${mobileErrors.join(' | ')}`);
      if (localFailedAssets.length) pageFailures.push(`Local asset errors: ${localFailedAssets.join(' | ')}`);
      if (desktopMetrics.htmlLang !== 'pt-BR') pageFailures.push(`lang=${desktopMetrics.htmlLang}`);
      if (!desktopMetrics.title) pageFailures.push('sem title');
      if (!desktopMetrics.desc) pageFailures.push('sem meta description');
      if (desktopMetrics.canonical !== expectedCanonical) {
        pageFailures.push(`canonical mismatch: ${desktopMetrics.canonical} vs ${expectedCanonical}`);
      }
      if (!desktopMetrics.ogComplete) pageFailures.push('Open Graph incompleto');
      if (desktopMetrics.h1Count !== 1) pageFailures.push(`h1Count=${desktopMetrics.h1Count}`);
      if (desktopMetrics.jsonLdCount < 1 || !desktopMetrics.jsonLdValid) pageFailures.push('JSON-LD invalido/ausente');
      if (desktopMetrics.brokenImgs.length) pageFailures.push(`imagens quebradas: ${desktopMetrics.brokenImgs.join(', ')}`);
      if (desktopMetrics.missingAlt.length) pageFailures.push(`imagens sem alt: ${desktopMetrics.missingAlt.join(', ')}`);
      if (desktopMetrics.photosWithoutSrcset.length) {
        pageFailures.push(`fotos webp sem srcset responsivo: ${desktopMetrics.photosWithoutSrcset.join(', ')}`);
      }
      if (desktopMetrics.hashOnlyLinks > 0) pageFailures.push(`links href="#": ${desktopMetrics.hashOnlyLinks}`);
      if (desktopMetrics.brokenFragments.length) pageFailures.push(`ancoras quebradas: ${desktopMetrics.brokenFragments.join(', ')}`);
      if (!desktopMetrics.waValid || desktopMetrics.waSvgs < 1) pageFailures.push('WhatsApp link ou SVG invalido');
      if (desktopMetrics.hasForbiddenText) pageFailures.push('conteudo/referencia proibida detectada');
      if (desktopMetrics.overflowX) {
        pageFailures.push(`overflow horizontal desktop (${desktopMetrics.scrollWidth} > ${desktopMetrics.innerWidth})`);
      }
      if (mobileOverflow.overflowX) {
        pageFailures.push(`overflow horizontal mobile (${mobileOverflow.scrollWidth} > ${mobileOverflow.innerWidth})`);
      }

      if (pageFailures.length) {
        report.failures.push(`${pageInfo.route}: ${pageFailures.join('; ')}`);
      }

      report.pagesChecked.push({
        route: pageInfo.route,
        slug: pageInfo.slug,
        status: pageFailures.length === 0 ? 'PASSOU' : 'FALHOU',
        title: desktopMetrics.title,
        canonical: desktopMetrics.canonical,
        h1Count: desktopMetrics.h1Count,
        imgCount: desktopMetrics.imgCount,
        waLinks: desktopMetrics.waLinkCount,
        desktopOverflow: desktopMetrics.overflowX,
        mobileOverflow: mobileOverflow.overflowX,
        issues: pageFailures,
      });
    }

    // Duplicate title/description checks
    for (const [t, routes] of titlesMap.entries()) {
      if (routes.length > 1) {
        report.seoSummary.uniqueTitles = false;
        report.seoSummary.duplicateTitles.push({ title: t, routes });
        report.failures.push(`Titulo duplicado (${t}): ${routes.join(', ')}`);
      }
    }
    for (const [d, routes] of descriptionsMap.entries()) {
      if (routes.length > 1) {
        report.seoSummary.uniqueDescriptions = false;
        report.seoSummary.duplicateDescriptions.push({ description: d, routes });
        report.failures.push(`Meta description duplicada (${d.slice(0, 40)}...): ${routes.join(', ')}`);
      }
    }

    // Orphan check
    for (const [route, sources] of inboundLinks.entries()) {
      if (sources.size === 0) {
        report.seoSummary.orphanPages.push(route);
        report.failures.push(`Pagina orfa detectada: ${route}`);
      }
    }

    // 2. Test 404 handling
    {
      const p404 = await desktopContext.newPage();
      const resp404 = await p404.goto(`${baseUrl}/rota-inexistente-auditoria-404`, { waitUntil: 'domcontentloaded' });
      const check404 = await p404.evaluate(() => ({
        title: document.title,
        robots: document.querySelector('meta[name="robots"]')?.getAttribute('content') || '',
        hasHomeLink: Boolean(document.querySelector('a[href="/"]')),
        h1Count: document.querySelectorAll('h1').length,
      }));
      await p404.screenshot({
        path: path.join(ROOT, 'evidencias', 'desktop', '15-404.png'),
        fullPage: true,
      });
      await p404.close();

      report.seoSummary.notFoundValid =
        resp404?.status() === 404 &&
        check404.robots.includes('noindex') &&
        check404.hasHomeLink &&
        check404.h1Count === 1;

      if (!report.seoSummary.notFoundValid) {
        report.failures.push(`404 invalido: status=${resp404?.status()}, robots=${check404.robots}`);
      }
    }

    // 3. Interactive Form & Tracking Tests (Home, Contato, Diagnostico) + Mobile Drawer + FAQ Accordion
    const formTargets = [
      { route: '/', formId: 'form-home-diagnostico', label: 'Formulario Home (#form-home-diagnostico)' },
      { route: '/contato.html', formId: 'form-contato-principal', label: 'Formulario Contato (#form-contato-principal)' },
      {
        route: '/diagnostico-operacional-com-ia.html',
        formId: 'form-diagnostico-operacional',
        label: 'Formulario Diagnostico (/diagnostico-operacional-com-ia.html)',
      },
    ];

    for (const target of formTargets) {
      const fPage = await desktopContext.newPage();
      const externalRequests = [];
      fPage.on('request', (req) => {
        const u = req.url();
        if (
          !u.startsWith(baseUrl) &&
          !u.includes('fonts.googleapis') &&
          !u.includes('fonts.gstatic') &&
          !u.includes('gc.kis.v2.scr.kaspersky-labs.com')
        ) {
          externalRequests.push(`${req.method()} ${u}`);
        }
      });

      await fPage.goto(`${baseUrl}${target.route}?utm_source=qa_local&utm_medium=cpc&utm_campaign=etapa07`, {
        waitUntil: 'domcontentloaded',
      });
      await fPage.waitForTimeout(200);

      if (await fPage.locator('#cookie-necessary-only').isVisible()) {
        await fPage.click('#cookie-necessary-only');
      } else {
        await fPage.locator('[data-open-cookie-preferences]').click();
        await fPage.click('#cookie-modal-necessary-only');
      }
      await fPage.reload({waitUntil:'domcontentloaded'});
      const advanceToStep2 = async () => {
        const firstChoice = fPage.locator(`#${target.formId} [data-guide-options] .oc-guide-choice`).first();
        if (await firstChoice.isVisible()) {
          await firstChoice.click();
          await fPage.click(`#${target.formId} [data-guide-next]`);
        }
      };
      const fillValidGuidedForm = async () => {
        await advanceToStep2();
        await fPage.fill(`#${target.formId} [name="nome"]`, 'Teste Validacao Local');
        await fPage.fill(`#${target.formId} [name="telefone"]`, '(11) 99999-0000');
        const detailsSummary = fPage.locator(`#${target.formId} .oc-guide-details > summary`);
        if (await detailsSummary.count()) {
          const isOpen = await fPage.locator(`#${target.formId} .oc-guide-details`).evaluate((el) => el.hasAttribute('open'));
          if (!isOpen) await detailsSummary.click();
        }
        const hasEmpresa = await fPage.locator(`#${target.formId} [name="empresa"]`).count();
        if (hasEmpresa) await fPage.fill(`#${target.formId} [name="empresa"]`, 'Empresa Exemplo Ltda');
        const hasMsg = await fPage.locator(`#${target.formId} [name="mensagem"]`).count();
        if (hasMsg) await fPage.fill(`#${target.formId} [name="mensagem"]`, 'Teste controlado em simulacao local.');
      };

      // Submit empty on step 2 -> error validation
      await advanceToStep2();
      await fPage.click(`#${target.formId} button[type="submit"]`);
      const errorMsg = (await fPage.textContent(`#${target.formId} [data-form-feedback]`))?.trim() || '';

      // Fill valid fields
      await fillValidGuidedForm();
      await fPage.click(`#${target.formId} button[type="submit"]`);

      const refusedSuccessMsg = (await fPage.textContent(`#${target.formId} [data-form-feedback]`))?.trim() || '';
      const refusedEvents = await fPage.evaluate(() => (window.__opticoreEvents || []).length);
      await fPage.locator('[data-open-cookie-preferences]').click();
      await fPage.click('#cookie-modal-accept-all');
      await fPage.reload({waitUntil:'domcontentloaded'});
      await fillValidGuidedForm();
      await fPage.click(`#${target.formId} button[type="submit"]`);
      const successMsg = (await fPage.textContent(`#${target.formId} [data-form-feedback]`))?.trim() || '';

      // Also validate email channel with synthetic address to ensure no email PII leaks to analytics
      await fPage.click(`#${target.formId} [data-guide-channel="email"]`);
      await fPage.fill(`#${target.formId} [name="email"]`, 'teste@opticoreai.com.br');
      await fPage.click(`#${target.formId} button[type="submit"]`);
      const emailSuccessMsg = (await fPage.textContent(`#${target.formId} [data-form-feedback]`))?.trim() || '';

      const eventAudit = await fPage.evaluate(() => {
        const events = window.__opticoreEvents || [];
        const serialized = JSON.stringify(events);
        const hiddenValues = {
          lead_source: document.querySelector('input[name="lead_source"]')?.getAttribute('value') || '',
          page_path: document.querySelector('input[name="page_path"]')?.getAttribute('value') || '',
          utm_source: document.querySelector('input[name="utm_source"]')?.getAttribute('value') || '',
        };
        const submitEvents = events.filter(
          (e) =>
            e.event === 'lead_form_submit' &&
            e.simulated === true &&
            e.is_production_conversion === false &&
            e.utm_source === 'qa_local'
        );
        return {
          eventNames: events.map((e) => e.event),
          hasStart: events.some((e) => e.event === 'lead_form_start' && e.is_production_conversion === false),
          hasSubmit: submitEvents.length >= 2,
          submitCount: submitEvents.length,
          leaksPii:
            serialized.includes('Teste Validacao Local') ||
            serialized.includes('teste@opticoreai.com.br') ||
            serialized.includes('99999-0000') ||
            serialized.includes('Empresa Exemplo Ltda'),
          hiddenValues,
        };
      });

      // Click WhatsApp CTA with preventDefault hook to confirm local event firing without leaving page
      await fPage.evaluate(() => {
        document.querySelectorAll('a[href*="wa.me/"]').forEach((a) => {
          a.addEventListener('click', (e) => e.preventDefault());
        });
      });
      await fPage.click('a[href*="wa.me/"]');
      const hasWaClickEvent = await fPage.evaluate(() =>
        (window.__opticoreEvents || []).some((e) => e.event === 'whatsapp_cta_click' && e.simulated === true)
      );

      await fPage.close();

      const ok =
        errorMsg.includes('Preencha') &&
        refusedSuccessMsg.includes('Validação concluída em ambiente local simulado') &&
        refusedEvents === 0 &&
        successMsg.includes('Validação concluída em ambiente local simulado') &&
        emailSuccessMsg.includes('Validação concluída em ambiente local simulado') &&
        eventAudit.hasStart &&
        eventAudit.hasSubmit &&
        !eventAudit.leaksPii &&
        hasWaClickEvent &&
        externalRequests.length === 0;

      report.interactiveTests.push({
        test: target.label,
        status: ok ? 'PASSOU' : 'FALHOU',
        details: {
          errorValidationOk: errorMsg.includes('Preencha'),
          successSimulationOk: successMsg.includes('simulado'),
          events: eventAudit.eventNames,
          leaksPii: eventAudit.leaksPii,
          hasWaClickEvent,
          externalRequests,
        },
      });
      if (!ok) report.failures.push(`Teste interativo falhou em ${target.label}`);
    }

    // 4. Mobile drawer + FAQ accordion
    {
      const mPage = await mobileContext.newPage();
      await mPage.goto(`${baseUrl}/atendimento-whatsapp-ia.html`, { waitUntil: 'domcontentloaded' });
      await mPage.click('#mobile-menu-toggle');
      const drawerVisible = await mPage.evaluate(
        () => !document.getElementById('mobile-nav-drawer')?.classList.contains('hidden')
      );
      await mPage.click('details summary');
      const faqOpen = await mPage.evaluate(() => document.querySelector('details')?.hasAttribute('open'));
      await mPage.close();

      const ok = Boolean(drawerVisible && faqOpen);
      report.interactiveTests.push({
        test: 'Menu Mobile Drawer + Acordeon FAQ (/atendimento-whatsapp-ia.html)',
        status: ok ? 'PASSOU' : 'FALHOU',
        details: { drawerVisible, faqOpen },
      });
      if (!ok) report.failures.push('Menu mobile ou acordeon FAQ falhou');
    }

    // 5. Cookie Consent UX/UI & LGPD/ANPD Behavior (Desktop + Mobile)
    {
      const cookieDesktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const cookieMobileCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      });

      try {
        // Desktop checks + screenshots
        const cDesk = await cookieDesktopCtx.newPage();
        await cDesk.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
        await cDesk.waitForTimeout(300);

        const bannerDesk = await cDesk.evaluate(() => {
          const el = document.getElementById('cookie-consent-banner');
          const wa = document.querySelector('a[data-track="whatsapp_float_click"]');
          if (!el || el.classList.contains('hidden')) return { visible: false };
          const r = el.getBoundingClientRect();
          const wr = wa?.getBoundingClientRect();
          const overlapsWa = Boolean(
            wr && !(r.right < wr.left || r.left > wr.right || r.bottom < wr.top || r.top > wr.bottom)
          );
          const privacyHref = el.querySelector('a[href="/privacy.html"]')?.getAttribute('href') || '';
          const bg = getComputedStyle(el).backgroundColor;
          return {
            visible: true,
            centerOffset: Math.abs(r.left + r.width / 2 - window.innerWidth / 2),
            width: Math.round(r.width),
            bottomGap: Math.round(window.innerHeight - r.bottom),
            overlapsWa,
            privacyHref,
            bg,
            hasAcceptAll: Boolean(document.getElementById('cookie-accept-all')),
            hasConfig: Boolean(document.getElementById('cookie-open-config')),
            hasNecessaryDirect: Boolean(document.getElementById('cookie-necessary-only')),
            closeVisible: Boolean(document.getElementById('cookie-banner-close')?.getClientRects().length),
          };
        });

        await cDesk.screenshot({
          path: path.join(ROOT, 'evidencias', 'desktop', '16-cookies-inicial.png'),
          fullPage: false,
        });

        // Open Configurar modal & verify defaults (analytics=false, marketing=false, necessary=disabled+checked)
        await cDesk.click('#cookie-open-config');
        await cDesk.waitForTimeout(200);
        const modalDefaults = await cDesk.evaluate(() => {
          const nec = document.getElementById('cookie-toggle-necessary');
          const ana = document.getElementById('cookie-toggle-analytics');
          const mkt = document.getElementById('cookie-toggle-marketing');
          return {
            modalVisible: !document.getElementById('cookie-preferences-modal')?.classList.contains('hidden'),
            necessaryCheckedDisabled: Boolean(nec && nec.checked && nec.disabled),
            analyticsDefault: Boolean(ana && ana.checked),
            marketingDefault: Boolean(mkt && mkt.checked),
          };
        });

        await cDesk.screenshot({
          path: path.join(ROOT, 'evidencias', 'desktop', '17-cookies-configuracoes.png'),
          fullPage: false,
        });

        // Keyboard focus trap (Shift+Tab wraps to last, Tab wraps to first), then Escape restores focus
        await cDesk.keyboard.press('Shift+Tab');
        const focusedLastOnShiftTab = await cDesk.evaluate(
          () => document.activeElement?.id === 'cookie-save-prefs'
        );
        await cDesk.keyboard.press('Tab');
        const focusedFirstOnTab = await cDesk.evaluate(() => document.activeElement?.id === 'cookie-modal-close');

        // Keyboard Escape closes modal without saving optional consent & returns focus to opener button
        await cDesk.keyboard.press('Escape');
        const afterEsc = await cDesk.evaluate(() => ({
          modalHidden: document.getElementById('cookie-preferences-modal')?.classList.contains('hidden') || false,
          bannerVisibleAgain: !document.getElementById('cookie-consent-banner')?.classList.contains('hidden'),
          storedConsent: window.localStorage.getItem('opticore_cookie_consent_v1'),
          focusRestored: document.activeElement?.id === 'cookie-open-config',
        }));

        // Direct "Somente necessários" button on initial banner
        await cDesk.click('#cookie-necessary-only');
        await cDesk.reload({ waitUntil: 'domcontentloaded' });
        await cDesk.waitForTimeout(200);
        const afterNecessary = await cDesk.evaluate(() => ({
          bannerHiddenAfterReload: document.getElementById('cookie-consent-banner')?.classList.contains('hidden') || false,
          stored: JSON.parse(window.localStorage.getItem('opticore_cookie_consent_v1') || 'null'),
        }));

        // Footer "Preferências de cookies" opens modal & allows alteration/revocation
        await cDesk.click('[data-open-cookie-preferences]');
        await cDesk.waitForTimeout(150);
        await cDesk.click('label:has(#cookie-toggle-analytics)');
        await cDesk.click('#cookie-save-prefs');
        const afterCustomSave = await cDesk.evaluate(() =>
          JSON.parse(window.localStorage.getItem('opticore_cookie_consent_v1') || 'null')
        );

        await cDesk.click('[data-open-cookie-preferences]');
        await cDesk.click('#cookie-modal-necessary-only');
        const afterRevoke = await cDesk.evaluate(() =>
          JSON.parse(window.localStorage.getItem('opticore_cookie_consent_v1') || 'null')
        );

        // Verify Accept All grants category flag ONLY for current active schema, never unknown future tools
        await cDesk.click('[data-open-cookie-preferences]');
        await cDesk.click('#cookie-modal-accept-all');
        const futureToolBlocked = await cDesk.evaluate(
          () => window.__opticoreConsent?.hasConsent('analytics', 'ga4_future_tracker') === false
        );

        // Old consent schema must NOT be reused for future/changed purposes
        await cDesk.evaluate(() => {
          window.localStorage.setItem(
            'opticore_cookie_consent_v1',
            JSON.stringify({ consentSchemaVersion: 'old-v0', analytics: true, marketing: true, decision: 'accepted_all' })
          );
        });
        await cDesk.reload({ waitUntil: 'domcontentloaded' });
        await cDesk.waitForTimeout(200);
        const oldSchemaIgnored = await cDesk.evaluate(() => ({
          analyticsBlocked: window.__opticoreConsent?.hasConsent('analytics') === false,
          bannerReShown: !document.getElementById('cookie-consent-banner')?.classList.contains('hidden'),
        }));
        await cDesk.close();

        // Mobile checks + screenshots
        const cMob = await cookieMobileCtx.newPage();
        await cMob.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
        await cMob.waitForTimeout(300);

        const bannerMob = await cMob.evaluate(() => {
          const el = document.getElementById('cookie-consent-banner');
          const wa = document.querySelector('a[data-track="whatsapp_float_click"]');
          if (!el || el.classList.contains('hidden')) return { visible: false };
          const r = el.getBoundingClientRect();
          const wr = wa?.getBoundingClientRect();
          const overlapsWa = Boolean(
            wr && !(r.right < wr.left || r.left > wr.right || r.bottom < wr.top || r.top > wr.bottom)
          );
          const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
          return {
            visible: true,
            width: Math.round(r.width),
            overlapsWa,
            overflowX,
          };
        });

        await cMob.screenshot({
          path: path.join(ROOT, 'evidencias', 'mobile', '16-cookies-inicial.png'),
          fullPage: false,
        });

        // The dismiss button is mobile-only and does not record consent.
        await cMob.click('#cookie-banner-close');
        const afterX = await cMob.evaluate(() => ({
          hidden: document.getElementById('cookie-consent-banner')?.classList.contains('hidden') || false,
          storedConsent: window.localStorage.getItem('opticore_cookie_consent_v1'),
        }));
        await cMob.evaluate(() => window.sessionStorage.clear());
        await cMob.reload({ waitUntil: 'domcontentloaded' });

        await cMob.click('#cookie-open-config');
        await cMob.waitForTimeout(200);
        await cMob.screenshot({
          path: path.join(ROOT, 'evidencias', 'mobile', '17-cookies-configuracoes.png'),
          fullPage: false,
        });
        await cMob.close();

        const cookieOk =
          bannerDesk.visible &&
          bannerDesk.width >= 800 &&
          bannerDesk.width <= 860 &&
          bannerDesk.centerOffset <= 1 &&
          bannerDesk.bottomGap === 16 &&
          !bannerDesk.overlapsWa &&
          bannerDesk.privacyHref === '/privacy.html' &&
          bannerDesk.hasAcceptAll &&
          bannerDesk.hasConfig &&
          bannerDesk.hasNecessaryDirect &&
          !bannerDesk.closeVisible &&
          afterX.hidden &&
          afterX.storedConsent === null &&
          modalDefaults.modalVisible &&
          modalDefaults.necessaryCheckedDisabled &&
          !modalDefaults.analyticsDefault &&
          !modalDefaults.marketingDefault &&
          afterEsc.modalHidden &&
          afterEsc.bannerVisibleAgain &&
          afterEsc.storedConsent === null &&
          afterEsc.focusRestored &&
          focusedLastOnShiftTab &&
          focusedFirstOnTab &&
          futureToolBlocked &&
          oldSchemaIgnored.analyticsBlocked &&
          oldSchemaIgnored.bannerReShown &&
          afterNecessary.bannerHiddenAfterReload &&
          afterNecessary.stored?.decision === 'necessary_only' &&
          afterNecessary.stored?.analytics === false &&
          afterNecessary.stored?.marketing === false &&
          afterCustomSave?.analytics === true &&
          afterCustomSave?.marketing === false &&
          afterRevoke?.decision === 'necessary_only' &&
          afterRevoke?.analytics === false &&
          bannerMob.visible &&
          !bannerMob.overlapsWa &&
          !bannerMob.overflowX;

        report.interactiveTests.push({
          test: 'Gerenciamento de Cookies LGPD/ANPD (Desktop 1440x900 e Mobile 390x844)',
          status: cookieOk ? 'PASSOU' : 'FALHOU',
          details: {
            bannerDesk,
            bannerMob,
            afterX,
            modalDefaults,
            afterEsc,
            afterNecessary,
            afterCustomSave,
            afterRevoke,
            focusedLastOnShiftTab,
            focusedFirstOnTab,
            oldSchemaIgnored,
          },
        });
        if (!cookieOk) {
          report.failures.push('Gerenciamento de Cookies falhou na validacao desktop/mobile');
        }
      } finally {
        await cookieDesktopCtx.close();
        await cookieMobileCtx.close();
      }
    }

    // 6. Integracao com Portal (Area do Cliente, Conhecer o Produto e eventos locais distintos)
    {
      const pDesk = await desktopContext.newPage();
      await pDesk.goto(`${baseUrl}/api-oficial-whatsapp.html`, { waitUntil: 'domcontentloaded' });
      if (await pDesk.locator('#cookie-accept-all').isVisible()) await pDesk.click('#cookie-accept-all');
      else {
        await pDesk.locator('[data-open-cookie-preferences]').click();
        await pDesk.click('#cookie-modal-accept-all');
      }
      await pDesk.evaluate(() => {
        document.querySelectorAll('a[target="_blank"]').forEach((a) => {
          a.addEventListener('click', (e) => e.preventDefault());
        });
      });

      const hasClientAreaDesk = await pDesk.locator('header a[href="https://opticoreai.com.br/portal/cliente/"]').count();
      const hasProductCta = await pDesk
        .locator('a[href="https://opticoreai.com.br/portal/cliente/api-oficial-meta/"]')
        .count();

      await pDesk.click('header a[data-track="portal_client_area_click"]');
      await pDesk.click('a[data-track="portal_product_click"]');
      await pDesk.click('a[href*="wa.me/"]');

      const portalEvents = await pDesk.evaluate(() =>
        (window.__opticoreEvents || []).map((e) => ({
          event: e.event,
          simulated: e.simulated,
          is_production_conversion: e.is_production_conversion,
        }))
      );
      await pDesk.close();

      const pMob = await mobileContext.newPage();
      await pMob.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
      await pMob.click('#mobile-menu-toggle');
      const hasClientAreaMob = await pMob
        .locator('#mobile-nav-drawer a[href="https://opticoreai.com.br/portal/cliente/"]')
        .isVisible();
      await pMob.close();

      const portalOk =
        hasClientAreaDesk >= 1 &&
        hasClientAreaMob &&
        hasProductCta >= 2 &&
        portalEvents.some((e) => e.event === 'portal_client_area_click' && e.is_production_conversion === false) &&
        portalEvents.some((e) => e.event === 'portal_product_click' && e.is_production_conversion === false) &&
        portalEvents.some((e) => e.event === 'whatsapp_cta_click' && e.is_production_conversion === false);

      report.interactiveTests.push({
        test: 'Integracao Portal (Area do Cliente, Conhecer o produto e eventos locais distintos)',
        status: portalOk ? 'PASSOU' : 'FALHOU',
        details: {
          hasClientAreaDesk,
          hasClientAreaMob,
          hasProductCta,
          events: portalEvents.map((e) => e.event),
        },
      });
      if (!portalOk) report.failures.push('Integracao comercial com o Portal falhou na validacao');
    }

    // 7. Seguranca No-JS em formularios + fontes locais .woff2 carregadas
    {
      const noJsCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, javaScriptEnabled: false });
      const noJsPage = await noJsCtx.newPage();
      await noJsPage.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
      const noJsCheck = await noJsPage.evaluate(() => {
        const form = document.getElementById('form-home-diagnostico');
        const btn = form?.querySelector('button[type="submit"]');
        const noscript = form?.querySelector('noscript');
        return {
          method: form?.getAttribute('method') || '',
          hasActionAttr: form?.hasAttribute('action') || false,
          btnDisabledWithoutJs: Boolean(btn?.hasAttribute('disabled')),
          hasNoscriptFallback: Boolean(noscript),
        };
      });
      await noJsCtx.close();

      const fontCheckPage = await desktopContext.newPage();
      const loadedFontUrls = [];
      fontCheckPage.on('response', (r) => {
        if (r.url().includes('/fonts/') && r.status() === 200) loadedFontUrls.push(r.url());
      });
      await fontCheckPage.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      const fontReady = await fontCheckPage.evaluate(async () => {
        // FontFaceSet.check nao baixa fontes ainda nao solicitadas na pagina;
        // carregue explicitamente as duas familias antes de verificar.
        const [manrope, audiowide] = await Promise.all([
          document.fonts.load('400 16px Manrope', 'Opticore AI'),
          document.fonts.load('400 16px Audiowide', 'Opticore AI'),
        ]);
        await document.fonts.ready;
        return (
          manrope.length > 0 &&
          audiowide.length > 0 &&
          document.fonts.check('400 16px Manrope', 'Opticore AI') &&
          document.fonts.check('400 16px Audiowide', 'Opticore AI')
        );
      });
      await fontCheckPage.close();

      const hardeningOk =
        noJsCheck.method === 'dialog' &&
        !noJsCheck.hasActionAttr &&
        noJsCheck.btnDisabledWithoutJs &&
        noJsCheck.hasNoscriptFallback &&
        fontReady &&
        loadedFontUrls.length >= 2;

      report.interactiveTests.push({
        test: 'Formularios sem JavaScript (No-JS) + Fontes Locais (.woff2)',
        status: hardeningOk ? 'PASSOU' : 'FALHOU',
        details: { noJsCheck, fontReady, loadedFontsCount: loadedFontUrls.length },
      });
      if (!hardeningOk) report.failures.push('Falha na protecao No-JS de formularios ou fontes locais .woff2');
    }

    await desktopContext.close();
    await mobileContext.close();
  } finally {
    await browser.close();
    server.close();
  }

  fs.writeFileSync(path.join(ROOT, 'reports', 'relatorio-testes-etapa07.json'), JSON.stringify(report, null, 2), 'utf8');

  const md = [
    '# Relatório de Validação Automatizada — Opticore AI (ETAPAS 07–08)',
    '',
    `- **Data/hora da execução:** \`${report.executedAt}\``,
    `- **Páginas auditadas:** ${report.pagesChecked.length} páginas indexáveis + teste HTTP \`404\``,
    `- **Falhas encontradas:** ${report.failures.length}`,
    '',
    '## 1. Resumo de SEO Técnico e Rastreamento',
    `- **\`robots.txt\` válido (permite \`/\`, bloqueia \`/portal/\`, sem \`Disallow: /404.html\`):** ${report.seoSummary.robotsValid ? 'PASSOU' : 'FALHOU'}`,
    `- **\`sitemap.xml\` válido (14 URLs indexáveis, sem 404/portal):** ${report.seoSummary.sitemapValid ? 'PASSOU' : 'FALHOU'}`,
    `- **Títulos exclusivos em todas as páginas:** ${report.seoSummary.uniqueTitles ? 'PASSOU' : 'FALHOU'}`,
    `- **Meta descriptions exclusivas em todas as páginas:** ${report.seoSummary.uniqueDescriptions ? 'PASSOU' : 'FALHOU'}`,
    `- **Páginas órfãs detectadas:** ${report.seoSummary.orphanPages.length === 0 ? '0 (PASSOU)' : report.seoSummary.orphanPages.join(', ')}`,
    `- **Tratamento de \`404.html\` com status 404 e \`noindex, nofollow\`:** ${report.seoSummary.notFoundValid ? 'PASSOU' : 'FALHOU'}`,
    '',
    '## 2. Resultado por Página (Desktop 1440×900 e Mobile 390×844)',
    '',
    '| Rota | Status | H1 | Imagens | Overflow Desktop | Overflow Mobile | Observações |',
    '|---|---|---|---|---|---|---|',
    ...report.pagesChecked.map(
      (p) =>
        `| \`${p.route}\` | **${p.status}** | ${p.h1Count} | ${p.imgCount} | ${p.desktopOverflow ? 'SIM' : 'Não'} | ${p.mobileOverflow ? 'SIM' : 'Não'} | ${p.issues.length ? p.issues.join('; ') : 'OK'} |`
    ),
    '',
    '## 3. Testes Interativos, Formulários Simulados e Eventos Locais',
    '',
    '| Cenário | Status | Observações |',
    '|---|---|---|',
    ...report.interactiveTests.map(
      (t) =>
        `| ${t.test} | **${t.status}** | Eventos: \`${(t.details.events || []).join(', ') || 'N/A'}\` |`
    ),
    '',
    '## 4. Evidências Visuais Geradas',
    '- Desktop (`1440×900`): `evidencias/desktop/01-home.png` até `15-404.png`, `16-cookies-inicial.png`, `17-cookies-configuracoes.png`',
    '- Mobile (`390×844`): `evidencias/mobile/01-home.png` até `14-terms.png`, `16-cookies-inicial.png`, `17-cookies-configuracoes.png`',
  ].join('\n');

  fs.writeFileSync(path.join(ROOT, 'reports', 'relatorio-testes-etapa07.md'), md, 'utf8');

  console.log(`PAGES_CHECKED=${report.pagesChecked.length}`);
  console.log(`INTERACTIVE_TESTS=${report.interactiveTests.length}`);
  console.log(`FAILURES=${report.failures.length}`);
  if (report.failures.length) {
    console.error('FAILURE_DETAILS:\n' + report.failures.join('\n'));
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
