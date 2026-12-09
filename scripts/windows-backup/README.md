# Backup administrativo no Windows
A rotina roda no SEU computador. Enviar estes arquivos ao GitHub não instala nem ativa tarefas no Windows. Não informe credenciais pelo chat.

## Requisitos
- Windows com PowerShell 5.1 (o Windows PowerShell padrão).
- Node.js 22 ou superior: https://nodejs.org/
- Docker Desktop instalado, configurado com containers Linux e aberto: https://docs.docker.com/desktop/setup/install/windows-install/
- Supabase CLI nativa, disponível como supabase.exe no PATH: https://supabase.com/docs/guides/local-development/cli/getting-started
  Use uma versão estável e anote a versão instalada. Não é necessário instalar CLI via npm global. Confirme os comandos com supabase --help e supabase db dump --help. O instalador interrompe se os parâmetros necessários não existirem.
- A senha do BANCO do projeto, não a senha de login do site nem a chave pública.

Não é necessário Git: no repositório clique Code → Download ZIP e extraia.
Não contrate serviços ou troque o plano Supabase para instalar esta rotina. Confira os termos/licenciamento das ferramentas conforme seu uso.

## Instalação
1. Abra Docker Desktop e aguarde o motor iniciar.
2. No Windows PowerShell confira:
   node.exe --version
   supabase.exe --version
   docker.exe info
3. Entre na pasta extraída scripts\windows-backup. Pela barra de endereço do Explorador, digite powershell e pressione Enter.
4. Execute:
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Install-Backup.ps1 -Time "18:00"

ExecutionPolicy Bypass vale apenas para esse processo, sem alterar a política global do Windows. Políticas da organização podem bloquear a execução; não tente contorná-las. Leia os scripts antes de executá-los.

5. Abra https://supabase.com/dashboard/project/rrannyontvtzrnpcjwrl?showConnect=true
   Em Connect → Session pooler, copie a URI com [YOUR-PASSWORD] ainda como marcador. Escolha porta 5432, não Transaction pooler/6543.
6. Cole a URI somente no instalador local. A senha é pedida separadamente sem aparecer na tela. Crie e confirme uma senha forte, de no mínimo 16 caracteres, para criptografar os arquivos. Guarde essa senha em um gerenciador de senhas fora deste computador.
7. O instalador faz o PRIMEIRO BACKUP REAL antes de criar a tarefa. Só a mensagem final "Instalado" confirma que a tarefa foi registrada.
   Se a exportação falhar, o agendamento não é registrado. Não considere uma instalação incompleta como proteção ativa.

Escolhemos 18h, no horário do seu Windows. Pode alterar -Time para outro horário HH:mm. O Windows precisa estar ligado, o usuário que instalou precisa estar com sessão aberta (tela bloqueada pode funcionar), com internet e Docker disponível. Não funciona com usuário desconectado. O agendador tenta executar depois de um horário perdido, quando as condições permitirem. Não acorda nem liga um computador desligado.

## Onde ficam os arquivos
- Scripts e configuração privados: %LOCALAPPDATA%\ZelowyMoneyBackup
- Cópias criptografadas: %USERPROFILE%\ZelowyMoneyBackups
- Resultado da última execução: %LOCALAPPDATA%\ZelowyMoneyBackup\status.json
- Histórico: %LOCALAPPDATA%\ZelowyMoneyBackup\history.log
- Tarefa: ZelowyMoney-BackupDiario

Credenciais são protegidas por DPAPI do Windows, vinculadas ao usuário e computador que fizeram a instalação. Não são gravadas no repositório ou na linha de comando do agendamento. Isso não protege contra malware executando com sua conta, administrador local ou computador já comprometido.
Scripts são copiados para uma pasta estável: mudar ou apagar a pasta onde você extraiu o ZIP não quebra a tarefa.
Uma segunda instalação é bloqueada para não trocar a senha e tornar cópias antigas inacessíveis.

