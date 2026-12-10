import {isSettled,effectiveDate,effectiveAmount,realizedEntries,paymentSummary,paymentLabel,filterAccounts} from './payments.js';
import {validateRecurring, recurringDate, recurringState} from './recurring.js';
import {validateBackup, encryptBackup, decryptBackup} from './backup.js';
import {calculateInstallments, buildCreditEntries} from './installments.js';
import {categories, entryCategories, validateEntry, summarize, parseAmount, categoryTotals, monthlyEvolution} from './finance.js';
const $ = id => document.getElementById(id);
import {validateGoal, goalProgress, spendingAlerts} from './goals.js';
import {createCloud} from './cloud.js';
import {supabaseConfig} from './config.js';
import {createLoginLimit} from './login-limit.js';
let limitStorage;
try { limitStorage = localStorage; } catch { limitStorage = null; }
const loginLimit = createLoginLimit(limitStorage);
function updateLoginLimit() {
  const state = loginLimit.status();
  $('login-submit').disabled = busy || state.blocked;
  $('login-limit-message').textContent = state.blocked ? `Três tentativas incorretas. Tente novamente em ${Math.ceil(state.remaining / 60000)} minuto(s) ou use “Esqueci a senha”.` : state.attempts ? `E-mail ou senha incorretos. Restam ${3-state.attempts} tentativa(s).` : '';
}

