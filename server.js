import http from 'node:http';
import {readFile} from 'node:fs/promises';
const files = {'/offline.js':'offline.js','/assets/pwa-192.png':'assets/pwa-192.png','/assets/pwa-512.png':'assets/pwa-512.png','/assets/pwa-maskable-512.png':'assets/pwa-maskable-512.png',"/pwa.js":"pwa.js","/sw.js":"sw.js","/manifest.webmanifest":"manifest.webmanifest","/offline.html":"offline.html",'/payments.js':'payments.js','/recurring.js':'recurring.js','/backup.js':'backup.js','/installments.js':'installments.js','/assets/zm-mark.png':'assets/zm-mark.png','/goals.js':'goals.js','/login-limit.js':'login-limit.js','/':'index.html','/index.html':'index.html','/app.js':'app.js','/finance.js':'finance.js','/style.css':'style.css','/cloud.js':'cloud.js','/config.js':'config.js'};
const types = {webmanifest:'application/manifest+json; charset=utf-8',png:'image/png',html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'};
const server = http.createServer(async (req,res) => {
  const file = files[new URL(req.url,'http://localhost').pathname];
  if (!file || !['GET','HEAD'].includes(req.method)) {res.writeHead(404); res.end('Não encontrado'); return;}
  try {
    const data = await readFile(new URL(file,import.meta.url));
    res.writeHead(200,{'Content-Type':types[file.split('.').pop()],'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache','Content-Security-Policy':"default-src 'self'; connect-src 'self' https://*.supabase.co; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"});
    res.end(req.method==='HEAD'?undefined:data);
  } catch {res.writeHead(500);res.end('Erro ao carregar arquivo');}
});
server.listen(Number(process.env.PORT || 3000),'0.0.0.0',()=>console.log(`Zelowy Money iniciada na porta ${server.address().port}`));
