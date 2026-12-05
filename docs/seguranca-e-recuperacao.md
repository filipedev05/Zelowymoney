# Segurança e recuperação — Zelowy Money
Revisão de 5 de dezembro de 2026. Projeto Supabase rrannyontvtzrnpcjwrl, plano Free.

## O que foi verificado
- entries e goals têm RLS habilitada e forçada. SELECT, INSERT, UPDATE e DELETE limitam o proprietário por auth.uid() = user_id. UPDATE também exige WITH CHECK.
- anon não tem leitura das tabelas nem execução das funções de compras e backup.
- As funções públicas do projeto usam SECURITY INVOKER com search_path definido.
- A chave no cliente é pública; senhas e tokens administrativos não são necessários para os backups da conta.
- O banco tinha políticas de UPDATE, mas faltava o GRANT correspondente nas duas tabelas. A atualização concede UPDATE a authenticated mantendo RLS.
- O diagnóstico do Supabase indica proteção contra senhas vazadas desativada. Esse recurso é oferecido a partir do plano Pro; não houve mudança de plano nem cobrança. Referência: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection
- A configuração administrativa de Auth não é editável pelo conector atual. O bloqueio de três tentativas na interface não substitui rate limiting no servidor.

## Backup da conta
Na seção Segurança e recuperação dos seus dados:
1. Escolha uma senha forte com ao menos 10 caracteres e confirme.
2. Baixe o arquivo JSON protegido. Confira que o download terminou e guarde em armazenamento privado fora do computador/celular original.
3. Guarde a senha num gerenciador de senhas, separada do arquivo.
4. Para restaurar, entre na mesma conta, selecione o arquivo e informe a senha.
5. Confira a data e as quantidades antes de confirmar.

O snapshot inclui lançamentos de todos os períodos, metadados das compras parceladas e metas. Não inclui senha de login, sessão, conta de autenticação, configuração de SMTP ou arquivos do Storage.
O servidor exporta os dados da conta em uma única instrução SQL; o navegador protege o arquivo com AES-256-GCM, chave derivada por PBKDF2-SHA256 (310.000 iterações), salt e IV aleatórios. A senha do arquivo não é enviada ao servidor nem salva no navegador.
A interface aceita até 10.000 registros de cada tipo, conteúdo original de até 7 MB e arquivo protegido de até 10 MB. Contas maiores precisam de uma estratégia administrativa.
Senha perdida não pode ser recuperada. O nome e o formato do arquivo continuam visíveis.
Arquivos antigos dos botões de exportação continuam sendo JSON sem criptografia.

## Comportamento da restauração
É aditiva: recupera IDs ausentes, sem apagar ou substituir registros atuais.
Se a compra parcelada já existir por purchase_id, nenhuma parcela dessa compra no arquivo é adicionada. Isso evita duplicar compras editadas; também significa que este processo não repara parcelas ausentes de uma compra que ainda existe.
Uma falha em qualquer INSERT reverte lançamentos e metas do lote. Repetir a restauração não duplica os mesmos IDs. O proprietário é definido a partir de auth.uid(), não de valores das linhas do arquivo.
Uma restauração de conta não reverte edições erradas em registros que ainda existem. Nesse caso é necessário corrigir o registro ou ter um processo administrativo de recuperação de versões.
O fluxo é MANUAL: não há cópia automática em segundo plano nem garantia de download concluído.

## Backup administrativo do projeto — ainda pendente
No Free, o Supabase recomenda exportações regulares com CLI e cópias fora do projeto. Backups diários acessíveis no painel são disponibilizados nos planos pagos. Não foi ativado serviço pago.
Referência: https://supabase.com/docs/guides/platform/backups

O backup de cada usuário NÃO substitui o backup administrativo. Para recuperar uma pane do projeto inteiro, é necessário preservar banco, contas Auth, políticas, funções e configurações necessárias. Storage e configurações de provedores precisam de tratamento próprio.
Próximos passos do responsável:
- Em um computador confiável, seguir o guia oficial de backup/restore via CLI: https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
- Conferir a versão e os comandos por supabase --help e supabase db dump --help.
- Exportar papéis, esquema e dados conforme o guia, usando as credenciais diretamente no ambiente privado.
- Proteger os dumps com criptografia, guardar fora do Supabase e manter múltiplas versões. Uma rotina diária limita a perda potencial ao intervalo desde a última cópia bem-sucedida.
- Não gravar dumps, senhas ou chaves administrativas no repositório público ou em artefatos públicos de CI.
- Monitorar cada execução: arquivo vazio ou tarefa agendada existente não comprovam sucesso.
- Ensaiar a restauração em ambiente isolado e confirmar autenticação, totais, metas, parcelas e RLS antes de considerar essa camada pronta.

Nenhuma cópia administrativa de usuários reais foi extraída nesta revisão. Não foi escolhido um destino privado, configurado agendamento ou testada restauração de toda a plataforma.

## Testes
SQL com duas contas temporárias dentro de transação revertida: edição própria; bloqueio de leitura/edição/exclusão entre contas; bloqueio de troca de proprietário; exportação restrita; restauração de lançamentos e metas; repetição sem duplicação; erro com rollback do lote; preservação de compra editada.
As contas e registros temporários são descartados por ROLLBACK. Dados reais não são alterados nos testes.
Testes Node em test/backup.test.js cobrem senha correta/incorreta, arquivo adulterado, IV/salt aleatórios e validação do conteúdo. O teste SQL reproduzível está em test/security-restore.sql.
