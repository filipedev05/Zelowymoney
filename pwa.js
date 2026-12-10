let installPrompt=null,registration=null,reloadForUpdate=false;
const installButton=document.getElementById('install-app');
const installed=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
function refreshInstallButton(){installButton.hidden=installed();}
function openInstallHelp(){document.getElementById('install-help').showModal();}
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;refreshInstallButton();});
window.addEventListener('appinstalled',()=>{installPrompt=null;installButton.hidden=true;});
installButton.addEventListener('click',async()=>{
  if(!installPrompt){openInstallHelp();return;}
  const prompt=installPrompt;installPrompt=null;
  try{await prompt.prompt();await prompt.userChoice;}catch{openInstallHelp();}
  refreshInstallButton();
});
document.getElementById('install-help-open').addEventListener('click',openInstallHelp);
refreshInstallButton();
// Um link de autenticação pode reutilizar a janela do aplicativo instalado.
window.addEventListener('hashchange',()=>{
  const params=new URLSearchParams(location.hash.slice(1));
  if(params.has('access_token')||params.has('error'))location.reload();
});
function connectionState(){document.getElementById('connection-notice').hidden=navigator.onLine;}
window.addEventListener('online',connectionState);window.addEventListener('offline',connectionState);connectionState();
const nav=document.getElementById('mobile-nav');
const navLinks=[...nav.querySelectorAll('a')];
function selectNav(link){for(const item of navLinks){if(item===link)item.setAttribute('aria-current','location');else item.removeAttribute('aria-current');}}
for(const link of navLinks){
  link.addEventListener('click',event=>{
    const target=document.querySelector(link.getAttribute('href'));if(!target)return;
    event.preventDefault();selectNav(link);
    target.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
    const heading=target.querySelector('h1,h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
  });
}
if('IntersectionObserver' in window){
  const observer=new IntersectionObserver(items=>{
    const visible=items.filter(item=>item.isIntersecting).sort((a,b)=>a.boundingClientRect.top-b.boundingClientRect.top);
    if(visible.length){const link=navLinks.find(a=>a.hash==='#'+visible[0].target.id);if(link)selectNav(link);}
  },{rootMargin:'-10% 0px -55% 0px',threshold:0});
  for(const link of navLinks){const target=document.querySelector(link.hash);if(target)observer.observe(target);}
}
function keyboardState(){
  const active=document.activeElement;
  const editing=active&&['INPUT','SELECT','TEXTAREA'].includes(active.tagName);
  nav.classList.toggle('keyboard-open',Boolean(editing&&window.visualViewport&&window.innerHeight-window.visualViewport.height>150));
}
window.visualViewport?.addEventListener('resize',keyboardState);
document.addEventListener('focusout',keyboardState);
document.getElementById('update-app').addEventListener('click',()=>{
  if(registration?.waiting&&confirm('Salve suas alterações antes de atualizar. Recarregar a plataforma agora?')){
    reloadForUpdate=true;registration.waiting.postMessage({type:'ACTIVATE_UPDATE'});
  }
});
if('serviceWorker' in navigator&&window.isSecureContext){
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(reloadForUpdate)location.reload();});
  window.addEventListener('load',async()=>{
    try{
      registration=await navigator.serviceWorker.register(new URL('sw.js',import.meta.url),{scope:new URL('./',import.meta.url).pathname,updateViaCache:'none'});
      const showUpdate=()=>{document.getElementById('app-update').hidden=!registration.waiting;};
      showUpdate();
      registration.addEventListener('updatefound',()=>{
        registration.installing?.addEventListener('statechange',showUpdate);
      });
    }catch{
      // A plataforma continua online mesmo se o navegador impedir a instalação.
      installPrompt=null;
    }
  });
}
