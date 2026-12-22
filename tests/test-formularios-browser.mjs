// Browser integration test of the actual compiled Astro forms.
// Never calls n8n, Cloudflare Worker or production; all external form traffic is mocked in Playwright.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const DIST = path.resolve(ROOT, process.env.FORM_TEST_DIST || 'dist');
const REPORTS = path.resolve(ROOT, process.env.FORM_TEST_REPORTS || 'reports');
const ENDPOINT = 'https://forms-test.invalid/api/site-leads';
const FORMS = [
  { path: '/', id: 'form-home-diagnostico', source: 'home_form' },
  { path: '/contato.html', id: 'form-contato-principal', source: 'form_form-contato-principal' },
  { path: '/diagnostico-operacional-com-ia.html', id: 'form-diagnostico-operacional', source: 'diagnostico_operacional_page' },
];
const report = { performedAt: new Date().toISOString(), kind:'browser-integration-local-mock', realN8nTested:false, siteSource:'Astro build with dummy webhook', variants:[], failures:[] };
const mime = { '.html':'text/html; charset=utf-8', '.css':'text/css', '.js':'application/javascript', '.woff2':'font/woff2', '.png':'image/png', '.svg':'image/svg+xml', '.webp':'image/webp', '.json':'application/json', '.ico':'image/x-icon', '.xml':'application/xml' };
const leadId = '1f2c3045-21a1-4c5d-a123-8cd5f1112222';

