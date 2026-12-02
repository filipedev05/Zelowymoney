const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function cents(value) { if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Informe um valor válido maior que zero.'); return value; }
function validDate(value) {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value) throw new Error('Data da primeira parcela inválida.');
}
export function installmentDate(first, offset) {
  validDate(first);
  const [y,m,d]=first.split('-').map(Number);
  const index=y*12+m-1+offset, year=Math.floor(index/12), month=index%12+1;
  if (year>9999 || year<1) throw new Error('As parcelas ultrapassam o período permitido.');
  const leap=year%4===0&&(year%100!==0||year%400===0);
  const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
  return String(year).padStart(4,'0')+'-'+String(month).padStart(2,'0')+'-'+String(Math.min(d,days[month-1])).padStart(2,'0');
}
export function calculateInstallments({cashAmount,count,mode='none',rate=0,finalAmount,firstDate}) {
  cents(cashAmount); validDate(firstDate);
  if (!Number.isInteger(count)||count<1||count>60) throw new Error('Escolha de 1 a 60 parcelas.');
  let total=cashAmount, regular;
  if (mode==='rate') {
    if (!Number.isFinite(rate)||rate<0||rate>100) throw new Error('Informe uma taxa mensal entre 0% e 100%.');
    const i=rate/100;
    regular=Math.round(i===0?cashAmount/count:cashAmount*i/(-Math.expm1(-count*Math.log1p(i))));
    total=regular*count;
  } else if(mode==='total') {
    total=cents(finalAmount);
    if(total<cashAmount)throw new Error('O valor final não pode ser menor que o valor à vista.');
  } else if(mode!=='none')throw new Error('Modalidade de juros inválida.');
  cents(total);
  if(total<cashAmount)total=cashAmount;
  regular=Math.floor(total/count);
  if(regular<1)throw new Error('O valor é pequeno demais para essa quantidade de parcelas.');
  const amounts=Array.from({length:count},(_,i)=>i===count-1?total-regular*(count-1):regular);
  const dates=amounts.map((_,i)=>installmentDate(firstDate,i));
  return {cashAmount,total,interest:total-cashAmount,count,amounts,dates,mode,rate:mode==='rate'?rate:0,firstDate};
}
export function validateCredit(c) {
  if(!c || !uuid.test(c.purchase_id)||!Number.isInteger(c.count)||c.count<1||c.count>60||!Number.isInteger(c.number)||c.number<1||c.number>c.count)throw new Error('Dados de parcelamento inválidos.');
  const plan=calculateInstallments({cashAmount:c.cash_amount,count:c.count,mode:c.mode,rate:c.rate,finalAmount:c.total_amount,firstDate:c.first_date});
  if(plan.total!==c.total_amount)throw new Error('Total do parcelamento inválido.');
  return {purchase_id:c.purchase_id,number:c.number,count:c.count,cash_amount:c.cash_amount,total_amount:c.total_amount,mode:c.mode,rate:plan.rate,first_date:c.first_date};
}
export function buildCreditEntries(plan, {purchaseId,description,category}, makeId) {
  if(!uuid.test(purchaseId))throw new Error('Identificador da compra inválido.');
  return plan.amounts.map((amount,i)=>({id:makeId(),description,type:'expense',amount,category,date:plan.dates[i],credit:validateCredit({purchase_id:purchaseId,number:i+1,count:plan.count,cash_amount:plan.cashAmount,total_amount:plan.total,mode:plan.mode,rate:plan.rate,first_date:plan.firstDate})}));
}
