import {categoriesByType} from './finance.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validRecurringDate(value) {
  return typeof value==='string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
}
export function recurringDate(start,frequency,index=0) {
  if(!validRecurringDate(start)||!['weekly','monthly','yearly'].includes(frequency)||!Number.isInteger(index)||index<0||index>521722)throw new Error('Agenda recorrente inválida.');
  if(frequency==='weekly'){
    const date=new Date(start+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+index*7);
    return date.getUTCFullYear()>9999 ? null : date.toISOString().slice(0,10);
  }
  const [year,month,day]=start.split('-').map(Number);
  const absolute=year*12+month-1+index*(frequency==='yearly'?12:1);
  const y=Math.floor(absolute/12),m=absolute%12+1;
  if(y>9999)return null;
  const leap=y%4===0&&(y%100!==0||y%400===0);
  const last=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][m-1];
  return String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0')+'-'+String(Math.min(day,last)).padStart(2,'0');
}
export function validateRecurring(rule) {
  if(!rule||!uuid.test(rule.id)||typeof rule.description!=='string'||!rule.description.trim()||rule.description.trim().length>120)throw new Error('Informe uma descrição de até 120 caracteres.');
  if(!Number.isSafeInteger(rule.amount)||rule.amount<=0)throw new Error('Informe um valor maior que zero.');
  if(!categoriesByType.expense.includes(rule.category))throw new Error('Categoria de despesa inválida.');
  if(!['weekly','monthly','yearly'].includes(rule.frequency))throw new Error('Frequência inválida.');
  if(!validRecurringDate(rule.start_date)||rule.start_date<'2000-01-01'||(rule.end_date!=null&&(!validRecurringDate(rule.end_date)||rule.end_date<rule.start_date)))throw new Error('Informe um período válido, a partir do ano 2000.');
  if(typeof rule.active!=='boolean'||!Number.isInteger(rule.next_index)||rule.next_index<0||rule.next_index>521722)throw new Error('Estado de recorrência inválido.');
  return {id:rule.id,description:rule.description.trim(),amount:rule.amount,category:rule.category,frequency:rule.frequency,start_date:rule.start_date,end_date:rule.end_date||null,active:rule.active,next_index:rule.next_index};
}
export function recurringState(rule,today) {
  const next=recurringDate(rule.start_date,rule.frequency,rule.next_index);
  if(!rule.active)return {label:'Pausada',next:null};
  if(!next||(rule.end_date&&next>rule.end_date))return {label:'Concluída',next:null};
  return {label:next<=today?'Lançamentos pendentes':'Ativa',next};
}