## O que cada execução faz
- Exporta papéis, esquema e dados em três etapas com a CLI oficial Supabase (aplica filtros próprios de Supabase).
- Agrupa SQLs e manifesto com hashes SHA-256 em ZIP.
- Protege o ZIP com AES-256-GCM e senha derivada via PBKDF2-SHA256, com salt e IV aleatórios.
- Decifra para descarte e compara o hash antes de publicar o arquivo .zmb.
- Mantém as últimas 14 cópias, excluindo as mais antigas somente depois de concluir uma nova cópia válida.
- Remove a pasta temporária no término normal ou em erro tratado.
- Registra sucesso/falha e devolve código de erro ao Agendador; tenta novamente até três vezes, com intervalo de 15 minutos.

Os SQLs e ZIP temporários ficam sem criptografia em pasta com acesso restrito até o processo terminar. Use criptografia do disco quando disponível. Uma queda de energia/interrupção forçada pode deixar pastas work-*; examine e remova essas pastas privadas após confirmar que não há execução ativa. Apagar arquivo não é apagamento seguro de SSD.
Exportações de papéis/esquema/dados são etapas separadas: não altere o esquema do banco durante a execução. A verificação criptográfica não comprova que um banco completo pode ser restaurado.

## Conferir o funcionamento
Abra Agendador de Tarefas → Biblioteca → ZelowyMoney-BackupDiario.
Clique Executar para um teste e confira Último Resultado (0x0), status.json com success=true, data recente e novo arquivo .zmb.
Se o resultado for diferente de zero, preserve as cópias antigas e confira requisitos/conexão. Os logs intencionalmente não armazenam saída bruta da CLI, para não expor segredos. Não há alerta remoto ou por e-mail configurado.
Faça uma conferência regular: computador desligado não consegue avisar que não executou.

## Abrir uma cópia (sem restaurar produção)
O .zmb administrativo não é o JSON de backup de uma conta e não deve ser importado pelo site.
Na pasta scripts\windows-backup:
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Unlock-Backup.ps1 -File "C:\caminho\backup.zmb" -OutputZip "C:\pasta-privada\recuperacao.zip"
A pasta de saída deve existir, ser privada e o arquivo de saída não pode existir. A senha será pedida sem aparecer na tela.
Extraia o ZIP e confira os hashes de manifest.json. Ele contém roles.sql, schema.sql e data.sql.
Restaure SOMENTE em um ambiente Supabase isolado e compatível seguindo:
https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
Depois valide login, totais, metas, parcelas, RLS e contagens antes de considerar o processo recuperável. Não foi feita restauração administrativa de dados reais nesta entrega.

## Limites e cópia externa
SQL inclui dados de autenticação e dados financeiros: não envie por chat, e-mail aberto nem GitHub.
Não inclui objetos binários do Storage, configuração SMTP/OAuth, segredos JWT/API, DNS ou arquivos de Edge Functions. Esses itens precisam de plano separado. Senhas de papéis personalizados também podem precisar ser redefinidas.
Guarde periodicamente arquivos .zmb em destino externo PRIVADO (outro disco ou armazenamento privado). Esta versão não configura sincronização externa. Guardar tudo no mesmo computador não protege contra perda/roubo/defeito do dispositivo.
Senha do backup perdida impede recuperar as cópias em outro computador.
Recuperação do banco depende de um ensaio de restauração; os testes automatizados desta entrega não usam credenciais reais.

## Alterar horário ou desativar
Use o Agendador para alterar o gatilho ou desabilitar a tarefa. Não é preciso apagar backups.
Se mudar a senha do banco, a credencial DPAPI precisa ser atualizada localmente. Não reinstale às cegas e não troque a senha de criptografia sem guardar a anterior.
Se uma primeira instalação falhar antes de criar a tarefa, preserve .zmb já criados e sua senha. Depois renomeie a pasta %LOCALAPPDATA%\ZelowyMoneyBackup para guardar a tentativa e execute o instalador novamente. Ele pode criar cópias com outra senha se você escolher outra; mantenha registro de qual senha corresponde a cada conjunto.
