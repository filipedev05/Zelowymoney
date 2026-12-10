# Contas a pagar e receber
## Comportamento
Cada movimentação mantém valor previsto (amount), vencimento (date), situação (payment_status) e, quando confirmada, valor efetivo (settled_amount) e data efetiva (settled_date).
A confirmação atualiza o mesmo ID. Não cria uma segunda despesa ou receita, não movimenta dinheiro e não se conecta ao banco.
A conta é considerada totalmente quitada/recebida após a confirmação. Pagamentos parciais, múltiplos recebimentos, juros automáticos de atraso e conciliação bancária não fazem parte desta versão.
Valor efetivo pode diferir do previsto, por exemplo com desconto ou acréscimo. As parcelas de cartão preservam os metadados de cálculo previstos; o valor pago é separado.

## Histórico e novos registros
Todos os registros que existiam na migração permanecem realizados, usando data e valor originais. Não há reclassificação automática de histórico.
Novas movimentações do formulário começam pendentes. É possível escolher Já paga/recebida e preencher realização.
Novas parcelas e novas ocorrências de despesas recorrentes começam pendentes. Programações existentes continuam gerando ao abrir/atualizar a plataforma.
Desfazer pagamento/recebimento devolve a conta para pendente e remove data/valor efetivos; a confirmação na interface explica isso. Não há histórico de versões de realizações nesta etapa.
Para recalcular uma compra com parcelas realizadas, é preciso desfazer os pagamentos dessas parcelas antes. A função no banco bloqueia substituição de compra com parcelas realizadas.
Excluir uma compra ainda exclui todas as parcelas, mediante confirmação. Excluir um lançamento recorrente mantém a programação, sem regenerar aquela ocorrência.

## Saldos, gráficos e metas
Saldo realizado do mês = receitas recebidas menos despesas pagas, pela data e valor efetivos.
Saldo previsto do mês = saldo realizado + contas a receber pendentes com vencimento no mês - contas a pagar pendentes com vencimento no mês.
Os saldos não são acumulados e não representam automaticamente o dinheiro disponível em conta bancária. Pendências vencidas de outros meses são mostradas no aviso global, mas não somadas ao previsto do mês selecionado.
Exemplo: receita recebida de R$ 1.000 e conta pendente de R$ 700 no mês resultam em R$ 1.000 realizados e R$ 300 previstos. Ao pagar os R$ 700 nesse mês, passam a R$ 300 realizados e R$ 300 previstos.
Gráficos e metas de gasto usam somente pagamentos/recebimentos efetivos. Metas de economia continuam usando o valor reservado informado pelo usuário.
Uma conta com vencimento em dezembro e paga em janeiro afeta o realizado de janeiro. A previsão original permanece consultável.

## Lista e filtros
Filtros por tipo, situação e busca por descrição/categoria. A lista do período inclui vencimentos e realizações no mês; o registro pode aparecer em dois períodos, mas só afeta o realizado no mês efetivo.
Filtros Vencidas e Próximos 7 dias ignoram o mês selecionado e abrangem todos os períodos, como indicado nos rótulos.
Vencida significa pendente com vencimento anterior a hoje; vencimento hoje ainda não é atraso. O filtro de próximos vencimentos inclui hoje até hoje+7 dias.
A interface usa o calendário local do navegador; o servidor valida confirmações até o dia atual em America/Sao_Paulo. Usuários em outro fuso podem precisar selecionar a data correspondente.

## Backup e segurança
Conteúdo do backup completo passa para versão 3, preservando situação, datas/valores efetivos e recorrências. Versões 1 e 2 continuam aceitas; registros sem os novos campos são realizados por compatibilidade.
Restauração é aditiva: mantém os registros atuais, inclusive suas situações. Não reabre automaticamente contas já confirmadas.
O backup administrativo Windows inclui as novas colunas automaticamente.
O RPC set_entry_payment usa auth.uid(), SECURITY INVOKER e RLS, validando data e valor e sem criar registros. A forma composta retornada pelo PostgREST é normalizada no cliente.
schema.sql contém a atualização completa. Para banco já existente, accounts-payable.sql aplica a mudança em uma transação.
Os arquivos avulsos de recorrências, parcelas e backup dependem dessa atualização e não devem ser usados para reverter a versão de um banco.

## Verificação
test/payments.test.js verifica saldos, datas, valores, filtros, gráficos, metas e compatibilidade.
test/accounts-security.sql usa duas contas fictícias em transação revertida e verifica confirmação idempotente, previsão preservada, desfazer, campos inválidos, novas recorrências pendentes, parcelas, backup e isolamento entre contas.
O teste real de interface no navegador depende de ambiente disponível. Testes automatizados e ensaio no banco não substituem essa validação visual.
