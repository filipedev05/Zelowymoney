import {validatePayment, realizedEntries} from './payments.js';
import {validateCredit, calculateInstallments} from './installments.js';
export const categoriesByType = {"expense": ["Alimentação", "Moradia", "Transporte", "Saúde", "Lazer", "Supermercado", "Restaurantes e delivery", "Combustível", "Manutenção do veículo", "Educação", "Assinaturas e serviços", "Contas da casa", "Compras pessoais", "Pets", "Viagens", "Impostos e taxas", "Dívidas e empréstimos", "Investimentos", "Outros"], "income": ["Salário", "Renda extra", "Freelance", "Comissões", "Vendas", "Aluguéis recebidos", "Rendimentos", "Benefícios", "Presentes recebidos", "Investimentos", "Outros"]};
export const categories = ["Alimentação", "Moradia", "Transporte", "Saúde", "Lazer", "Salário", "Investimentos", "Outros", "Supermercado", "Restaurantes e delivery", "Combustível", "Manutenção do veículo", "Educação", "Assinaturas e serviços", "Contas da casa", "Compras pessoais", "Pets", "Viagens", "Impostos e taxas", "Dívidas e empréstimos", "Renda extra", "Freelance", "Comissões", "Vendas", "Aluguéis recebidos", "Rendimentos", "Benefícios", "Presentes recebidos"];
export function entryCategories(type, currentCategory = '') {
  const options = [...(categoriesByType[type] || [])];
  // Mantém a categoria original ao editar lançamentos anteriores à separação por tipo.
  if (categories.includes(currentCategory) && !options.includes(currentCategory)) options.push(currentCategory);
  return options;
}
export function validateEntry(entry) {
  if (!entry.description?.trim() || entry.description.trim().length > 120) throw new Error('Informe uma descrição de até 120 caracteres.');
  if (!['income', 'expense'].includes(entry.type)) throw new Error('Tipo inválido.');
  if (!Number.isSafeInteger(entry.amount) || entry.amount <= 0) throw new Error('Informe um valor válido maior que zero.');
  if (!categories.includes(entry.category)) throw new Error('Categoria inválida.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date) || !Number.isFinite(Date.parse(entry.date)) || new Date(entry.date).toISOString().slice(0, 10) !== entry.date) throw new Error('Informe uma data válida.');
  const credit=entry.credit?validateCredit(entry.credit):null;
  if(credit) {
    const plan=calculateInstallments({cashAmount:credit.cash_amount,count:credit.count,mode:credit.mode,rate:credit.rate,finalAmount:credit.total_amount,firstDate:credit.first_date});
    if(entry.type!=='expense'||entry.amount!==plan.amounts[credit.number-1]||entry.date!==plan.dates[credit.number-1])throw new Error('Parcela inconsistente com a compra.');
  }
  const recurring=entry.recurring_id!=null||entry.recurring_date!=null;
  if(recurring && (credit||entry.type!=='expense'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entry.recurring_id)||typeof entry.recurring_date!=='string'||!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(entry.recurring_date)||!Number.isFinite(Date.parse(entry.recurring_date))||new Date(entry.recurring_date).toISOString().slice(0,10)!==entry.recurring_date))throw new Error('Vínculo de despesa recorrente inválido.');
  return {id:entry.id,description:entry.description.trim(),type:entry.type,amount:entry.amount,category:entry.category,date:entry.date,...(credit?{credit}:{}),...(recurring?{recurring_id:entry.recurring_id,recurring_date:entry.recurring_date}:{}),...validatePayment(entry)};
}
export function summarize(entries) {
  entries=realizedEntries(entries);
  const income = entries.filter(e => e.type === 'income').reduce((sum, e) => sum + e.amount, 0);
  const expense = entries.filter(e => e.type === 'expense').reduce((sum, e) => sum + e.amount, 0);
  return {income, expense, balance: income - expense};
}
export function parseAmount(value) {
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(value.trim())) throw new Error('Use um valor como 125,50, sem separador de milhar.');
  return Math.round(Number(value.replace(',', '.')) * 100);
}

export function categoryTotals(entries, type) {
  entries=realizedEntries(entries);
  return categories.map(category => ({category, amount: entries.filter(e => e.type === type && e.category === category).reduce((sum, e) => sum + e.amount, 0)})).filter(e => e.amount > 0);
}
export function monthlyEvolution(entries, endMonth) {
  entries=realizedEntries(entries);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(endMonth)) return [];
  const [year, month] = endMonth.split('-').map(Number);
  const end = year * 12 + month - 1;
  return Array.from({length:12}, (_, i) => {
    const index = end - 11 + i;
    const key = `${String(Math.floor(index / 12)).padStart(4,'0')}-${String(index % 12 + 1).padStart(2,'0')}`;
    return {month:key, ...summarize(entries.filter(e => e.date.startsWith(key)))};
  });
}
