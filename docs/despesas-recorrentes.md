# Despesas recorrentes
A seção Despesas recorrentes permite programar despesas semanais, mensais e anuais. Não há pagamento bancário ou fatura de cartão nessa funcionalidade.

## Uso
Cadastre descrição, valor de cada lançamento, categoria, primeiro vencimento e término opcional. Vencimentos até hoje (inclusive o término) são gerados ao abrir/atualizar a plataforma ou após salvar a programação.
Início no passado cria os vencimentos pendentes; a interface pede confirmação. O ano inicial mínimo é 2000.
O padrão usa o dia original: 31/jan → 28/fev → 31/mar; uma recorrência anual iniciada em 29/fev volta ao dia 29 nos próximos anos bissextos.
A referência do servidor é America/Sao_Paulo. Não são feitos ajustes de feriados ou dias úteis.
Datas futuras não aparecem como despesas até vencerem e serem geradas.

## Alterar e pausar
Editar a programação afeta somente os lançamentos ainda não gerados, inclusive pendências que ainda não tenham sido processadas. Não reescreve despesas existentes.
Início e frequência são fixos após o cadastro: pause a programação e crie outra para alterar esses campos.
Pausar mantém o histórico. Ao retomar, datas anteriores ao dia da retomada são ignoradas; um vencimento no próprio dia ainda pode ser gerado.
Encerrar pelo término opcional impede novos vencimentos depois da data escolhida.
Na lista de movimentações, despesas geradas são identificadas como Despesa recorrente. Editar ou excluir uma movimentação afeta somente aquela ocorrência. Excluir uma ocorrência não a faz reaparecer na próxima atualização; a programação permanece.
As programações são preservadas para manter os vínculos do histórico; não há exclusão permanente de agenda pela interface nesta versão.

## Geração e segurança
A geração é feita no banco por função SECURITY INVOKER com RLS, identidade derivada de auth.uid() e bloqueio por conta.
A chave única (user_id, recurring_id, recurring_date) impede duplicação mesmo se duas abas atualizarem.
A chave estrangeira composta impede vincular um lançamento à programação de outro usuário.
Até 2.000 vencimentos são processados por atualização. Se houver mais, a interface pede outra atualização. O cadastro pela função aceita até 100 programações por conta.
Não há cron ou processamento em segundo plano: com o site fechado, as ocorrências permanecem pendentes até o próximo acesso. Não há marcação de pago/pendente ou envio de lembretes nesta etapa.

## Backup
Backups completos passam a usar conteúdo versão 2, incluindo recurring e os vínculos de cada lançamento. O arquivo protegido mantém o mesmo formato externo.
Arquivos completos antigos (versão 1) continuam aceitos.
A restauração insere programações ausentes antes dos lançamentos e preserva versões atuais da agenda e seu progresso; não duplica ocorrências.
O backup administrativo Windows, que exporta o banco, inclui a nova tabela automaticamente.
Arquivos JSON avulsos de lançamentos não substituem backup completo da agenda.

## Aplicação e testes
supabase/recurring-expenses.sql cria tabela, índices, RLS, funções e atualiza funções de backup. schema.sql inclui a mesma atualização para instalações novas.
test/recurring-security.sql usa contas e registros temporários dentro de transação revertida. Verifica calendário, término, idempotência, exclusão, edição sem alterar histórico, pausa/retomada, backup e separação entre contas.
Os testes Node cobrem calendário, validação, estados e contrato do cliente REST. A publicação só deve ser considerada funcional com as mudanças do banco aplicadas.
