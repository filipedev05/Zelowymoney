import http from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
const today=new Date().toISOString().slice(0,10);
const fixtures=[
 {id:'ddaa0000-0000-4000-8000-000000000001',description:'Receita exemplo',type:'income',amount:100000,category:'Salário',date:today,payment_status:'settled',settled_date:null,settled_amount:null},
 {id:'ddaa0000-0000-4000-8000-000000000002',description:'Conta exemplo',type:'expense',amount:70000,category:'Outros',date:today,payment_status:'pending',settled_date:null,settled_amount:null}
];
async function mockFetch(input,options={}){
 const url=String(input),body=options.body?JSON.parse(options.body):null;
 const reply=value=>new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
 if(!url.startsWith('https://example.supabase.co/'))throw Error('Rede inesperada no teste');
 if(url.includes('grant_type=password'))return reply({access_token:'fake',refresh_token:'fake-refresh',expires_in:3600,user:{id:'ddaa0000-0000-4000-8000-000000000003',email:'teste@example.com'}});
 if(url.includes('/rpc/generate_recurring_expenses'))return reply({generated:0,remaining:false});
 if(url.includes('/recurring_expenses?')||url.includes('/goals?'))return reply([]);
 if(url.includes('/rpc/set_entry_payment')){
  const row=window.__entries.find(e=>e.id===body.p_id);
  Object.assign(row,{payment_status:body.p_status,settled_date:body.p_status==='pending'?null:body.p_date,settled_amount:body.p_status==='pending'?null:body.p_amount});
  return reply([row]);
 }
 if(url.includes('/entries?'))return reply(window.__entries);
 if(url.endsWith('/entries')&&options.method==='POST'){window.__entries.push(...body);return reply(body);}
 throw Error('Endpoint inesperado: '+url);
}
const allowed=['pwa.js','sw.js','offline.html','manifest.webmanifest','index.html','app.js','cloud.js','config.js','finance.js','payments.js','goals.js','recurring.js','installments.js','backup.js','login-limit.js','style.css','assets/zm-mark.png'];
let serverOffline=false,privateWrites=0;
const server=http.createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 if(serverOffline){req.socket.destroy();return;}
 if(pathname==='/Zelowymoney/rest/v1/private-sentinel'){
  if(req.method==='POST')privateWrites++;
  res.writeHead(200,{'Content-Type':'application/json'});res.end('{"private":"dados-ficticios-nao-cachear"}');return;
 }
 const path=pathname.startsWith('/Zelowymoney/')?(pathname.slice('/Zelowymoney/'.length)||'index.html'):'not-allowed';
 if(!allowed.includes(path)){res.writeHead(404);res.end();return;}
 try{
  const data=path==='config.js'?"export const supabaseConfig={url:'https://example.supabase.co',publishableKey:'sb_publishable_test',authRedirectUrl:'https://example.com/'};":await readFile(new URL('../'+path,import.meta.url));
  res.writeHead(200,{'Content-Type':path.endsWith('.webmanifest')?'application/manifest+json':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'text/html'});res.end(data);
 }catch{res.writeHead(500);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const profile=await mkdtemp(join(tmpdir(),'zelowy-browser-'));
let chromeErrors='';
const chrome=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--remote-debugging-port=9334','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
chrome.stderr.on('data',data=>{chromeErrors=(chromeErrors+data.toString()).slice(-4000)});
chrome.on('error',error=>{chromeErrors+=error.message});
let ws;
try{
 let targets;
 for(let i=0;i<300;i++){try{targets=await(await fetch('http://127.0.0.1:9334/json')).json();if(targets.length)break;}catch{}await delay(100);}
 assert.ok(targets?.length,'Chrome não iniciou: '+chromeErrors);
 ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 let sequence=0;const pending=new Map(),errors=[];
 ws.addEventListener('message',event=>{
  const data=JSON.parse(event.data);
  if(data.id){const promise=pending.get(data.id);if(promise){pending.delete(data.id);data.error?promise.reject(Error(JSON.stringify(data.error))):promise.resolve(data.result);}}
  if(data.method==='Runtime.exceptionThrown')errors.push(JSON.stringify(data.params.exceptionDetails));
 });
 function send(method,params={}){
  return new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 }
 async function evaluate(expression){
  const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
 }
 async function waitFor(expression){
  for(let i=0;i<150;i++){if(await evaluate(expression))return;await delay(100);}
  throw Error('Timeout: '+expression+'\n'+errors.join('\n')+'\n'+await evaluate("JSON.stringify({auth:document.querySelector('#auth-message')?.textContent,cloud:document.querySelector('#cloud-status')?.textContent})"));
 }
 await send('Page.enable');await send('Runtime.enable');
 await send('Page.addScriptToEvaluateOnNewDocument',{source:'window.__nativeFetch=window.fetch.bind(window);window.__entries='+JSON.stringify(fixtures)+';window.confirm=()=>true;window.fetch='+mockFetch.toString()+';'});
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await send('Emulation.setTouchEmulationEnabled',{enabled:true});
 await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/Zelowymoney/'});
 await waitFor("typeof document.querySelector('#auth-form')?.onsubmit==='function' && !document.querySelector('#email').disabled");
 await evaluate("document.querySelector('#email').value='teste@example.com';document.querySelector('#password').value='password123';document.querySelector('#auth-form').requestSubmit()");
 await waitFor("!document.querySelector('#dashboard').hidden && !document.querySelector('#reload').disabled");
 assert.ok((await evaluate("document.querySelector('#balance').textContent")).includes('1.000,00'));
 assert.ok((await evaluate("document.querySelector('#forecast').textContent")).includes('300,00'));
 await evaluate("[...document.querySelectorAll('.settle-entry')].find(b=>b.textContent==='Marcar paga').click()");
 await waitFor("document.querySelector('#settlement-dialog').open");
 await evaluate("document.querySelector('#settlement-amount').value='650,00';document.querySelector('#settlement-form').requestSubmit()");
 await waitFor("!document.querySelector('#settlement-dialog').open && !document.querySelector('#reload').disabled");
 assert.ok((await evaluate("document.querySelector('#balance').textContent")).includes('350,00'));
 assert.ok((await evaluate("document.querySelector('#forecast').textContent")).includes('350,00'));
 assert.equal(await evaluate("window.__entries.length"),2);
 assert.equal(await evaluate("window.__entries[1].amount"),70000);
 assert.equal(await evaluate("window.__entries[1].settled_amount"),65000);
 await evaluate("[...document.querySelectorAll('.settle-entry')].find(b=>b.textContent==='Desfazer pagamento').click()");
 await waitFor("!document.querySelector('#reload').disabled && window.__entries[1].payment_status==='pending'");
 assert.ok((await evaluate("document.querySelector('#balance').textContent")).includes('1.000,00'));
 assert.ok((await evaluate("document.querySelector('#forecast').textContent")).includes('300,00'));
 await evaluate("(()=>{const f=document.querySelector('#entry-form');f.elements.description.value='Despesa imediata';f.elements.amount.value='210,00';f.elements.payment_status.value='settled';f.elements.payment_status.dispatchEvent(new Event('change'));f.requestSubmit()})()");
 await waitFor("window.__entries.length===3 && !document.querySelector('#reload').disabled");
 assert.ok((await evaluate("document.querySelector('#balance').textContent")).includes('790,00'));
 assert.ok((await evaluate("document.querySelector('#forecast').textContent")).includes('90,00'));
 await evaluate("document.querySelector('#account-status-filter').value='pending';document.querySelector('#account-status-filter').dispatchEvent(new Event('change'))");
 assert.equal(await evaluate("document.querySelectorAll('#entries .transaction').length"),1);
 await evaluate("(()=>{const f=document.querySelector('#entry-form');f.elements.payment.value='credit';f.elements.payment.dispatchEvent(new Event('change'))})()");
 assert.equal(await evaluate("document.querySelector('#entry-form').elements.payment_status.disabled"),true);
 assert.equal(await evaluate("document.querySelector('#entry-form').elements.payment_status.value"),'pending');

 // Volta ao resumo antes de medir telas e alvos de toque.
 await evaluate("document.querySelector('#cancel-edit').hidden=true;document.querySelector('#entry-form').elements.payment.value='single';document.querySelector('#entry-form').elements.payment.dispatchEvent(new Event('change'))");
 await waitFor("navigator.serviceWorker.controller!==null");
 const scope=await evaluate("(async()=>new URL((await navigator.serviceWorker.ready).scope).pathname)()");
 assert.equal(scope,'/Zelowymoney/');
 for(const width of [320,360,390,430,768,1024]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<768});
  await delay(100);
  const layout=await evaluate("(()=>{const bad=[...document.querySelectorAll('input,select')].filter(e=>e.getBoundingClientRect().width>0&&parseFloat(getComputedStyle(e).fontSize)<16).map(e=>e.id||e.name);return {width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,bad}})()");
  assert.ok(layout.scroll<=layout.width+1,'Overflow horizontal em '+width+': '+JSON.stringify(layout));
  assert.deepEqual(layout.bad,[],'Campos pequenos em '+width);
 }
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 assert.equal(await evaluate("getComputedStyle(document.querySelector('#mobile-nav')).display"),'grid');
 assert.equal(await evaluate("[...document.querySelectorAll('#mobile-nav a')].every(a=>a.getBoundingClientRect().height>=44)"),true);
 await evaluate("document.querySelector('#mobile-nav a[href=\"#goals-section\"]').click()");
 await delay(300);
 assert.equal(await evaluate("document.activeElement.id"),'goals-title');
 await evaluate("document.querySelector('#install-help-open').click()");
 assert.equal(await evaluate("document.querySelector('#install-help').open"),true);
 await evaluate("document.querySelector('#install-help').close()");
 // Gera os ícones em resoluções próprias a partir da marca existente.
 const icons=await evaluate("(async()=>{const image=new Image();image.src='./assets/zm-mark.png';await image.decode();return [192,512].map(size=>{const c=document.createElement('canvas');c.width=c.height=size;const ctx=c.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,size,size);ctx.drawImage(image,0,0,size,size);return {size,data:c.toDataURL('image/png').split(',')[1]}})})()");
 for(const icon of icons)console.log('PWA_ICON_'+icon.size+':'+icon.data);
 const masked=await evaluate("(async()=>{const i=new Image();i.src='./assets/zm-mark.png';await i.decode();const c=document.createElement('canvas');c.width=c.height=512;const ctx=c.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,512,512);ctx.drawImage(i,76,76,360,360);return c.toDataURL('image/png').split(',')[1]})()");
 console.log('PWA_ICON_MASKABLE:'+masked);
 // Requisições privadas não entram no cache, nem há fila de escrita offline.
 await evaluate("window.__nativeFetch('./rest/v1/private-sentinel').then(r=>r.json())");
 const cacheUrls=await evaluate("(async()=>{const result=[];for(const name of await caches.keys())for(const req of await(await caches.open(name)).keys())result.push(req.url);return result})()");
 assert.ok(cacheUrls.length>0);
 assert.ok(cacheUrls.every(url=>!url.includes('supabase.co')&&!url.includes('/rest/')&&!url.endsWith('/index.html')&&!url.endsWith('/Zelowymoney/')));
 serverOffline=true;
 await send('Network.enable');
 await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 await waitFor("navigator.onLine===false && !document.querySelector('#connection-notice').hidden");
 assert.equal(await evaluate("window.__nativeFetch('./rest/v1/private-sentinel',{method:'POST',body:'teste'}).then(()=>false).catch(()=>true)"),true);
 assert.equal(privateWrites,0);
 await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/Zelowymoney/'});
 await waitFor("document.querySelector('h1')?.textContent==='Você está sem conexão'");
 assert.equal(await evaluate("document.body.textContent.includes('Conta exemplo')"),false);
 assert.equal(await evaluate("document.querySelector('#dashboard')===null"),true);
 serverOffline=false;
 await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
 await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/Zelowymoney/'});
 await waitFor("typeof document.querySelector('#auth-form')?.onsubmit==='function' && !document.querySelector('#email').disabled");
 assert.equal(await evaluate("document.querySelector('#dashboard').hidden"),true);
 assert.deepEqual(errors,[]);
 console.log('OK: telas 320–1024px, navegação, alvos de toque, formulários, instalação, escopo GitHub Pages, cache público e retorno offline sem dados financeiros.');
}finally{
 if(ws)ws.close();
 chrome.kill('SIGKILL');
 server.closeAllConnections();
 server.closeAllConnections();
 await new Promise(resolve=>server.close(resolve));
 await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});
}
