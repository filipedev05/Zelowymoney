export function validPaymentDate(value) {
  return typeof value==='string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
}
export function isSettled(entry){return (entry.payment_status??'settled')==='settled';}
export function effectiveDate(entry){return isSettled(entry)?(entry.settled_date||entry.date):entry.date;}
export function effectiveAmount(entry){return isSettled(entry)?(entry.settled_amount??entry.amount):entry.amount;}
export function validatePayment(entry){
  const status=entry.payment_status??'settled',date=entry.settled_date??null,amount=entry.settled_amount??null;
  if(!['pending','settled'].includes(status))throw new Error('Situação da conta inválida.');
  if((date===null)!==(amount===null))throw new Error('Informe a data e o valor realizado juntos.');
  if(status==='pending'&&(date!==null||amount!==null))throw new Error('Contas pendentes não podem ter pagamento ou recebimento informado.');
  if(date!==null&&(!validPaymentDate(date)||!Number.isSafeInteger(amount)||amount<=0))throw new Error('Data ou valor realizado inválido.');
  return entry.payment_status===undefined&&date===null&&amount===null?{}:{payment_status:status,settled_date:date,settled_amount:amount};
}
export function realizedEntries(entries){
  return entries.filter(isSettled).map(e=>({...e,date:effectiveDate(e),amount:effectiveAmount(e)}));
}
function sum(entries,type){return entries.filter(e=>e.type===type).reduce((total,e)=>total+e.amount,0);}
export function paymentSummary(entries,month,today){
  const realized=realizedEntries(entries).filter(e=>e.date.startsWith(month));
  const pending=entries.filter(e=>!isSettled(e));
  const monthPending=pending.filter(e=>e.date.startsWith(month));
  const income=sum(realized,'income'),expense=sum(realized,'expense');
  const payable=sum(monthPending,'expense'),receivable=sum(monthPending,'income');
  const overdue=pending.filter(e=>e.date<today);
  return {income,expense,balance:income-expense,payable,receivable,forecast:income-expense+receivable-payable,overdueCount:overdue.length,overduePayable:sum(overdue,'expense'),overdueReceivable:sum(overdue,'income')};
}
export function paymentLabel(entry,today){
  if(isSettled(entry))return entry.type==='income'?'Recebida':'Paga';
  return (entry.type==='income'?'A receber':'A pagar')+(entry.date<today?' · Vencida':'');
}
export function filterAccounts(entries,{month,status='all',type='all',query='',today}){
  const last=new Date(today+'T12:00:00Z');last.setUTCDate(last.getUTCDate()+7);const nextWeek=last.toISOString().slice(0,10);
  const normalized=query.toLocaleLowerCase('pt-BR');
  return entries.filter(e=>{
    if(type!=='all'&&e.type!==type)return false;
    if(!((e.description+' '+e.category).toLocaleLowerCase('pt-BR').includes(normalized)))return false;
    if(status==='overdue')return !isSettled(e)&&e.date<today;
    if(status==='upcoming')return !isSettled(e)&&e.date>=today&&e.date<=nextWeek;
    const inPeriod=e.date.startsWith(month)||(isSettled(e)&&effectiveDate(e).startsWith(month));
    return inPeriod&&(status==='all'||(status==='settled'?isSettled(e):!isSettled(e)));
  }).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
}
