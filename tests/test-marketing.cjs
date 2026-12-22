const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const source = fs.readFileSync(process.argv[2], 'utf8').split('<script>')[1].split('</script>')[0];
const script = new vm.Script(stripTypeScriptTypes(source));
const leadId = '00000000-0000-4000-8000-000000000001';
async function checkForm(id) {
  const elem = (value='') => ({ value, checked:false, required:false, disabled:true, textContent:'', addEventListener(n,fn){this["on"+n]=fn;}, removeAttribute(){this.disabled=false;} });
  const fields = Object.fromEntries(['nome','empresa','email','telefone','prioridade','mensagem','website_hp','serviceNoticeAcknowledged','marketingOptIn','preferredContactChannel','lead_source','page_path','utm_source','utm_medium','utm_campaign'].map(k => [k,elem()]));
  fields.nome.value='Teste sintetico'; fields.email.value='teste@example.invalid'; fields.prioridade.value='Diagnóstico Operacional Completo'; fields.preferredContactChannel.value='email';
  fields.prioridade.options = [{ value: fields.prioridade.value, disabled: false }];
  const submit=elem(), feedback=elem(), widget=elem(), emailLabel=elem(), phoneLabel=elem();
  const callbacks={};
  let consent=false, opts, nextResponse={status:503,body:{ok:false}}, requests=[];
  const form={id,dataset:{webhookUrl:'https://example.invalid/mock',turnstileSitekey:'mock',privacyVersion:'2026-08-27',leadSource:'test'},querySelector(s){ if(s==='[data-form-feedback]')return feedback;if(s==='[data-turnstile-container]')return widget;if(s.startsWith('button'))return submit;if(s==='[data-contact-required="email"]')return emailLabel;if(s==='[data-contact-required="whatsapp"]')return phoneLabel;const n=s.match(/name="([^"]+)"/);return n?fields[n[1]]||null:null;},addEventListener(n,f){callbacks[n]=f;}};
  const win={location:{search:'?utm_source=mock_campaign',pathname:'/test'},__opticoreConsent:{hasConsent:()=>consent},turnstile:{render(el,o){opts=o;return 'mock-widget';},reset(){}}};
  const sandbox={window:win,document:{querySelectorAll:()=>[form]},URLSearchParams,crypto:{randomUUID},fetch:async(url,req)=>{assert.equal(url,'https://example.invalid/mock');requests.push({key:req.headers['Idempotency-Key'],payload:JSON.parse(req.body)});return {status:nextResponse.status,ok:nextResponse.status>=200&&nextResponse.status<300,json:async()=>nextResponse.body};}};
  Object.assign(win, { setTimeout, clearTimeout });
  script.runInNewContext({ ...sandbox, AbortController });
  const send=async()=>callbacks.submit({preventDefault(){},currentTarget:form});
  callbacks.focusin(); assert.equal(win.dataLayer,undefined);
  opts.callback('test-token'); await send(); assert.equal(requests.length,0,'unchecked notice');
  const notice=fields.serviceNoticeAcknowledged;delete fields.serviceNoticeAcknowledged;await send();assert.equal(requests.length,0,'missing notice');fields.serviceNoticeAcknowledged=notice;notice.checked=true;
  await send(); assert.equal(requests.length,1);assert.equal(requests[0].payload.marketingOptIn,false);assert.equal(requests[0].payload.serviceNoticeAcknowledged,true);assert.equal(requests[0].payload.telefone,'');assert.equal(requests[0].payload.preferredContactChannel,'email');assert.equal(requests[0].payload.utm_source,'');assert.match(feedback.textContent,/confirmar o recebimento/);
  consent=true;nextResponse={status:201,body:{ok:true,conversionConfirmed:true,leadId}};opts.callback('test-token-2');await send();assert.equal(requests.length,2);assert.equal(requests[1].key,requests[0].key);assert.match(feedback.textContent,new RegExp(leadId));assert.equal(win.dataLayer.length,1);assert.ok(!JSON.stringify(win.dataLayer).includes(leadId));assert.ok(!JSON.stringify(win.dataLayer).includes('teste@example.invalid'));
  nextResponse={status:200,body:{ok:true,deduplicated:true,conversionConfirmed:false,leadId}};opts.callback('test-token-3');await send();assert.equal(requests[2].key,requests[0].key);assert.equal(win.dataLayer.length,1);
  fields.preferredContactChannel.value='whatsapp';fields.email.value='';fields.telefone.value='11900000000';opts.callback('test-token-4');nextResponse={status:201,body:{ok:true,conversionConfirmed:true,leadId}};await send();assert.equal(requests[3].payload.preferredContactChannel,'whatsapp');assert.equal(requests[3].payload.email,'');assert.notEqual(requests[3].key,requests[0].key);
  fields.marketingOptIn.checked = true;
  opts.callback('marketing-test');
  await send();
  assert.equal(requests.at(-1).payload.marketingOptIn,true);

  fields.preferredContactChannel.value='email';
  fields.preferredContactChannel.onchange();
  assert.equal(fields.marketingOptIn.checked,false);
  fields.email.value='teste@example.invalid';
  fields.telefone.value='';
  opts.callback('marketing-test-2');
  await send();
  assert.equal(requests.at(-1).payload.marketingOptIn,false);

  return id;
}
(async()=>{for(const id of ['form-home-diagnostico','form-contato-principal','form-diagnostico-operacional']){await checkForm(id);console.log('PASSOU mock JS:',id);}console.log('No production requests. Not a browser or Astro build test.');})().catch(e=>{console.error(e);process.exit(1);});

