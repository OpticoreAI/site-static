// Read-only preflight. Deliberately makes NO POST and collects NO personal data.
import { writeFile, mkdir } from 'node:fs/promises';
const endpoint = 'https://www.opticoreai.com.br/api/site-leads';
const cases = [
 { name:'get-worker-route', method:'GET', headers:{'Accept':'application/json'} },
 { name:'preflight-official-host', method:'OPTIONS', headers:{'Origin':'https://www.opticoreai.com.br','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type,idempotency-key,x-opticore-site-version'} },
 { name:'preflight-external-preview', method:'OPTIONS', headers:{'Origin':'https://opticoreai.github.io','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type,idempotency-key,x-opticore-site-version'} }
];
const records=[];
for (const item of cases) {
 const started=Date.now();
 const row={ name:item.name, method:item.method, scope:'read-only', payloadSent:false };
 try {
   const response=await fetch(endpoint,{method:item.method,headers:item.headers,redirect:'manual',signal:AbortSignal.timeout(15000)});
   row.status=response.status;
   row.elapsedMs=Date.now()-started;
   row.corsAllowOrigin=response.headers.get('access-control-allow-origin')||null;
   row.corsAllowMethods=response.headers.get('access-control-allow-methods')||null;
   row.corsAllowHeaders=response.headers.get('access-control-allow-headers')||null;
   row.cacheControl=response.headers.get('cache-control')||null;
   row.redirected=response.status>=300 && response.status<400;
   if (row.redirected) {
     const location=response.headers.get('location')||'';
     row.redirectHost=location ? new URL(location,endpoint).host : null;
   }
   row.reachable=true;
 } catch (error) {
   row.reachable=false;
   row.error=error?.name||'network_error';
 }
 records.push(row);
 console.log('EDGE_PREFLIGHT '+JSON.stringify(row));
}
const out={checkedAt:new Date().toISOString(),endpointHost:'www.opticoreai.com.br',readOnly:true,performedPosts:0,results:records,notes:[
 'This probe cannot determine the current Cloudflare Worker mode, trusted source IP, or n8n status.',
 'Browser Turnstile solving, POST lead storage, SMTP notification and deduplication were intentionally NOT tested.',
 'Do not allowlist GitHub Actions IP ranges or switch Worker to live to make this test pass.'
]};
await mkdir('reports',{recursive:true});
await writeFile('reports/worker-edge-readonly-preflight.json',JSON.stringify(out,null,2));
if(records.some(x=>!x.reachable)) {console.error('EDGE_PREFLIGHT_INCOMPLETE=NETWORK_ERROR');process.exitCode=1;}
else console.log('EDGE_PREFLIGHT_READONLY_COMPLETE=PASS posts=0');