async function server() {
  const s = http.createServer(async(req,res)=>{
    let url;
    try { url = new URL(req.url || '/', 'http://localhost'); } catch { res.writeHead(400);res.end();return; }
    const target = path.resolve(DIST, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    if(!target.startsWith(DIST + path.sep)) { res.writeHead(403);res.end();return; }
    try {
      const data = await fs.readFile(target);
      res.writeHead(200, { 'Content-Type': mime[path.extname(target)] || 'application/octet-stream', 'Cache-Control':'no-store'});
      res.end(data);
    } catch {
      res.writeHead(404);res.end('not found');
    }
  });
  await new Promise(resolve => s.listen(0,'127.0.0.1',resolve));
  return { s, base:'http://127.0.0.1:' + s.address().port };
}

async function one(browser,base,device,variant) {
  const context = await browser.newContext({
    viewport: device === 'mobile' ? {width:390,height:844} : {width:1440,height:900},
    isMobile:device === 'mobile', hasTouch:device === 'mobile'
  });
  const page = await context.newPage();
  const failures = [];
  const requests = [];
  const responses = [];
  const errors = [];
  const persisted = new Map();
  let scriptLoads = 0;
  page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(() => sessionStorage.setItem('opticore_cookie_dismissed_session','1'));
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === base) return route.continue();
    // The workstation antivirus can inject its own script. Block it as well.
    if (url.hostname !== 'gc.kis.v2.scr.kaspersky-labs.com') {
      failures.push('unexpected request to ' + url.origin);
    }
    return route.abort();
  });
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js**',async(route)=>{
    if (++scriptLoads === 1) return route.abort('failed');
    await route.fulfill({
      status:200, contentType:'application/javascript',
      body:`window.__testWidgetRenders = 0;
        window.__testWidgetResets = 0;
        window.turnstile = {
          render(el, opts) {
            window.__testWidgetRenders++;
            window.__testTurnstile = opts;
            return 'test-widget';
          },
          reset(id) {
            if (id !== 'test-widget') throw new Error('unexpected widget ID');
            window.__testWidgetResets++;
          }
        };`
    });
  });
  await page.route('https://forms-test.invalid/**',async(route)=>{
    const req=route.request();
    const headers = {
      'access-control-allow-origin':'*',
      'access-control-allow-methods':'POST, OPTIONS',
      'access-control-allow-headers':'content-type, idempotency-key, x-opticore-site-version',
      'cache-control':'no-store'
    };
    if(req.method()==='OPTIONS') {
      await route.fulfill({status:204,headers});
    } else if(req.method()==='POST') {
      const raw=req.postData() || '{}';
      const payload=JSON.parse(raw);
      const key = req.headers()['idempotency-key'] || '';
      requests.push({key, version:req.headers()['x-opticore-site-version']||'',payload});
      const chosen=responses.shift();
      if(!chosen){failures.push('unexpected POST / missing planned response');await route.fulfill({status:503,headers:{...headers,'content-type':'application/json'},body:'{"ok":false}'});return;}
      if(chosen.type==='persist-then-disconnect') {
        persisted.set(key, chosen.leadId);
        await route.abort('failed');
        return;
      }
      if (chosen.type === 'persist-then-timeout') {
        persisted.set(key, chosen.leadId);
        await chosen.release;
        await route.fulfill({status:201,headers:{...headers,'content-type':'application/json'},
          body:JSON.stringify({ok:true,conversionConfirmed:true,leadId:chosen.leadId})});
        return;
      }
      if(chosen.type==='network-error') {await route.abort('failed');return;}
      if(chosen.type==='deduplicate-persisted') {
        const storedLeadId = persisted.get(key);
        await route.fulfill({
          status: storedLeadId ? 200 : 409,
          headers:{...headers,'content-type':'application/json'},
          body: JSON.stringify({ok: Boolean(storedLeadId), deduplicated: Boolean(storedLeadId), conversionConfirmed:false, leadId:storedLeadId}),
        });
        return;
      }
      await route.fulfill({status:chosen.status,headers:{...headers,'content-type':'application/json'},body:JSON.stringify(chosen.body)});
    } else {
      failures.push('unexpected method '+req.method());
      await route.fulfill({status:405,headers});
    }
  });
  const formSelector='#'+variant.id;
  const label=device + ' ' + variant.id;
  let checks=0;
  function eq(actual,expected,note) {assert.equal(actual,expected,label+': '+note);checks++;}
  function ok(value,note) {assert.ok(value,label+': '+note);checks++;}
  function matches(value,regex,note) {assert.match(value,regex,label+': '+note);checks++;}

  async function checkNoRequest(expectedMessage) {
    const n=requests.length;
    await page.locator(formSelector+' button[type=submit]').click();
    const msg=await page.locator(formSelector+' [data-form-feedback]').textContent();
    matches(msg||'',expectedMessage,'validation feedback');
    eq(requests.length,n,'no POST on invalid state');
  }

  async function send(reply,expectedText,token) {
    responses.push(reply);
    await page.evaluate(v=>window.__testTurnstile.callback(v), token);
    const hasResponse = reply.type !== 'network-error' && reply.type !== 'persist-then-disconnect';
    const isPost = req => req.url() === ENDPOINT && req.method() === 'POST';
    const wait = hasResponse
      ? page.waitForResponse(res => isPost(res.request()), {timeout:10000})
      : page.waitForEvent('requestfailed', {predicate: isPost, timeout:10000});
    await page.locator(formSelector+' button[type=submit]').click();
    const got=await wait;
    if(hasResponse) ok(got !== null,'mock gateway replied');
    await page.waitForFunction((sel)=> {
      const form=document.querySelector(sel);
      const btn=form?.querySelector('button[type=submit]');
      const feedback=form?.querySelector('[data-form-feedback]');
      return btn?.disabled===false && feedback?.textContent && !feedback.textContent.startsWith('Enviando solicitação');
    },formSelector,{timeout:10000});
    const feedback=(await page.locator(formSelector+' [data-form-feedback]').textContent())||'';
    matches(feedback,expectedText,'reply feedback');
    return {feedback,last:requests[requests.length-1]};
  }
  try{
    const resp=await page.goto(base+variant.path,{waitUntil:'load',timeout:15000});
    eq(resp?.status(),200,'HTML status');
    await page.waitForFunction((sel)=> {
      const btn=document.querySelector(sel+' button[type=submit]');
      return btn && !btn.disabled && document.querySelector(sel+' [data-guide-value]');
    },formSelector,{timeout:15000});
    ok(await page.locator(formSelector+' [name=serviceNoticeAcknowledged]').count()===1,'service notice rendered for integrated mode');
    ok(await page.locator(formSelector+' [name=marketingOptIn]').count()===1,'separate marketing consent');
    eq(await page.locator(formSelector).getAttribute('data-simulated-form'),'false','integrated-mode flag');
    eq(await page.locator(formSelector).getAttribute('data-webhook-url'),ENDPOINT,'dummy gateway');
    eq(await page.locator(formSelector).getAttribute('data-privacy-version'),'2026-12-11','privacy version matches candidate policy and confirmed homologation server');
    await page.locator('[data-open-cookie-preferences]').click();
    await page.locator('#cookie-modal-accept-all').click();

    const guide = page.locator(formSelector);
    ok(await guide.locator('[data-guide-step="1"]').isVisible(),'first step visible');
    eq(await guide.locator('[data-guide-step="2"]').isVisible(),false,'contact fields hidden initially');
    eq(await guide.locator('[data-guide-next]').isDisabled(),true,'cannot continue without service');
    eq(await guide.locator('[data-guide-value]').count(),7,'all existing service options retained');
    const option=guide.locator('[data-guide-value="Diagnóstico Operacional Completo"]');
    await option.click();
    eq(await option.getAttribute('aria-pressed'),'true','chosen service indicated');
    eq(requests.length,0,'selection never sends lead');
    const screenshotDir=path.join(REPORTS,'formularios-browser-evidence');
    await fs.mkdir(screenshotDir,{recursive:true});
    // Component-only evidence: don't allow viewport-fixed chrome to obscure the isolated crop.
    const cropStyle='header, [data-track="whatsapp_float_click"] { visibility: hidden !important; }';
    await guide.screenshot({path:path.join(screenshotDir,device+'-'+variant.id+'-01-escolha.png'),style:cropStyle});
    await guide.locator('[data-guide-next]').click();
    const nameField = guide.locator('[name=nome]');
    const phoneField = guide.locator('[name=telefone]');
    const noticeField = guide.locator('[name=serviceNoticeAcknowledged]');
    await page.getByText(/Não foi possível carregar a verificação antispam/).waitFor();
    await nameField.fill('Teste Sintetico Opticore');
    await phoneField.fill('11900000000');
    await noticeField.check();
    eq(requests.length,0,'script failure never sends a lead');
    await guide.locator('button[type=submit]').click();
    await page.waitForFunction(()=>Boolean(window.__testTurnstile));
    eq(await guide.locator('[data-form-feedback]').isVisible(),false,'old script error clears when the widget loads');
    eq(await nameField.inputValue(),'Teste Sintetico Opticore','name preserved after script retry');
    eq(await phoneField.inputValue(),'11900000000','phone preserved after script retry');
    eq(await noticeField.isChecked(),true,'service notice preserved after script retry');
    eq(requests.length,0,'script retry waits for a new challenge before posting');
    await nameField.fill('');
    await phoneField.fill('');
    await noticeField.uncheck();
    eq(scriptLoads,2,'failed script loaded again once');
    eq(await page.locator('script[src*="turnstile/v0/api.js"]').count(),1,'failed script tag removed');
    ok(await guide.locator('[data-guide-step="2"]').isVisible(),'second step visible');
    eq(await guide.locator('[data-guide-step="1"]').isVisible(),false,'first step hidden');
    eq(await guide.locator('[data-guide-channel]').count(),2,'exactly two contact channels');
    ok(await guide.locator('[data-guide-channel="email"]').isVisible(),'email choice visible');
    ok(await guide.locator('[data-guide-channel="whatsapp"]').isVisible(),'WhatsApp choice visible');
    eq(await guide.locator('[data-guide-channel="whatsapp"]').getAttribute('aria-pressed'),'true','WhatsApp selected');
    eq(await guide.locator('[name=preferredContactChannel]').isVisible(),false,'native channel selector hidden after enhancement');
    eq(await guide.locator('[name=telefone]').isVisible(),true,'WhatsApp default field visible');
    eq(await guide.locator('[name=email]').isVisible(),false,'secondary contact not initially shown');
    eq(await guide.locator('details.oc-guide-details').getAttribute('open'),null,'optional details collapsed');
    await guide.locator('[data-guide-back]').click();
    eq(await option.getAttribute('aria-pressed'),'true','back preserves selection');
    await guide.locator('[data-guide-next]').click();
    eq(await page.evaluate(()=>window.__testWidgetRenders),1,'reentering a step does not duplicate the widget');
    // Independently test real viewport (without hiding chrome) before capturing the component.
    const unoccluded=await guide.locator('[data-guide-heading="2"]').evaluate(el=>{
      const r=el.getBoundingClientRect();
      const x=r.left+r.width/2, y=r.top+Math.min(r.height/2,10);
      const top=document.elementFromPoint(x,y);
      return y>=0 && y<innerHeight && !!top && (top===el||el.contains(top));
    });
    eq(unoccluded,true,'step heading visible and not obscured by fixed header after navigation');
    await page.waitForFunction(() => document.querySelector('[data-whatsapp-float]')?.getAttribute('data-form-in-view') === 'true');
    const float = page.locator('[data-whatsapp-float]');
    eq(await float.isVisible(),device!=='mobile','floating shortcut hidden only on mobile with form in view');
    await page.screenshot({path:path.join(screenshotDir,device+'-'+variant.id+'-02-viewport.png')});
    const submit = guide.locator('button[type="submit"]');
    await submit.evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}));
    if(device==='mobile') {
      await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-whatsapp-float]')).display === 'none');
    }
    const unobstructed = await submit.evaluate(el => {
      const r = el.getBoundingClientRect();
      return [0.1,0.5,0.9].every(f => {
        const x = r.left + r.width*f, y = r.top+r.height/2;
        const target = document.elementFromPoint(x,y);
        return y >= 0 && y < innerHeight && !!target && (target === el || el.contains(target));
      });
    });
    eq(unobstructed,true,'submit hit targets unobstructed, including right side');
    await page.screenshot({path:path.join(screenshotDir,device+'-'+variant.id+'-02-envio.png')});
    if(device==='mobile'){
      const outside = await guide.evaluate(el => {
        const r = el.getBoundingClientRect(), start = r.top+scrollY, end = r.bottom+scrollY;
        const max = Math.max(0, document.documentElement.scrollHeight-innerHeight);
        if(start > innerHeight+1) { scrollTo(0,0); return true; }
        if(end < max-1) { scrollTo(0,max); return true; }
        return false;
      });
      if(outside) {
        await page.waitForFunction(() => document.querySelector('[data-whatsapp-float]')?.getAttribute('data-form-in-view')==='false');
        ok(await float.isVisible(),'floating shortcut restored outside form');
      }
      await submit.evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}));
      await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-whatsapp-float]')).display==='none');
    }
    await guide.screenshot({path:path.join(screenshotDir,device+'-'+variant.id+'-02-contato.png'),style:cropStyle});
    await checkNoRequest(/Preencha o nome/);
    await page.locator(formSelector+' [name=nome]').fill('Teste Sintetico Opticore');
    await guide.locator('[data-guide-channel="email"]').click();
    const channelLayout = await guide.evaluate(el => {
      const a = el.querySelector('[data-guide-channel="email"]')?.getBoundingClientRect();
      const b = el.querySelector('[data-guide-channel="whatsapp"]')?.getBoundingClientRect();
      if (!a || !b) return null;
      return {
        sameRow: Math.abs(a.y - b.y) <= 2,
        sameWidth: Math.abs(a.width - b.width) <= 2,
        sameHeight: Math.abs(a.height - b.height) <= 2,
      };
    });
    eq(channelLayout?.sameRow,true,'email and WhatsApp buttons stay on the same row');
    eq(channelLayout?.sameWidth,true,'email and WhatsApp buttons share equal width');
    eq(channelLayout?.sameHeight,true,'email and WhatsApp buttons share equal height');
    eq(await guide.locator('[data-guide-channel="email"]').getAttribute('aria-pressed'),'true','email choice selected');
    eq(await guide.locator('[data-guide-channel="whatsapp"]').getAttribute('aria-pressed'),'false','WhatsApp no longer selected');
    eq(await guide.locator('[name=email]').isVisible(),true,'email field shown');
    await guide.screenshot({path:path.join(screenshotDir,device+'-'+variant.id+'-02-email.png'),style:cropStyle});
    await page.locator(formSelector+' [name=email]').fill('teste@example.invalid');
    eq(await guide.locator('[name=telefone]').isVisible(),false,'phone hidden when email chosen');
    eq(await guide.locator('[name=telefone]').inputValue(),'','unused contact empty');
    await checkNoRequest(/Confirme a ciência da Política de Privacidade/);
    await page.locator(formSelector+' [name=serviceNoticeAcknowledged]').check();
    await checkNoRequest(/Conclua a verificação antispam/);

    const emailField = guide.locator('[name=email]');
    const companyField = guide.locator('[name=empresa]');
    const messageField = guide.locator('[name=mensagem]');
    const details = guide.locator('details > summary');
    await details.click();
    const maxEmail = 'a'.repeat(64) + '@' + 'b'.repeat(63) + '.' + 'c'.repeat(23) + '.invalid';
    eq(maxEmail.length,160,'boundary email fixture length');
    await page.evaluate(() => window.__testTurnstile.callback('token-field-validation'));
    for (const [field, value, feedback] of [
      [nameField, 'A', /pelo menos 2 caracteres/],
      [nameField, 'N'.repeat(121), /Nome deve ter até 120 caracteres/],
      [companyField, 'E'.repeat(121), /Empresa deve ter até 120 caracteres/],
      [emailField, '', /e-mail válido/],
      [emailField, 'teste@invalid', /e-mail válido/],
      [emailField, 'a' + maxEmail, /E-mail deve ter até 160 caracteres/],
      [messageField, 'M'.repeat(1201), /Mensagem deve ter até 1200 caracteres/],
    ]) {
      const previous = await field.inputValue();
      await field.fill(value);
      await checkNoRequest(feedback);
      eq(await field.inputValue(),value,'validation preserves entered text');
      await field.fill(previous);
    }
    const priority = guide.locator('[name=prioridade]');
    await priority.evaluate(el => {
      el.add(new Option('Serviço de teste', 'fora-do-contrato', false, true));
    });
    await checkNoRequest(/escolha um serviço da lista/);
    await priority.evaluate(el => {
      el.options[el.options.length - 1].remove();
      el.value = 'Diagnóstico Operacional Completo';
    });
    await details.click();
    const fieldsBeforeFailure = await guide.evaluate(el => Object.fromEntries(
      ['nome', 'email', 'telefone', 'empresa', 'mensagem', 'prioridade', 'preferredContactChannel', 'serviceNoticeAcknowledged', 'marketingOptIn']
        .map(name => {
          const field = el.elements.namedItem(name);
          return [name, field.type === 'checkbox' ? field.checked : field.value];
        })
    ));
    const verifyFields = async () => {
      for (const [name, value] of Object.entries(fieldsBeforeFailure)) {
        const field = guide.locator('[name="' + name + '"]');
        eq(typeof value === 'boolean' ? await field.isChecked() : await field.inputValue(),value,'preserves ' + name);
      }
    };
    await page.evaluate(() => {
      window.__testTurnstile.callback('expired-test-token');
      window.__testTurnstile['expired-callback']();
    });
    await checkNoRequest(/A verificação antispam expirou/);
    eq(await page.evaluate(()=>window.__testWidgetResets),1,'expired token resets the existing widget');
    await verifyFields();
    await page.evaluate(() => window.__testTurnstile['error-callback']('mock-error'));
    await checkNoRequest(/A verificação antispam falhou/);
    eq(await page.evaluate(()=>window.__testWidgetResets),2,'challenge error resets the existing widget');

    const first=await send({status:201,body:{ok:true,conversionConfirmed:true,leadId}},/Solicitação recebida com sucesso.*Protocolo:/,'token-201');
    eq(requests.length,1,'one request');
    eq(first.last.payload.preferredContactChannel,'email','email channel');
    eq(first.last.payload.privacyVersion,'2026-12-11','email payload uses aligned privacy version');
    eq(first.last.payload.email,'teste@example.invalid','email address');
    eq(first.last.payload.telefone,'','phone optional');
    eq(first.last.payload.serviceNoticeAcknowledged,true,'service notice flagged');
    eq(first.last.payload.marketingOptIn,false,'marketing is opt-in');
    eq(first.last.payload.lead_source,variant.source,'correct lead source');
    eq(first.last.payload.prioridade,'Diagnóstico Operacional Completo','unchanged backend priority enum');
    eq(first.last.payload.page_path,variant.path,'correct page path');
    ok(/^[0-9a-f-]{36}$/i.test(first.last.key),'idempotency key');
    ok(!JSON.stringify(await page.evaluate(()=>window.dataLayer||[])).includes('teste@example.invalid'),'no PII exposed in analytics');
    const countConversions = () => page.evaluate(() =>
      (window.dataLayer || []).filter(event => event.event === 'lead_form_submit_confirmed' && event.is_production_conversion === true).length);
    eq(await countConversions(),1,'email success emits exactly one conversion');

    const dup=await send({status:200,body:{ok:true,deduplicated:true,conversionConfirmed:false,leadId}},/Solicitação já recebida anteriormente.*Protocolo:/,'token-200');
    eq(dup.last.key,first.last.key,'deduplicate same payload with same key');
    eq(await countConversions(),1,'deduplicated response does not emit conversion');
    await send({status:201,body:{ok:true,conversionConfirmed:true,leadId}},/Solicitação recebida com sucesso.*Protocolo:/,'token-repeated-201');
    eq(await countConversions(),1,'repeated confirmation of the same lead does not emit conversion');

    const rate=await send({status:429,body:{ok:false,error:'rate_limited'}},/Não foi possível confirmar o recebimento/,'token-429');
    eq(rate.last.key,first.last.key,'uncertain error keeps key');
    const conflict=await send({status:409,body:{ok:false,message:'Conflito de solicitação'}},/Conflito de solicitação/,'token-409');
    eq(conflict.last.key,first.last.key,'same key sent until conflict');
    const afterConflict=await send({status:201,body:{ok:true,conversionConfirmed:true,leadId:randomUUID()}},/Solicitação recebida com sucesso.*Protocolo:/,'token-new');
    ok(afterConflict.last.key!==first.last.key,'409 causes new idempotency key');

    // Check channel-dependent required fields and marketing revocation.
    await page.locator(formSelector+' [name=marketingOptIn]').check();
    await guide.locator('[data-guide-channel="whatsapp"]').click();
    eq(await guide.locator('[data-guide-channel="whatsapp"]').getAttribute('aria-pressed'),'true','switched back to WhatsApp');
    eq(await page.locator(formSelector+' [name=marketingOptIn]').isChecked(),false,'marketing consent reset after channel change');
    eq(await guide.locator('[name=email]').isVisible(),false,'email hidden on switch to WhatsApp');
    eq(await guide.locator('[name=email]').inputValue(),'','old contact excluded from submission');
    await page.evaluate(() => window.__testTurnstile.callback('token-phone-validation'));
    const minPhone = '+12 (3) 4-56-78';
    const maxPhone = '+12 (34) ' + '5-'.repeat(11) + '6';
    eq(maxPhone.length,32,'boundary phone fixture length');
    for (const [value, feedback] of [
      ['', /telefone com pelo menos 8 dígitos/],
      ['1 (23) 4-56-7', /telefone com pelo menos 8 dígitos/],
      [maxPhone + '7', /Telefone deve ter até 32 caracteres/],
    ]) {
      await phoneField.fill(value);
      await checkNoRequest(feedback);
      eq(await phoneField.inputValue(),value,'validation preserves entered phone');
    }
    await page.locator(formSelector+' [name=telefone]').fill('11900000000');
    eq(await page.locator(formSelector+' [name=telefone]').getAttribute('required'),'', 'phone required on WhatsApp channel');
    const beforeWhatsApp = await countConversions();
    const wa=await send({status:201,body:{ok:true,conversionConfirmed:true,leadId:randomUUID()}},/Solicitação recebida com sucesso.*Protocolo:/,'token-whatsapp');
    eq(wa.last.payload.preferredContactChannel,'whatsapp','WhatsApp channel');
    eq(wa.last.payload.privacyVersion,'2026-12-11','WhatsApp payload uses aligned privacy version');
    eq(wa.last.payload.email,'','email optional on WhatsApp');
    eq(wa.last.payload.telefone,'11900000000','phone sent');
    eq(wa.last.payload.marketingOptIn,false,'marketing reset sent false');
    ok(wa.last.key!==afterConflict.last.key,'new content leads to new idempotency key');
    eq(await countConversions(),beforeWhatsApp+1,'WhatsApp success emits its own conversion');
    const eventData = JSON.stringify(await page.evaluate(() => window.dataLayer || []));
    for (const value of ['11900000000', 'teste@example.invalid', 'Teste Sintetico Opticore', leadId]) {
      ok(!eventData.includes(value),'analytics omits fixture data and lead protocol');
    }

    await send({status:503,body:{ok:false,error:'temporarily_unavailable'}},/Não foi possível confirmar o recebimento/,'token-503');
    await guide.locator('details > summary').click();
    await guide.locator('[name=empresa]').fill('Empresa Sintetica');
    await guide.locator('[name=mensagem]').fill('Contexto preservado em falha de rede');
    const resetCount = await page.evaluate(()=>window.__testWidgetResets);
    const offline = await send({type:'network-error'},/Não foi possível confirmar o recebimento/,'token-offline');
    const lostLeadId = randomUUID();
    const lost = await send({type:'persist-then-disconnect',leadId:lostLeadId},/Não foi possível confirmar o recebimento/,'token-lost-response');
    eq(lost.last.key,offline.last.key,'network retry keeps the same key');
    eq(await page.evaluate(()=>window.__testWidgetResets),resetCount+2,'both failed sends require a fresh token');
    eq(await countConversions(),beforeWhatsApp+1,'uncertain requests do not emit conversion');
    eq(await guide.locator('[name=nome]').inputValue(),'Teste Sintetico Opticore','name preserved');
    eq(await guide.locator('[name=telefone]').inputValue(),'11900000000','phone preserved');
    eq(await guide.locator('[name=empresa]').inputValue(),'Empresa Sintetica','company preserved');
    eq(await guide.locator('[name=mensagem]').inputValue(),'Contexto preservado em falha de rede','message preserved');
    eq(await guide.locator('[name=serviceNoticeAcknowledged]').isChecked(),true,'service notice preserved');
    const recovered = await send({type:'deduplicate-persisted'},/Solicitação já recebida anteriormente.*Protocolo:/,'token-recovered');
    eq(recovered.last.key,lost.last.key,'lost response retry keeps the persisted key');
    eq(recovered.last.payload.turnstileToken,'token-recovered','retry sends the renewed token');
    eq(lost.last.payload.turnstileToken,'token-lost-response','original token differs from renewed token');
    assert.deepEqual(recovered.last.payload,{...lost.last.payload,turnstileToken:'token-recovered'},label+': retry only changes the token');
    eq(recovered.feedback.endsWith(lostLeadId),true,'retry recovers the persisted protocol');
    eq(persisted.size,1,'one simulated persistence');
    eq(await countConversions(),beforeWhatsApp+1,'recovered receipt does not duplicate conversion');
    await send({status:201,body:{ok:true,conversionConfirmed:true,leadId:lostLeadId}},/Solicitação recebida com sucesso.*Protocolo:/,'token-after-recovery');
    eq(await countConversions(),beforeWhatsApp+1,'later confirmation of the recovered lead does not emit conversion');

    // Rejecting the browser wait must still allow recovery of a lead the gateway already saved.
    const timeoutLeadId = randomUUID();
    const beforeTimeoutPosts = requests.length;
    const beforeTimeoutResets = await page.evaluate(() => window.__testWidgetResets);
    await nameField.fill('N'.repeat(120));
    await companyField.fill('E'.repeat(120));
    await phoneField.fill(minPhone);
    await messageField.fill('M'.repeat(1200));
    await guide.locator('[name=marketingOptIn]').check();
    await page.clock.install();
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000));
    let releaseLateResponse;
    const release = new Promise(resolve => { releaseLateResponse = resolve; });
    responses.push({type:'persist-then-timeout',leadId:timeoutLeadId,release});
    try {
      await page.evaluate(() => window.__testTurnstile.callback('token-before-timeout'));
      const posted = page.waitForRequest(req => req.url() === ENDPOINT && req.method() === 'POST');
      await guide.evaluate(el => el.requestSubmit());
      await posted;
      eq(await submit.isDisabled(),true,'locked while waiting for the POST');
      await guide.evaluate(el => el.requestSubmit());
      await page.clock.runFor(29_999);
      eq(await submit.isDisabled(),true,'still locked just before 30 seconds');
      eq(requests.length,beforeTimeoutPosts+1,'in-flight duplicate submission blocked');
      eq(persisted.get(requests.at(-1).key),timeoutLeadId,'mock saved the lead before replying');
      await page.clock.runFor(1);
      await page.clock.resume();
      await page.waitForFunction(sel => !document.querySelector(sel + ' button[type=submit]').disabled, formSelector);
      matches(await guide.locator('[data-form-feedback]').textContent(),/Não foi possível confirmar o recebimento/,'timeout feedback');
      eq(await page.evaluate(() => window.__testWidgetResets),beforeTimeoutResets+1,'timeout resets the existing widget');
    } finally {
      releaseLateResponse();
    }

    const timedOut = requests.at(-1);
    eq(await countConversions(),beforeWhatsApp+1,'timeout emits no conversion');
    for (const [field, name] of [[nameField,'nome'],[companyField,'empresa'],[phoneField,'telefone'],[messageField,'mensagem'],[priority,'prioridade']]) {
      eq(await field.inputValue(),timedOut.payload[name],'timeout preserves ' + name);
    }
    eq(await nameField.inputValue(),'N'.repeat(120),'name maximum sent in full');
    eq(await companyField.inputValue(),'E'.repeat(120),'company maximum sent in full');
    eq(await messageField.inputValue(),'M'.repeat(1200),'message maximum sent in full');
    eq(timedOut.payload.telefone,minPhone,'eight-digit formatted phone accepted');
    eq(await noticeField.isChecked(),true,'timeout preserves the privacy acknowledgment');
    eq(await guide.locator('[name=marketingOptIn]').isChecked(),true,'timeout preserves marketing choice');
    eq(requests.length,beforeTimeoutPosts+1,'timeout did not resend automatically');
    await checkNoRequest(/Conclua a verificação antispam/);
    const timeoutRetry = await send({type:'deduplicate-persisted'},/Solicitação já recebida anteriormente.*Protocolo:/,'token-after-timeout');
    eq(timeoutRetry.last.key,timedOut.key,'same data after a timeout uses the original key');
    assert.deepEqual(timeoutRetry.last.payload,{...timedOut.payload,turnstileToken:'token-after-timeout'},label+': timeout retry changes only the token');
    checks++;
    eq(timeoutRetry.feedback.endsWith(timeoutLeadId),true,'manual retry recovers the protocol after timeout');
    eq(persisted.size,2,'one persistence per simulated lead after both recoveries');
    eq(await countConversions(),beforeWhatsApp+1,'neither late confirmation nor deduplication emits a conversion');

    await nameField.fill('Ab');
    await phoneField.fill(maxPhone);
    const phoneBoundary = await send({status:201,body:{ok:true,conversionConfirmed:true,leadId:randomUUID()}},/Solicitação recebida com sucesso/,'token-phone-boundary');
    eq(phoneBoundary.last.payload.nome,'Ab','two-character name accepted');
    eq(phoneBoundary.last.payload.telefone,maxPhone,'phone maximum sent in full');
    await guide.locator('[data-guide-channel="email"]').click();
    await emailField.fill(maxEmail);
    const emailBoundary = await send({status:201,body:{ok:true,conversionConfirmed:true,leadId:randomUUID()}},/Solicitação recebida com sucesso/,'token-email-boundary');
    eq(emailBoundary.last.payload.email,maxEmail,'email maximum sent in full');

    ok(await guide.locator('a[href*="wa.me/"]').isVisible(),'direct WhatsApp alternative retained');
    eq(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),true,'no horizontal overflow');

    eq(responses.length,0,'all planned responses consumed');
    eq(errors.length,0,'no uncaught browser JS errors');
    eq(failures.length,0,'no unexpected HTTP traffic: ' + failures.join(', '));

    const out={id:variant.id,device,status:'PASSOU',checks,requests:requests.length,realBackend:false};
    report.variants.push(out);
    console.log('FORM_BROWSER_INTEGRATION_PASS='+label+' checks='+checks+' mockedPosts='+requests.length);
  }catch(err) {
    report.failures.push(label+': '+err.stack);
    console.error('FORM_BROWSER_INTEGRATION_FAIL='+label+': '+err.message);
    try{
      const dir=path.join(REPORTS,'formularios-browser-evidence');
      await fs.mkdir(dir,{recursive:true});
      await page.screenshot({path:path.join(dir,device+'-'+variant.id+'.png'),fullPage:true});
    }catch{}
  }finally{
    await context.close();
  }
}
const {s,base}=await server();
let browser;
try {
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||chromium.executablePath(),args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const device of ['desktop','mobile']){
    for(const form of FORMS)await one(browser,base,device,form);
  }
}catch(e){report.failures.push('main: '+e.stack);}
finally {
  if(browser)await browser.close();
  await new Promise(resolve=>s.close(resolve));
  await fs.mkdir(REPORTS,{recursive:true});
  await fs.writeFile(path.join(REPORTS,'formularios-browser-integracao.json'),JSON.stringify(report,null,2));
}
console.log('FORM_BROWSER_INTEGRATION_VARIANTS='+report.variants.length);
console.log('FORM_BROWSER_INTEGRATION_FAILURES='+report.failures.length);
if(report.failures.length)process.exitCode=1;
else console.log('FORM_BROWSER_INTEGRATION=PASS');