let cloud;
let busy = false;
let ready = false;
let entries = [];
let goals = [];
let goalsReady = false;
let recurringRules=[];
let recurringReady=false;
let editingRecurringId=null;
let pendingRecurringId=null;
let editingGoalId = null;
let editingId = null;
let editingPurchaseId = null;
let pendingPurchaseId = null;
let chartType = 'expense';
let settlingEntryId=null;
let pendingEntryId=null;
function paymentToday(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
const money = value => (value / 100).toLocaleString('pt-BR', {style:'currency', currency:'BRL'});
const today = new Date();
const localDate = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
$('month').value = localDate.slice(0,7);
$('entry-form').elements.date.value = localDate;
function updateCategoryOptions(currentCategory = '') {
  const select = $('category');
  const previous = select.value;
  select.replaceChildren(...entryCategories($('entry-form').elements.type.value, currentCategory).map(c => new Option(c,c)));
  if ([...select.options].some(option => option.value === previous)) select.value = previous;
  if (currentCategory) select.value = currentCategory;
}
$('entry-form').elements.type.onchange = () => { updateCategoryOptions(); syncCreditForm(); };
updateCategoryOptions();
function notify(text) { $('message').textContent = text; }
function load(data) {
  if (!Array.isArray(data) || data.length > 10000) throw new Error('Backup inválido (limite de 10.000 registros).');
  const ids = new Set();
  return data.map(e => {
    if (!e || typeof e.id !== 'string' || ids.has(e.id)) throw new Error('Backup com identificadores inválidos.');
    ids.add(e.id);
    const v = validateEntry(e);
    return v;
  });
}
function cloudMessage(text) { $('cloud-status').textContent = text; }
function authMessage(text) { $('auth-message').textContent = text; }
function showAuthScreen(screen, focus = true) {
  $('login-screen').hidden = screen !== 'login';
  $('signup-screen').hidden = screen !== 'signup';
  $('password-form').hidden = screen !== 'recovery';
  $('recover-screen').hidden = screen !== 'recover';
  $('resend-screen').hidden = screen !== 'resend';
  $('password').value = '';
  $('signup-password').value = '';
  $('new-password').value = '';
  $('confirm-new-password').value = '';
  authMessage('');
  cloudMessage('');
  if (focus) $(screen === 'resend' ? 'resend-email' : screen === 'signup' ? 'signup-email' : screen === 'recovery' ? 'new-password' : screen === 'recover' ? 'recover-email' : 'email').focus();
}
$('show-signup').onclick = () => showAuthScreen('signup');
$('show-login').onclick = () => showAuthScreen('login');
function clearBackupPasswords() {
  for(const id of ['backup-password','backup-password-confirm','restore-password'])$(id).value='';
}
function showAccount() {
  const logged = Boolean(cloud?.user);
  if(!logged){$('settlement-dialog').close();settlingEntryId=null;recurringRules=[];recurringReady=false;resetRecurringForm();$('recurring-status').textContent='';clearBackupPasswords();$('restore-file').value='';$('backup-status').textContent='';}
  $('auth-panel').hidden = logged;
  $('dashboard').hidden = !logged;
  $('mobile-nav').hidden=!logged;
  $('account').hidden = !logged;
  $('user-email').textContent = cloud?.user?.email || '';
}
async function refresh() {
  ready = false;
  cloudMessage('Carregando registros…');
  await refreshRecurring();
  const next = await cloud.list();
  entries = next.map(validateEntry);
  ready = true;
  render();
  cloudMessage('Registros atualizados. Alterações são salvas na sua conta online.');
  await refreshGoals();
}
async function action(task) {
  if (busy) return;
  busy = true;
  notify('');
  const controls = [...document.querySelectorAll('button, input, select')];
  controls.forEach(c => c.disabled = true);
  try { await task(); }
  catch (error) {
    cloudMessage(error.message);
    notify(error.message);
    authMessage(error.message);
    if (!cloud?.user) { resetGoalForm(); goals=[]; goalsReady=false; $('goals-status').textContent=''; resetEntryForm(); entries = []; ready = false; render(); showAccount(); }
  } finally { busy = false; controls.forEach(c => c.disabled = false); updateLoginLimit(); updateEmailWait(); syncRecurringForm(); syncEntryPayment(); }
}
function render() {
  const period=$('month').value,today=paymentToday();
  const monthly=realizedEntries(entries).filter(e=>e.date.startsWith(period));
  const totals=paymentSummary(entries,period,today);
  for(const key of ['payable','receivable','forecast'])$(key).textContent=money(totals[key]);
  $('accounts-alert').textContent=totals.overdueCount
    ? `Há ${totals.overdueCount} conta(s) vencida(s) em todos os períodos: ${money(totals.overduePayable)} a pagar e ${money(totals.overdueReceivable)} a receber.`
    : 'Nenhuma conta vencida. Confira também os próximos vencimentos.';
  for (const k of ['balance','income','expense']) $(k).textContent = money(totals[k]);
  const query = $('search').value.toLocaleLowerCase('pt-BR');
  const filtered=filterAccounts(entries,{month:period,status:$('account-status-filter').value,type:$('account-type-filter').value,query,today});
  $('count').textContent = `${filtered.length} registro${filtered.length === 1 ? '' : 's'}`;
  $('entries').replaceChildren();
  if (!filtered.length) { const p = document.createElement('p'); p.className='empty'; p.textContent = 'Nenhuma movimentação encontrada. Adicione seu primeiro registro ou escolha outro período.'; $('entries').append(p); }
  for (const e of filtered) {
    const row = document.createElement('div'); row.className = 'transaction';
    const info = document.createElement('div');
    const title = document.createElement('strong'); title.textContent = e.description;
    const detail = document.createElement('small'); detail.textContent = `${e.category} · ${e.date.split('-').reverse().join('/')}`;
    if(e.credit)detail.textContent+=' · Cartão · Parcela '+e.credit.number+'/'+e.credit.count;
    if(e.recurring_id)detail.textContent+=' · Despesa recorrente';
    detail.textContent+=' · '+paymentLabel(e,today);
    if(isSettled(e)){
      detail.textContent+=' em '+effectiveDate(e).split('-').reverse().join('/');
      if(e.settled_date||e.settled_amount!=null)detail.textContent+=' · Previsto: '+money(e.amount)+' em '+e.date.split('-').reverse().join('/');
    }
    info.append(title,detail);
    const settle=document.createElement('button');settle.type='button';settle.className='settle-entry';
    settle.textContent=isSettled(e)?(e.type==='income'?'Desfazer recebimento':'Desfazer pagamento'):(e.type==='income'?'Marcar recebida':'Marcar paga');
    settle.onclick=()=>{
      if(busy)return;
      if(!isSettled(e)){openSettlement(e);return;}
      if(confirm('Voltar esta conta para pendente? A realização será removida dos saldos e o valor previsto será mantido.'))action(async()=>{
        const updated=validateEntry(await cloud.setEntryPayment(e.id,'pending'));
        applyPaymentUpdate(updated);notify('Conta devolvida para pendente.');
      });
    };
    const amount = document.createElement('strong'); amount.className = e.type === 'income' ? 'positive' : 'negative'; amount.textContent = `${e.type === 'income' ? '+' : '−'} ${money(effectiveAmount(e))}`;
    const remove = document.createElement('button'); remove.className='delete'; remove.textContent='×'; remove.setAttribute('aria-label',`Excluir ${e.description}`);
    remove.onclick = () => { if(e.credit) {
      if(!busy && confirm('Excluir esta compra e todas as suas parcelas, inclusive as de outros meses?')) action(async()=>{
        await cloud.removeCreditPurchase(e.credit.purchase_id);entries=entries.filter(item=>item.credit?.purchase_id!==e.credit.purchase_id);
        if(editingPurchaseId===e.credit.purchase_id)resetEntryForm();render();cloudMessage('Compra e parcelas excluídas.');
      });return;
    } if (confirm(e.recurring_id ? `Excluir apenas este lançamento de “${e.description}”? A programação continuará ativa.` : `Excluir “${e.description}”?`)) action(async () => { await cloud.remove(e.id); entries = entries.filter(item => item.id !== e.id); if (editingId === e.id) resetEntryForm(); render(); cloudMessage('Registro excluído.'); }); };
    const edit = document.createElement('button'); edit.type='button'; edit.textContent='Editar'; edit.className='edit-entry'; edit.setAttribute('aria-label',`Editar ${e.description}`);
    edit.onclick = () => {
      if (busy) return;
      if(e.credit){ editPurchase(e);return; }
      editingId = e.id;
      $('entry-form').elements.payment.value='single';syncCreditForm();
      const form = $('entry-form');
      for (const key of ['type','description','date']) form.elements[key].value = e[key];
      updateCategoryOptions(e.category);
      form.elements.amount.value = (e.amount / 100).toFixed(2).replace('.', ',');
      form.elements.payment_status.value=isSettled(e)?'settled':'pending';
      form.elements.settled_date.value=isSettled(e)?effectiveDate(e):'';
      form.elements.settled_amount.value=isSettled(e)?(effectiveAmount(e)/100).toFixed(2).replace('.',','):'';
      syncCreditForm();
      $('entry-title').textContent = 'Editar movimentação';
      $('save-entry').textContent = 'Salvar alterações';
      $('cancel-edit').hidden = false;
      notify(e.recurring_id?'Você está editando somente este lançamento. A programação dos próximos permanece igual.':'Altere os campos e clique em Salvar alterações.');
      form.scrollIntoView({behavior:'smooth', block:'center'});
      form.elements.description.focus({preventScroll:true});
    };
    if(e.credit) {
      edit.textContent='Editar compra';remove.setAttribute('aria-label','Excluir compra '+e.description+' e todas as parcelas');
      const details=document.createElement('button');details.type='button';details.textContent='Ver parcelas';details.onclick=()=>showPurchase(e);
      const actions=document.createElement('div');actions.className='transaction-actions';actions.append(settle,details,edit,remove);row.append(info,amount,actions);
    } else {const actions=document.createElement('div');actions.className='transaction-actions';actions.append(settle,edit,remove);row.append(info,amount,actions);} $('entries').append(row);
  }
  renderCharts(monthly);
  renderGoals();
  renderRecurring();
}
function resetEntryForm() {
  editingId = null;pendingEntryId=null;editingPurchaseId=null;pendingPurchaseId=null;
  $('entry-form').reset();
  updateCategoryOptions();
  $('entry-form').elements.date.value = localDate;
  $('entry-title').textContent = 'Nova movimentação';
  $('save-entry').textContent = '+ Adicionar movimentação';
  $('cancel-edit').hidden = true;
  notify('');syncCreditForm();
}
$('cancel-edit').onclick = resetEntryForm;
$('chart-expense').onclick = () => { chartType = 'expense'; render(); };
$('chart-income').onclick = () => { chartType = 'income'; render(); };
const chartColors = ['#216649','#427eb0','#ba7130','#805bb0','#b94f6d','#25818c','#7b7b29','#617586'];
function svgElement(name, attributes = {}, text) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  if (text !== undefined) el.textContent = text;
  return el;
}
function renderCharts(monthly) {
  const groups = categoryTotals(monthly, chartType);
  const total = groups.reduce((sum, g) => sum + g.amount, 0);
  const typeLabel = chartType === 'expense' ? 'Despesas' : 'Receitas';
  $('chart-expense').setAttribute('aria-pressed', String(chartType === 'expense'));
  $('chart-income').setAttribute('aria-pressed', String(chartType === 'income'));
  $('distribution-caption').textContent = `${typeLabel} de ${$('month').value.split('-').reverse().join('/')} · Total: ${money(total)}`;
  $('pie-chart').replaceChildren();
  $('breakdown').replaceChildren();
  if (!total) $('breakdown').textContent = `Nenhuma ${chartType === 'expense' ? 'despesa' : 'receita'} neste período.`;
  else {
    const svg = svgElement('svg', {viewBox:'0 0 240 240', role:'img', 'aria-label':`${typeLabel} por categoria. Valores e percentuais na legenda abaixo.`});
    let angle = -Math.PI / 2;
    groups.forEach((g, i) => {
      const colorIndex = categories.indexOf(g.category);
      const color = chartColors[colorIndex] || `hsl(${(colorIndex * 137.508) % 360} 52% 38%)`;
      const next = angle + g.amount / total * Math.PI * 2;
      const shape = groups.length === 1 ? svgElement('circle', {cx:120,cy:120,r:106,fill:color}) : svgElement('path', {d:`M120 120 L${120+106*Math.cos(angle)} ${120+106*Math.sin(angle)} A106 106 0 ${next-angle > Math.PI ? 1 : 0} 1 ${120+106*Math.cos(next)} ${120+106*Math.sin(next)} Z`,fill:color,stroke:'#fff','stroke-width':2});
      const percentage = (g.amount / total * 100).toLocaleString('pt-BR', {maximumFractionDigits:1});
      shape.append(svgElement('title', {}, `${g.category}: ${money(g.amount)} (${percentage}%)`));
      svg.append(shape); angle = next;
      const row = document.createElement('div'); row.className='pie-legend-row';
      const dot = document.createElement('span'); dot.className='legend-dot'; dot.style.backgroundColor=color;
      const label = document.createElement('span'); label.textContent=g.category;
      const value = document.createElement('strong'); value.textContent=`${money(g.amount)} · ${percentage}%`;
      row.append(dot,label,value); $('breakdown').append(row);
    });
    $('pie-chart').append(svg);
  }
  const months = monthlyEvolution(entries, $('month').value);
  const max = Math.max(1, ...months.flatMap(m => [m.income,m.expense]));
  const svg = svgElement('svg', {viewBox:'0 0 720 300', role:'img', 'aria-label':'Evolução mensal de receitas e despesas. Valores disponíveis na tabela abaixo.'});
  for (let i=0; i<=4; i++) {
    const y=245-i*52;
    svg.append(svgElement('line',{x1:92,y1:y,x2:705,y2:y,stroke:'#e0e8e1'}));
    svg.append(svgElement('text',{x:84,y:y+4,'text-anchor':'end','font-size':11,fill:'#54675c'}, money(Math.round(max*i/4))));
  }
  $('evolution-table').replaceChildren();
  months.forEach((m,i) => {
    const x=100+i*50;
    const label=m.month.slice(5)+'/'+m.month.slice(2,4);
    for (const [type, offset, color] of [['income',0,'#217750'],['expense',18,'#bd5a4b']]) {
      const height=m[type]/max*208;
      const bar=svgElement('rect',{x:x+offset,y:245-height,width:15,height,fill:color,rx:2});
      bar.append(svgElement('title',{},`${label} · ${type==='income'?'Receitas':'Despesas'}: ${money(m[type])}`)); svg.append(bar);
    }
    svg.append(svgElement('text',{x:x+15,y:267,'text-anchor':'middle','font-size':11,fill:'#54675c'},label));
    const row=document.createElement('tr');
    for (const value of [label,money(m.income),money(m.expense)]) { const cell=document.createElement('td'); cell.textContent=value; row.append(cell); }
    $('evolution-table').append(row);
  });
  $('evolution-chart').replaceChildren(svg);
}
$('entry-form').onsubmit = event => {
  event.preventDefault();
  const form = event.currentTarget;
  action(async () => {
    if (!ready) throw new Error('Atualize os registros antes de adicionar movimentações.');
    if(form.elements.payment.value==='credit') {
      if(editingId)throw new Error('Cancele a edição do lançamento avulso antes de criar uma compra.');
      const plan=creditPlanFromForm();
      const purchaseId=editingPurchaseId || (pendingPurchaseId ||= crypto.randomUUID());
      const batch=buildCreditEntries(plan,{purchaseId,description:form.elements.description.value,category:form.elements.category.value},()=>crypto.randomUUID()).map(e=>validateEntry({...e,payment_status:'pending',settled_date:null,settled_amount:null}));
      if(editingPurchaseId && !confirm('Recalcular e substituir todas as parcelas desta compra, incluindo meses anteriores?'))return;
      const saved=(await cloud.saveCreditPurchase(purchaseId,batch,Boolean(editingPurchaseId))).map(validateEntry);
      entries=entries.filter(e=>e.credit?.purchase_id!==purchaseId);entries.push(...saved);
      $('month').value=plan.firstDate.slice(0,7);resetEntryForm();render();notify('Compra salva: '+plan.count+' parcela(s) distribuídas nos respectivos meses.');return;
    }
    if(editingPurchaseId)throw new Error('Cancele a edição da compra para criar um lançamento avulso.');
    const e = validateEntry({id:editingId || (pendingEntryId ||= crypto.randomUUID()),type:form.elements.type.value,description:form.elements.description.value,amount:parseAmount(form.elements.amount.value),date:form.elements.date.value,category:form.elements.category.value,...paymentFromForm()});
    const editing = Boolean(editingId);
    if (editing) {
      const updated = validateEntry(await cloud.update(e));
      entries = entries.map(item => item.id === updated.id ? updated : item);
    } else {
      const added = await cloud.insert([e]);
      entries.push(...added.map(validateEntry));
    }
    $('month').value = effectiveDate(e).slice(0,7);
    resetEntryForm();
    render(); notify(editing ? 'Alterações salvas na sua conta.' : 'Movimentação salva na sua conta.');
  });
};
$('month').onchange = render; $('search').oninput = render;
$('account-status-filter').onchange=render;$('account-type-filter').onchange=render;
$('show-overdue').onclick=()=>{$('account-status-filter').value='overdue';render();$('entries').scrollIntoView({behavior:'smooth',block:'start'});};
$('show-upcoming').onclick=()=>{$('account-status-filter').value='upcoming';render();$('entries').scrollIntoView({behavior:'smooth',block:'start'});};
function download(raw,name) {
  const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
  const a=document.createElement('a'); a.href=url; a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

async function backupAction(task) {
  return action(async()=>{
    $('backup-status').textContent='';
    try { await task(); }
    catch(error) { $('backup-status').textContent=error.message; throw error; }
    finally { clearBackupPasswords(); }
  });
}
$('complete-backup-form').onsubmit=event=>{
  event.preventDefault();
  backupAction(async()=>{
    if($('backup-password').value!==$('backup-password-confirm').value)throw new Error('As senhas do backup não coincidem.');
    $('backup-status').textContent='Preparando e protegendo sua cópia…';
    const backup=validateBackup(await cloud.exportAccountBackup(),cloud.user.id);
    const encrypted=await encryptBackup(backup,$('backup-password').value);
    download(encrypted,`zelowy-money-backup-${localDate}.json`);
    $('backup-status').textContent=`Download solicitado: ${backup.entries.length} lançamentos, ${backup.goals.length} metas e ${backup.recurring?.length||0} recorrências. Confira o arquivo na pasta de downloads e guarde-o com segurança.`;
  });
};
$('complete-restore-form').onsubmit=event=>{
  event.preventDefault();
  backupAction(async()=>{
    const file=$('restore-file').files[0];
    if(!file)throw new Error('Selecione o arquivo do backup.');
    if(file.size>10*1024*1024)throw new Error('Arquivo muito grande (máximo de 10 MB).');
    $('backup-status').textContent='Abrindo e conferindo o backup…';
    const backup=validateBackup(await decryptBackup(await file.text(),$('restore-password').value),cloud.user.id);
    const date=new Date(backup.exported_at).toLocaleString('pt-BR');
    if(!confirm(`Backup de ${date}: ${backup.entries.length} lançamentos, ${backup.goals.length} metas e ${backup.recurring?.length||0} recorrências. Adicionar somente registros ausentes, mantendo os atuais?`)){
      $('backup-status').textContent='Restauração cancelada. Nenhum dado foi alterado.';return;
    }
    const result=await cloud.restoreAccountBackup(backup);
    $('restore-file').value='';
    try { await refresh(); }
    catch { $('backup-status').textContent='O servidor confirmou a restauração, mas a tela não pôde ser atualizada. Clique em Atualizar registros.';return; }
    $('backup-status').textContent=`Restauração concluída: ${result.entries_added} lançamentos, ${result.goals_added} metas e ${result.recurring_added||0} recorrências adicionados. ${result.entries_skipped+result.goals_skipped} registros de lançamentos, metas ou compras já existentes foram preservados.`;
  });
};

$('export').onclick = () => action(async () => {
  await refresh();
  download(JSON.stringify(entries,null,2),`controle-financeiro-${localDate}.json`);
});
$('export-local').onclick = () => {
  try { download(localStorage.getItem('controle-financeiro.v1') || '[]','controle-financeiro-dados-antigos.json'); }
  catch { cloudMessage('Não foi possível acessar os dados antigos neste navegador.'); }
};
$('import').onchange = event => {
  const file=event.target.files[0]; if (!file) return;
  action(async () => {
    try {
      if (!ready) throw new Error('Atualize os registros antes de importar.');
      if (file.size > 5*1024*1024) throw new Error('Arquivo muito grande (máximo 5 MB).');
      const next=load(JSON.parse(await file.text()));
      const existing = new Set(entries.map(e=>e.id));
      const fresh=next.filter(e=>!existing.has(e.id));
      if (!fresh.length) { cloudMessage('Nenhum registro novo para importar.'); return; }
      if (confirm(`Adicionar ${fresh.length} registros à sua conta? Os registros atuais serão mantidos.`)) {
        // Um único INSERT: o banco aceita todo o lote ou rejeita sem inserção parcial.
        const added=await cloud.insert(fresh);
        entries.push(...added.map(validateEntry)); render();
        cloudMessage('Backup importado e salvo na sua conta.');
      }
    } finally { event.target.value=''; }
  });
};
let resendAvailableAt = 0;
function updateEmailWait() {
  const seconds=Math.max(0,Math.ceil((resendAvailableAt-Date.now())/1000));
  $('resend-submit').disabled=busy || seconds>0;
  $('resend-submit').textContent=seconds>0 ? `Aguarde ${seconds}s para reenviar` : 'Reenviar confirmação';
}
function openResend() {
  $('resend-email').value=$('email').value.trim() || $('signup-email').value.trim();
  $('resend-message').textContent='';
  showAuthScreen('resend');updateEmailWait();
}
$('show-resend').onclick=openResend;
$('confirmation-resend').onclick=()=>{$('email-confirmation').close();openResend();};
$('resend-back').onclick=()=>showAuthScreen('login');
$('resend-form').onsubmit=event=>{
  event.preventDefault();
  action(async()=>{
    if(Date.now()<resendAvailableAt)throw new Error('Aguarde antes de solicitar outro link.');
    $('resend-message').textContent='';
    await cloud.resendConfirmation($('resend-email').value.trim(),redirect);
    resendAvailableAt=Date.now()+60000;
    $('resend-message').textContent='Se houver um cadastro pendente para este e-mail, você receberá um novo link de confirmação. Confira também a pasta de spam.';
    authMessage('');
  });
};
const redirect = supabaseConfig.authRedirectUrl;
$('auth-form').onsubmit = event => {
  event.preventDefault();
  action(async () => {
    if (loginLimit.status().blocked) throw new Error('Limite de três tentativas atingido. Aguarde 15 minutos ou recupere sua senha.');
    try { await cloud.login($('email').value.trim(),$('password').value); }
    catch (error) {
      if (error.code === 'invalid_credentials') { loginLimit.fail(); $('password').value=''; }
      if (error.code === 'email_not_confirmed') $('resend-email').value=$('email').value.trim();
      throw error;
    }
    loginLimit.reset(); $('password').value=''; showAccount(); await refresh();
  });
};
$('signup-form').onsubmit = event => {
  event.preventDefault();
  action(async () => {
    const email = $('signup-email').value.trim();
    await cloud.signup(email,$('signup-password').value,redirect);
    $('signup-password').value='';
    if (cloud.user) { showAccount(); await refresh(); }
    else {
      resendAvailableAt=Date.now()+60000;
      $('email').value = email;
      showAuthScreen('login', false);
      authMessage('Confirme sua conta pelo link recebido no e-mail antes de entrar.');
      $('confirmation-email').textContent = email;
      $('email-confirmation').showModal();
    }
  });
};
$('recover').onclick = () => {
  $('recover-email').value = $('email').value.trim();
  $('recover-form').hidden = false;
  $('recover-sent').hidden = true;
  showAuthScreen('recover');
};
$('recover-back').onclick = () => showAuthScreen('login');
$('recover-form').onsubmit = event => {
  event.preventDefault();
  action(async () => {
    await cloud.recover($('recover-email').value.trim(),redirect);
    $('recover-form').hidden = true;
    $('recover-sent').hidden = false;
    authMessage('');
  });
};
$('password-form').onsubmit = event => {
  event.preventDefault();
  action(async () => {
    if ($('new-password').value !== $('confirm-new-password').value) throw new Error('As senhas não coincidem. Digite a mesma senha nos dois campos.');
    await cloud.updatePassword($('new-password').value); $('new-password').value='';
    loginLimit.reset();
    await cloud.logout().catch(() => {});
    showAuthScreen('login', false);
    showAccount();
    authMessage('Senha atualizada! Entre com sua nova senha.');
  });
};
$('logout').onclick = () => action(async () => {
  try { await cloud.logout(); }
  finally { resetGoalForm(); goals=[]; goalsReady=false; $('goals-status').textContent=''; resetEntryForm(); entries=[]; ready=false; render(); showAuthScreen('login'); showAccount(); notify(''); cloudMessage('Você saiu. Entre novamente para acessar os dados.'); }
});

function recurringMessage(text){$('recurring-message').textContent=text;}
function syncRecurringForm(){
  const f=$('recurring-form').elements;
  f.frequency.disabled=busy||Boolean(editingRecurringId);
  f.start_date.disabled=busy||Boolean(editingRecurringId);
}
function resetRecurringForm(){
  editingRecurringId=null;pendingRecurringId=null;
  $('recurring-form').reset();
  $('recurring-form').elements.start_date.value=localDate;
  $('recurring-form-title').textContent='Nova despesa recorrente';
  $('recurring-save').textContent='Criar recorrência';
  $('recurring-cancel').hidden=true;
  recurringMessage('');$('recurring-preview').textContent='';syncRecurringForm();
}
function recurringPreview(){
  const f=$('recurring-form').elements;
  try{
    const next=Array.from({length:3},(_,i)=>recurringDate(f.start_date.value,f.frequency.value,i)).filter(d=>d&&(!f.end_date.value||d<=f.end_date.value));
    $('recurring-preview').textContent='Primeiras datas da programação: '+next.map(d=>d.split('-').reverse().join('/')).join(', ')+'.';
  }catch{$('recurring-preview').textContent='Informe a data inicial para conferir a programação.';}
}
async function refreshRecurring(){
  recurringReady=false;
  $('recurring-status').textContent='Conferindo despesas recorrentes…';
  try{
    const result=await cloud.generateRecurring();
    recurringRules=(await cloud.listRecurring()).map(validateRecurring);
    recurringReady=true;
    $('recurring-status').textContent=(result.generated?result.generated+' despesa(s) recorrente(s) lançada(s). ':'')+(result.remaining?'Ainda há vencimentos pendentes. Clique em Atualizar registros para continuar.':'Programações atualizadas.');
  }catch(error){
    recurringRules=[];
    $('recurring-status').textContent='Não foi possível atualizar as recorrências. Clique em Atualizar registros para tentar novamente.';
    if(!cloud?.user)throw error;
  }
  renderRecurring();
}
function renderRecurring(){
  const host=$('recurring-list');host.replaceChildren();
  if(!recurringReady)return;
  if(!recurringRules.length){const p=document.createElement('p');p.textContent='Nenhuma despesa recorrente cadastrada.';host.append(p);return;}
  for(const rule of recurringRules){
    const box=document.createElement('article');box.className='goal-card';
    const title=document.createElement('h3');title.textContent=rule.description;
    const detail=document.createElement('p');
    detail.textContent=money(rule.amount)+' · '+({weekly:'Semanal',monthly:'Mensal',yearly:'Anual'}[rule.frequency])+' · '+rule.category;
    const state=recurringState(rule,localDate),status=document.createElement('p');
    status.textContent=state.label+(state.next?' · Próximo vencimento: '+state.next.split('-').reverse().join('/'):'')+(rule.end_date?' · Término: '+rule.end_date.split('-').reverse().join('/'):'');
    const edit=document.createElement('button');edit.type='button';edit.textContent='Editar programação';
    edit.onclick=()=>{
      if(busy)return;
      editingRecurringId=rule.id;const f=$('recurring-form').elements;
      for(const key of ['description','category','frequency','start_date'])f[key].value=rule[key];
      f.amount.value=(rule.amount/100).toFixed(2).replace('.',',');f.end_date.value=rule.end_date||'';
      $('recurring-form-title').textContent='Editar despesa recorrente';$('recurring-save').textContent='Salvar programação';$('recurring-cancel').hidden=false;
      recurringMessage('As alterações valem somente para lançamentos ainda não gerados.');syncRecurringForm();recurringPreview();
      $('recurring-form').scrollIntoView({behavior:'smooth',block:'center'});f.description.focus({preventScroll:true});
    };
    const toggle=document.createElement('button');toggle.type='button';toggle.textContent=rule.active?'Pausar':'Retomar';
    toggle.onclick=()=>{
      if(busy)return;
      if(!confirm(rule.active?'Pausar os próximos lançamentos? As despesas já criadas serão mantidas.':'Retomar a programação? Vencimentos anteriores a hoje não serão gerados.'))return;
      action(async()=>{
        await cloud.saveRecurring({...rule,active:!rule.active},true);
        if(editingRecurringId===rule.id)resetRecurringForm();
        await refresh();
      });
    };
    const actions=document.createElement('div');actions.className='goal-actions';actions.append(edit,toggle);
    box.append(title,detail,status,actions);host.append(box);
  }
}
for(const category of entryCategories('expense'))$('recurring-category').add(new Option(category,category));
$('recurring-cancel').onclick=resetRecurringForm;
$('recurring-form').addEventListener('input',recurringPreview);
resetRecurringForm();
$('recurring-form').onsubmit=event=>{
  event.preventDefault();
  action(async()=>{
    try{
      if(!recurringReady)throw new Error('Atualize os registros antes de alterar recorrências.');
      const f=$('recurring-form').elements;
      const old=recurringRules.find(r=>r.id===editingRecurringId);
      const rule=validateRecurring({id:editingRecurringId||(pendingRecurringId ||= crypto.randomUUID()),description:f.description.value,amount:parseAmount(f.amount.value),category:f.category.value,frequency:f.frequency.value,start_date:f.start_date.value,end_date:f.end_date.value||null,active:old?.active??true,next_index:old?.next_index||0});
      if(!confirm(editingRecurringId?'Salvar as alterações nos próximos lançamentos ainda não gerados?':'Criar esta programação? Vencimentos até hoje serão lançados ao atualizar, incluindo datas passadas.'))return;
      await cloud.saveRecurring(rule,Boolean(editingRecurringId));
      resetRecurringForm();await refresh();recurringMessage('Programação salva. Confira os lançamentos nos respectivos períodos.');
    }catch(error){recurringMessage(error.message);throw error;}
  });
};

function goalMessage(text) { $('goal-message').textContent = text; }
function syncGoalForm() {
  const form=$('goal-form');
  const saving=form.elements.kind.value==='saving';
  $('goal-spending-fields').hidden=saving;
  $('goal-saving-fields').hidden=!saving;
  $('goal-end-label').hidden=!saving;
  form.elements.end_month.required=saving;
  form.elements.saved.required=saving;
  if (!saving) form.elements.end_month.value=form.elements.start_month.value;
}
function resetGoalForm() {
  editingGoalId=null;
  $('goal-form').reset();
  $('goal-form').elements.start_month.value=$('month').value || localDate.slice(0,7);
  $('goal-form').elements.end_month.value=$('goal-form').elements.start_month.value;
  $('goal-form-title').textContent='Nova meta';
  $('goal-save').textContent='Criar meta';
  $('goal-cancel').hidden=true;
  goalMessage(''); syncGoalForm();
}
function goalAction(task) {
  return action(async () => {
    goalMessage('');
    try { if (!goalsReady) throw new Error('As metas ainda não foram carregadas. Clique em Atualizar registros e tente novamente.'); await task(); }
    catch (error) { goalMessage(error.message); throw error; }
  });
}
async function refreshGoals() {
  goalsReady=false;
  $('goals-status').textContent='Carregando metas…';
  try {
    goals=(await cloud.listGoals()).map(validateGoal);
    goalsReady=true;
    $('goals-status').textContent='Metas atualizadas.';
  } catch (error) {
    goals=[];
    $('goals-status').textContent='Não foi possível carregar as metas. Verifique sua conexão e clique em Atualizar registros. Se o problema continuar, entre em contato com o responsável pela plataforma.';
    if (!cloud?.user) throw error;
  }
  renderGoals();
}
function renderBudgetAlerts() {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
  const alerts = goalsReady ? spendingAlerts(goals, entries, month) : [];
  const host = $('budget-alerts');
  const signature = JSON.stringify(alerts);
  if (host.dataset.signature === signature) return;
  host.dataset.signature = signature;
  host.replaceChildren();host.hidden = alerts.length === 0;
  if (!alerts.length) return;
  const heading=document.createElement('h2');heading.textContent='Atenção ao teto de gastos deste mês';host.append(heading);
  for (const alert of alerts) {
    const message=document.createElement('p');message.className=`budget-alert ${alert.level}`;
    const title=document.createElement('strong');title.textContent=`${alert.title}: `;
    const text=alert.level==='exceeded'?`teto ultrapassado em ${money(alert.exceeded)}. Você gastou ${money(alert.current)}.`:alert.level==='reached'?`teto atingido. Você já gastou os ${money(alert.current)} previstos.`:`você já usou ${alert.usedPercent.toLocaleString('pt-BR',{maximumFractionDigits:1})}% do teto. Restam ${money(alert.remaining)} para gastar.`;
    message.append(title,document.createTextNode(text));host.append(message);
  }
  const link=document.createElement('a');link.href='#goals-title';link.textContent='Ver minhas metas';host.append(link);
}
function renderGoals() {
  renderBudgetAlerts();
  const list=$('goals-list'); list.replaceChildren();
  if (!goals.length) {
    const p=document.createElement('p');p.textContent=goalsReady?'Você ainda não tem metas. Crie seu primeiro objetivo.':'As metas ainda não estão disponíveis.';list.append(p);return;
  }
  const currentMonth=localDate.slice(0,7);
  for (const goal of [...goals].sort((a,b)=>a.end_month.localeCompare(b.end_month))) {
    const p=goalProgress(goal,entries,currentMonth);
    const card=document.createElement('article');card.className='goal-card';
    const title=document.createElement('h3');title.textContent=goal.title;
    const dates=document.createElement('p');dates.className='muted';dates.textContent=`${goal.kind==='saving'?'Juntar dinheiro':'Limite de gastos'} · ${goal.start_month.split('-').reverse().join('/')} a ${goal.end_month.split('-').reverse().join('/')}`;
    const amount=document.createElement('strong');amount.textContent=`${money(p.current)} de ${money(goal.target_amount)} ${goal.kind==='saving'?'reservados':'gastos'}`;
    const progress=document.createElement('progress');progress.max=100;progress.value=p.percent;progress.setAttribute('aria-label',`${goal.title}: ${p.percent.toFixed(1)}%`);
    const status=document.createElement('p');
    if (goal.kind==='spending') {
      status.textContent=p.exceeded?`Limite ultrapassado em ${money(p.exceeded)}.`:p.current===goal.target_amount?'Limite de gastos atingido.':`${p.ended?'Restaram':'Disponível no limite'}: ${money(p.remaining)}.`;
      if (p.exceeded) status.className='negative';
      else if (p.current===goal.target_amount) status.className='negative';
      else if (p.current>=goal.target_amount*0.8) {
        status.textContent=`Atenção: você já usou ${(p.current/goal.target_amount*100).toLocaleString('pt-BR',{maximumFractionDigits:1})}% do teto. Restam ${money(p.remaining)}.`;
        status.className='budget-near';
      }
    } else {
      status.textContent=p.remaining===0?'Meta atingida!':p.ended?`Prazo encerrado. Ainda faltam ${money(p.remaining)}.`:`Faltam ${money(p.remaining)}. Sugestão: ${money(p.monthly)} por mês em ${p.months} mês(es).`;
      if (!p.remaining) status.className='positive';
    }
    if (p.upcoming) status.textContent+=' Período ainda não iniciado.';
    if (p.ended && goal.kind==='spending') status.textContent+=' Período encerrado.';
    card.append(title,dates,amount,progress,status);
    if (goal.kind==='spending') {const filters=document.createElement('p');filters.className='muted';filters.textContent=`Categoria: ${goal.category||'Todas'}${goal.description_filter?` · Descrição contém: ${goal.description_filter}`:''}`;card.append(filters);}
    const actions=document.createElement('div');actions.className='goal-actions';
    const edit=document.createElement('button');edit.type='button';edit.textContent=goal.kind==='saving'?'Editar / atualizar valor reservado':'Editar';edit.setAttribute('aria-label',`Editar meta ${goal.title}`);
    edit.onclick=()=>{
      if(busy)return;
      editingGoalId=goal.id;
      const form=$('goal-form');
      for(const field of ['title','kind','start_month','end_month','category','description_filter']) form.elements[field].value=goal[field];
      form.elements.target.value=(goal.target_amount/100).toFixed(2).replace('.',',');
      form.elements.saved.value=(goal.saved_amount/100).toFixed(2).replace('.',',');
      $('goal-form-title').textContent='Editar meta';$('goal-save').textContent='Salvar meta';$('goal-cancel').hidden=false;
      goalMessage('');syncGoalForm();form.scrollIntoView({behavior:'smooth',block:'center'});form.elements.title.focus({preventScroll:true});
    };
    const remove=document.createElement('button');remove.type='button';remove.textContent='Excluir';remove.setAttribute('aria-label',`Excluir meta ${goal.title}`);
    remove.onclick=()=>{if(!busy && confirm(`Excluir a meta “${goal.title}”? Seus lançamentos serão mantidos.`))goalAction(async()=>{await cloud.removeGoal(goal.id);goals=goals.filter(g=>g.id!==goal.id);if(editingGoalId===goal.id)resetGoalForm();renderGoals();goalMessage('Meta excluída.');});};
    actions.append(edit,remove);card.append(actions);list.append(card);
  }
}
$('goal-form').elements.kind.onchange=syncGoalForm;
$('goal-form').elements.start_month.onchange=syncGoalForm;
$('goal-cancel').onclick=resetGoalForm;
for(const category of categories) $('goal-category').add(new Option(category,category));
resetGoalForm();
$('goal-form').onsubmit=event=>{
  event.preventDefault();
  goalAction(async()=>{
    const f=$('goal-form');
    const saving=f.elements.kind.value==='saving';
    const saved=f.elements.saved.value.trim();
    const goal=validateGoal({id:editingGoalId||crypto.randomUUID(),title:f.elements.title.value,kind:f.elements.kind.value,target_amount:parseAmount(f.elements.target.value),saved_amount:saving?parseAmount(saved):0,start_month:f.elements.start_month.value,end_month:saving?f.elements.end_month.value:f.elements.start_month.value,category:saving?'':f.elements.category.value,description_filter:saving?'':f.elements.description_filter.value});
    const updated=validateGoal(await cloud.saveGoal(goal,Boolean(editingGoalId)));
    goals=goals.filter(g=>g.id!==updated.id);goals.push(updated);
    resetGoalForm();renderGoals();goalMessage('Meta salva na sua conta.');
  });
};
$('goals-export').onclick=()=>goalAction(async()=>{await refreshGoals();if(!goalsReady)throw new Error('Não foi possível atualizar as metas para exportar.');download(JSON.stringify(goals,null,2),`controle-financeiro-metas-${localDate}.json`);});



function syncEntryPayment(){
  const f=$('entry-form').elements,credit=f.payment.value==='credit';
  if(credit)f.payment_status.value='pending';
  f.payment_status.disabled=busy||credit;
  const settled=!credit&&f.payment_status.value==='settled';
  $('entry-settlement-fields').hidden=!settled;
  $('entry-settlement-fields').disabled=!settled;
  f.settled_date.required=settled;f.settled_amount.required=settled;
  f.settled_date.max=paymentToday();
  $('entry-payment-hint').textContent=credit?'As parcelas serão contas a pagar. Confirme o pagamento de cada parcela na lista.':'Pendências entram no saldo previsto. Confirme o valor e a data efetivos quando pagar ou receber.';
}
function paymentFromForm(){
  const f=$('entry-form').elements;
  if(f.payment_status.value==='pending')return {payment_status:'pending',settled_date:null,settled_amount:null};
  if(f.settled_date.value>paymentToday())throw new Error('A data efetiva não pode estar no futuro. Para isso, mantenha a conta pendente.');
  return {payment_status:'settled',settled_date:f.settled_date.value,settled_amount:parseAmount(f.settled_amount.value)};
}
function applyPaymentUpdate(updated){
  entries=entries.map(e=>e.id===updated.id?updated:e);
  if(editingId===updated.id||(updated.credit&&editingPurchaseId===updated.credit.purchase_id))resetEntryForm();
  $('month').value=effectiveDate(updated).slice(0,7);render();
}
function openSettlement(entry){
  settlingEntryId=entry.id;
  $('settlement-title').textContent=entry.type==='income'?'Confirmar recebimento':'Confirmar pagamento';
  $('settlement-description').textContent=entry.description+' · Previsto: '+money(entry.amount)+' · Vencimento: '+entry.date.split('-').reverse().join('/');
  $('settlement-date').value=paymentToday();$('settlement-date').max=paymentToday();
  $('settlement-amount').value=(entry.amount/100).toFixed(2).replace('.',',');
  $('settlement-message').textContent='';$('settlement-dialog').showModal();
}
$('entry-form').elements.payment_status.onchange=()=>{
  const f=$('entry-form').elements;
  if(f.payment_status.value==='settled'){
    if(!f.settled_date.value)f.settled_date.value=paymentToday();
    if(!f.settled_amount.value)f.settled_amount.value=f.amount.value;
  }
  syncEntryPayment();
};
$('settlement-cancel').onclick=()=>{$('settlement-dialog').close();settlingEntryId=null;};
$('settlement-form').onsubmit=event=>{
  event.preventDefault();
  action(async()=>{
    try{
      const id=settlingEntryId;
      if(!ready||!entries.some(e=>e.id===id))throw new Error('Atualize os registros antes de confirmar esta conta.');
      const date=$('settlement-date').value,amount=parseAmount($('settlement-amount').value);
      if(!date||date>paymentToday())throw new Error('Informe a data efetiva até hoje.');
      if(!Number.isSafeInteger(amount)||amount<=0)throw new Error('Informe um valor efetivo maior que zero.');
      const updated=validateEntry(await cloud.setEntryPayment(id,'settled',date,amount));
      $('settlement-dialog').close();settlingEntryId=null;
      applyPaymentUpdate(updated);notify(updated.type==='income'?'Recebimento confirmado.':'Pagamento confirmado.');
    }catch(error){$('settlement-message').textContent=error.message;throw error;}
  });
};

function creditPlanFromForm() {
  const f=$('entry-form').elements;
  const rateText=f.interest_rate.value.trim();
  if(f.interest_mode.value==='rate' && !/^\d+(?:[.,]\d{1,4})?$/.test(rateText))throw new Error('Informe a taxa mensal, como 2,5, sem o símbolo %.');
  return calculateInstallments({cashAmount:parseAmount(f.amount.value),count:Number(f.installments.value),mode:f.interest_mode.value,rate:f.interest_mode.value==='rate'?Number(rateText.replace(',','.')):0,finalAmount:f.interest_mode.value==='total'?parseAmount(f.final_amount.value):undefined,firstDate:f.date.value});
}
function syncCreditForm() {
  const f=$('entry-form').elements;
  const expense=f.type.value==='expense';
  $('payment-label').hidden=!expense;
  if(!expense)f.payment.value='single';
  const credit=expense && f.payment.value==='credit';
  $('credit-fields').hidden=!credit;
  $('credit-fields').disabled=!credit;
  f.installments.required=credit;
  f.interest_rate.required=credit && f.interest_mode.value==='rate';
  f.final_amount.required=credit && f.interest_mode.value==='total';
  $('interest-rate-field').hidden=f.interest_mode.value!=='rate';
  $('final-amount-field').hidden=f.interest_mode.value!=='total';
  $('amount-caption').textContent=credit?'Valor à vista da compra (R$)':'Valor (R$)';
  $('date-caption').textContent=credit?'Vencimento da 1ª parcela':'Vencimento / data prevista';
  if(!editingId && !editingPurchaseId)$('save-entry').textContent=credit?'Salvar compra e parcelas':'+ Adicionar movimentação';
  renderCreditPreview();syncEntryPayment();
}
function renderCreditPreview() {
  const host=$('credit-preview');host.replaceChildren();
  if($('entry-form').elements.payment.value!=='credit')return;
  try {
    const plan=creditPlanFromForm();
    const summary=document.createElement('p');
    summary.textContent='Total: '+money(plan.total)+' · Juros: '+money(plan.interest)+' · '+plan.count+' parcela(s).';
    const note=document.createElement('p');note.className='muted';
    note.textContent='O total não é lançado novamente. Cada parcela fica a pagar no mês de vencimento e vira despesa realizada quando você confirmar o pagamento. Diferenças de centavos ficam na última parcela.';
    const table=document.createElement('table');
    const caption=document.createElement('caption');caption.textContent='Prévia das parcelas';table.append(caption);
    const head=document.createElement('thead'),hr=document.createElement('tr');
    for(const text of ['Parcela','Vencimento','Valor']){const th=document.createElement('th');th.scope='col';th.textContent=text;hr.append(th);}head.append(hr);table.append(head);
    const body=document.createElement('tbody');
    plan.amounts.forEach((amount,i)=>{const row=document.createElement('tr');for(const text of [(i+1)+'/'+plan.count,plan.dates[i].split('-').reverse().join('/'),money(amount)]){const td=document.createElement('td');td.textContent=text;row.append(td);}body.append(row);});table.append(body);
    host.append(summary,note,table);
  } catch(error){host.textContent=error.message;}
}
function editPurchase(entry) {
  if(entries.some(e=>e.credit?.purchase_id===entry.credit.purchase_id&&isSettled(e))){notify('Esta compra tem parcelas realizadas. Desfaça os pagamentos das parcelas antes de recalcular a compra.');return;}
  const c=entry.credit,f=$('entry-form').elements;
  editingId=null;editingPurchaseId=c.purchase_id;pendingPurchaseId=null;
  f.type.value='expense';f.payment.value='credit';f.description.value=entry.description;
  updateCategoryOptions(entry.category);
  f.amount.value=(c.cash_amount/100).toFixed(2).replace('.',',');
  f.date.value=c.first_date;f.installments.value=c.count;f.interest_mode.value=c.mode;
  f.interest_rate.value=String(c.rate).replace('.',',');f.final_amount.value=(c.total_amount/100).toFixed(2).replace('.',',');
  $('entry-title').textContent='Editar compra no cartão';$('save-entry').textContent='Recalcular e salvar compra';$('cancel-edit').hidden=false;
  notify('A edição substitui todas as parcelas desta compra, inclusive em meses anteriores.');
  syncCreditForm();$('entry-form').scrollIntoView({behavior:'smooth',block:'center'});f.description.focus({preventScroll:true});
}
function showPurchase(entry) {
  const host=$('purchase-detail');host.replaceChildren();
  $('purchase-title').textContent=entry.description;
  const group=entries.filter(e=>e.credit?.purchase_id===entry.credit.purchase_id).sort((a,b)=>a.credit.number-b.credit.number);
  const meta=entry.credit,p=document.createElement('p');
  p.textContent='Compra à vista: '+money(meta.cash_amount)+' · Total parcelado: '+money(meta.total_amount)+' · Juros: '+money(meta.total_amount-meta.cash_amount)+(meta.mode==='rate'?' · Taxa mensal: '+meta.rate.toLocaleString('pt-BR')+'% (Price)':'');
  host.append(p);
  if(group.length!==meta.count){const warning=document.createElement('p');warning.textContent='Há parcelas ausentes nesta compra. Confira os registros antes de editar.';host.append(warning);}
  const list=document.createElement('ol');
  for(const e of group){const item=document.createElement('li');item.textContent='Parcela '+e.credit.number+'/'+e.credit.count+' · '+e.date.split('-').reverse().join('/')+' · Previsto: '+money(e.amount)+' · '+paymentLabel(e,paymentToday())+(isSettled(e)?' · Realizado: '+money(effectiveAmount(e))+' em '+effectiveDate(e).split('-').reverse().join('/'):'');list.append(item);}host.append(list);
  $('purchase-dialog').showModal();
}
$('entry-form').elements.payment.onchange=syncCreditForm;
$('entry-form').elements.interest_mode.onchange=syncCreditForm;
$('entry-form').addEventListener('input',renderCreditPreview);
syncCreditForm();

$('reload').onclick = () => action(refresh);
setInterval(()=>{updateLoginLimit();updateEmailWait();}, 1000);
window.addEventListener('storage', updateLoginLimit);
updateLoginLimit();
render();
action(async () => {
  const callbackParams=new URLSearchParams(location.hash.slice(1));
  const hash=callbackParams.has('access_token')||callbackParams.has('error')?location.hash:'';
  // Remove tokens da URL mesmo se faltar configuração do projeto.
  if (hash) history.replaceState(null,'',location.pathname+location.search);
  cloud=createCloud(supabaseConfig);
  if (hash) {
    if (new URLSearchParams(hash.slice(1)).has('error')) throw new Error('Link inválido ou expirado. Solicite outro em “Reenviar confirmação de e-mail” ou “Esqueci a senha”.');
    await cloud.acceptLink(hash);
    if (new URLSearchParams(hash.slice(1)).get('type') === 'recovery') {
      showAuthScreen('recovery');
      authMessage('Escolha uma nova senha para sua conta.');
      return;
    }
    if (new URLSearchParams(hash.slice(1)).get('type') === 'signup') {
      // A confirmação valida o link, mas o usuário entra explicitamente pelo formulário.
      // logout sempre descarta a sessão local, mesmo se o servidor estiver indisponível.
      await cloud.logout().catch(() => {});
      showAuthScreen('login', false);
      showAccount();
      authMessage('E-mail confirmado! Sua conta está ativa. Informe seu e-mail e senha para entrar.');
      return;
    }
    showAccount(); await refresh();
  } else showAuthScreen('login', false);
});
