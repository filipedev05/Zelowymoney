import {fileURLToPath} from 'node:url';
import http from 'node:http';
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
const out=join(process.cwd(),'animation-output'),frames=join(out,'frames');
await mkdir(frames,{recursive:true});
const html=await readFile(new URL('./index.html',import.meta.url));
const soundtrack=fileURLToPath(new URL('./audio.m4a',import.meta.url));
const audio=await readFile(soundtrack);
const server=http.createServer((req,res)=>{
 const isAudio=req.url==='/audio.m4a';
 res.writeHead(200,{'Content-Type':isAudio?'audio/mp4':'text/html; charset=utf-8'});
 res.end(isAudio?audio:html);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const profile=await mkdtemp(join(tmpdir(),'zelowy-animation-'));
const chrome=spawn(process.env.CHROME_BIN || 'google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--remote-debugging-port=9345','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
let chromeErrors='',ws;
chrome.stderr.on('data',d=>{chromeErrors=(chromeErrors+d).slice(-3000)});
try{
 let targets;
 for(let i=0;i<300;i++){try{targets=await(await fetch('http://127.0.0.1:9345/json')).json();if(targets?.some(t=>t.type==='page'))break}catch{}await delay(100)}
 assert.ok(targets?.length,'Chrome indisponível: '+chromeErrors);
 ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
 let counter=0;const pending=new Map(),errors=[];
 ws.addEventListener('message',event=>{
  const data=JSON.parse(event.data);
  if(data.id){const task=pending.get(data.id);if(task){pending.delete(data.id);data.error?task.reject(Error(JSON.stringify(data.error))):task.resolve(data.result)}}
  if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails);
 });
 function send(method,params={}){return new Promise((resolve,reject)=>{const id=++counter;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))})}
 async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,userGesture:true,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value}
 await send('Page.enable');await send('Runtime.enable');
 await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/'});
 for(let i=0;i<200;i++){if(await evaluate("typeof window.drawFrame==='function'"))break;await delay(100)}
 await evaluate('window.stopPreview();document.fonts.ready');
 assert.equal(await evaluate('window.DURATION'),60);
 await evaluate('document.getElementById("sound").play()');
 await evaluate('window.stopPreview()');
 assert.ok(Math.abs(await evaluate('document.getElementById("sound").duration')-60)<0.05,'O áudio deve durar 60 segundos');
 const fps=30,duration=60;
 for(let i=0;i<fps*duration;i++){
  const png=await evaluate('window.drawFrame('+i/fps+');document.getElementById("film").toDataURL("image/png").split(",")[1]');
  await writeFile(join(frames,String(i).padStart(5,'0')+'.png'),Buffer.from(png,'base64'));
  if(i%120===0)console.log('Frames: '+i+'/'+fps*duration);
 }
 assert.deepEqual(errors,[]);
 const sheet=await evaluate("(()=>{const sheet=document.createElement('canvas');sheet.width=864;sheet.height=818;const s=sheet.getContext('2d');s.fillStyle='#042a21';s.fillRect(0,0,864,818);[3.5,11,20.5,30,40,50,57].forEach((t,i)=>{drawFrame(t);const x=(i%4)*216,y=Math.floor(i/4)*409;s.drawImage(document.getElementById('film'),x,y,216,384);s.fillStyle='#fff';s.font='15px Arial';s.fillText((i+1)+' · '+t+'s',x+12,y+404)});return sheet.toDataURL('image/png').split(',')[1]})()");
 await writeFile(join(out,'storyboard.png'),Buffer.from(sheet,'base64'));
 const cover=await evaluate('drawFrame(11);document.getElementById("film").toDataURL("image/png").split(",")[1]');
 await writeFile(join(out,'capa.png'),Buffer.from(cover,'base64'));
 async function run(command,args){
  const child=spawn(command,args,{stdio:['ignore','inherit','inherit']});
  await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error(command+' retornou '+code)))});
 }
 await run('ffmpeg',['-y','-hide_banner','-loglevel','warning','-framerate',String(fps),'-i',join(frames,'%05d.png'),'-i',soundtrack,'-c:v','libx264','-preset','medium','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart','-r',String(fps),'-c:a','copy','-t',String(duration),join(out,'zelowy-money-apresentacao.mp4')]);
 await writeFile(join(out,'leia-me.txt'),'Zelowy Money — apresentação animada\n60 segundos · 1080 x 1920 · 30 fps · MP4 H.264 · Áudio AAC estéreo\nExemplos ilustrativos. Assinaturas e teste grátis não são anunciados.\nAbra o MP4 para assistir ou publicar no Instagram.\n');
 await writeFile(join(out,'animacao-editavel.html'),html.toString().replace('src="audio.m4a"', 'src="data:audio/mp4;base64,'+audio.toString('base64')+'"'));
 await writeFile(join(out,'roteiro-narracao.txt'),"ROTEIRO DE NARRAÇÃO — 60 SEGUNDOS\nNarração masculina em português brasileiro e trilha instrumental original.\n\n00–07: Chega ao fim do mês sem saber para onde foi o seu dinheiro?\n07–15: Conheça a Zelowy Money, uma plataforma para organizar suas finanças de um jeito simples.\n15–26: Registre receitas e despesas, acompanhe contas a pagar e a receber, e confira o que já foi pago.\n26–34: Com gráficos por categoria, entenda seus hábitos e planeje os próximos passos.\n34–46: Defina metas, acompanhe limites de gastos e organize compras parceladas, com ou sem juros. Programe também suas despesas recorrentes.\n46–54: No celular ou no computador, seu controle financeiro fica sempre por perto.\n54–60: Zelowy Money. Seu dinheiro, seu controle.\n");
 await rm(frames,{recursive:true});
 console.log('RENDER_OK 1080x1920 60s 30fps AAC');
}finally{
 if(ws)ws.close();chrome.kill('SIGKILL');server.closeAllConnections();
 await new Promise(resolve=>server.close(resolve));
 await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});
}
