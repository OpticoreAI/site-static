// Browser integration test of the actual compiled Astro forms.
// Never calls n8n, Cloudflare Worker or production; all external form traffic is mocked in Playwright.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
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
  page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(() => sessionStorage.setItem('opticore_cookie_dismissed_session','1'));
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js**',async(route)=>{
    await route.fulfill({
      status:200, contentType:'application/javascript',
      body:"window.turnstile={render:function(el,opts){window.__testTurnstile=opts;return 'test-widget';},reset:function(){}};"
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
      requests.push({key:req.headers()['idempotency-key']||'', version:req.headers()['x-opticore-site-version']||'',payload});
      const chosen=responses.shift();
      if(!chosen){failures.push('unexpected POST / missing planned response');await route.fulfill({status:503,headers:{...headers,'content-type':'application/json'},body:'{"ok":false}'});return;}
      if(chosen.type==='network-error') {await route.abort('failed');return;}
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
    const wait=page.waitForResponse(res=>res.url()===ENDPOINT && res.request().method()==='POST',{timeout:10000}).catch(()=>null);
    await page.locator(formSelector+' button[type=submit]').click();
    const got=await wait;
    // Network failure has no HTTP response.
    if(reply.type!=='network-error') ok(got !== null,'mock gateway replied');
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

    const guide = page.locator(formSelector);
    ok(await guide.locator('[data-guide-step="1"]').isVisible(),'first step visible');
    eq(await guide.locator('[data-guide-step="2"]').isVisible(),false,'contact fields hidden initially');
    eq(await guide.locator('[data-guide-next]').isDisabled(),true,'cannot continue without service');
    eq(await guide.locator('[data-guide-value]').count(),7,'all existing service options retained');
    const option=guide.locator('[data-guide-value="Diagnóstico Operacional Completo"]');
    await option.click();
    eq(await option.getAttribute('aria-pressed'),'true','chosen service indicated');
    eq(requests.length,0,'selection never sends lead');
    const screenshotDir=path.join(ROOT,'reports','formularios-browser-evidence');
    await fs.mkdir(screenshotDir,{recursive:true});
    // Component-only evidence: don't allow viewport-fixed chrome to obscure the isolated crop.
    const cropStyle='header, [data-track="whatsapp_float_click"] { visibility: hidden !important; }';
    await guide.screenshot({path:path.join(screenshotDir,device+'-'+variant.id+'-01-escolha.png'),style:cropStyle});
    await guide.locator('[data-guide-next]').click();
    await page.waitForFunction(()=>Boolean(window.__testTurnstile));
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

    const dup=await send({status:200,body:{ok:true,deduplicated:true,conversionConfirmed:false,leadId}},/Solicitação já recebida anteriormente.*Protocolo:/,'token-200');
    eq(dup.last.key,first.last.key,'deduplicate same payload with same key');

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
    await page.locator(formSelector+' [name=telefone]').fill('11900000000');
    eq(await page.locator(formSelector+' [name=telefone]').getAttribute('required'),'', 'phone required on WhatsApp channel');
    const wa=await send({status:201,body:{ok:true,conversionConfirmed:true,leadId:randomUUID()}},/Solicitação recebida com sucesso.*Protocolo:/,'token-whatsapp');
    eq(wa.last.payload.preferredContactChannel,'whatsapp','WhatsApp channel');
    eq(wa.last.payload.privacyVersion,'2026-12-11','WhatsApp payload uses aligned privacy version');
    eq(wa.last.payload.email,'','email optional on WhatsApp');
    eq(wa.last.payload.telefone,'11900000000','phone sent');
    eq(wa.last.payload.marketingOptIn,false,'marketing reset sent false');
    ok(wa.last.key!==afterConflict.last.key,'new content leads to new idempotency key');

    await send({status:503,body:{ok:false,error:'temporarily_unavailable'}},/Não foi possível confirmar o recebimento/,'token-503');
    ok(await guide.locator('a[href*="wa.me/"]').isVisible(),'direct WhatsApp alternative retained');
    eq(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),true,'no horizontal overflow');

    eq(responses.length,0,'all planned responses consumed');
    eq(errors.length,0,'no uncaught browser JS errors');
    eq(failures.length,0,'no unexpected HTTP traffic');

    const out={id:variant.id,device,status:'PASSOU',checks,requests:requests.length,realBackend:false};
    report.variants.push(out);
    console.log('FORM_BROWSER_INTEGRATION_PASS='+label+' checks='+checks+' mockedPosts='+requests.length);
  }catch(err) {
    report.failures.push(label+': '+err.stack);
    console.error('FORM_BROWSER_INTEGRATION_FAIL='+label+': '+err.message);
    try{
      const dir=path.join(ROOT,'reports','formularios-browser-evidence');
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
  await fs.mkdir(path.join(ROOT,'reports'),{recursive:true});
  await fs.writeFile(path.join(ROOT,'reports','formularios-browser-integracao.json'),JSON.stringify(report,null,2));
}
console.log('FORM_BROWSER_INTEGRATION_VARIANTS='+report.variants.length);
console.log('FORM_BROWSER_INTEGRATION_FAILURES='+report.failures.length);
if(report.failures.length)process.exitCode=1;
else console.log('FORM_BROWSER_INTEGRATION=PASS');
