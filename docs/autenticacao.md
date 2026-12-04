# Cadastro e recuperação de senha — operação
Este guia complementa a apresentação do Supabase e documenta a configuração da Zelowy Money.

## Situação desta atualização
O código possui cadastro, entrada, reenvio de confirmação com intervalo de 60 segundos nesta aba e recuperação com confirmação da nova senha. A API continua responsável pelos limites de envio. Falhas do serviço não são apresentadas como sucesso.

O endereço público configurado no código é:
https://filipedev05.github.io/Zelowymoney/

O conector utilizado nesta atualização permite consultar banco e diagnósticos, mas não ler ou alterar a configuração administrativa de Auth/SMTP. Portanto, configurações abaixo e entrega real NÃO foram verificadas. Nenhuma configuração de SMTP foi aplicada por esta atualização.

## 1. Remetente e provedor
O envio padrão do Supabase é para testes e restringe os destinatários aos membros da equipe. Para atender ao público, configure SMTP próprio ou um Send Email Hook.
Recomendação para a marca: registrar um domínio disponível, criar conta em um provedor de e-mail transacional e autenticar o domínio conforme as instruções dele. Resend é uma opção compatível; disponibilidade, limites e preços devem ser conferidos no provedor.
O domínio de envio pode ser diferente do endereço do site; o site pode continuar no GitHub Pages. Não é necessário contratar hospedagem de site ou um servidor de e-mail para usar um provedor transacional.
Configure DKIM, SPF e DMARC conforme o provedor. Não crie dois registros SPF no mesmo nome. Use um remetente autenticado, por exemplo contas@SEU-DOMINIO, e desative rastreamento de cliques nos links de autenticação quando disponível.
Nunca coloque credenciais SMTP, senha de aplicativo, service_role, sb_secret ou token administrativo no GitHub ou no chat.

## 2. Configuração no painel
Abra https://supabase.com/dashboard/project/rrannyontvtzrnpcjwrl/auth/smtp
Habilite Custom SMTP somente depois de obter host, porta, usuário, senha e remetente do provedor. Nome do remetente: Zelowy Money. Preencha as credenciais diretamente no painel e salve.
Em Authentication → Rate Limits, ajuste os limites conforme a capacidade do provedor. O intervalo da interface não substitui proteção no servidor.
Em Authentication → Sign In / Providers → Email, mantenha confirmação de e-mail habilitada.
SMTP não é configurado por schema.sql nem por consultas ao banco.

## 3. Redirecionamento
Abra https://supabase.com/dashboard/project/rrannyontvtzrnpcjwrl/auth/url-configuration
Defina Site URL e adicione à lista Redirect URLs, exatamente:
https://filipedev05.github.io/Zelowymoney/

Respeite maiúsculas e a barra final. Não use localhost como Site URL de produção e evite curingas. O código já envia esse retorno no cadastro, recuperação e reenvio, mas a lista do servidor precisa permiti-lo; caso contrário, o Supabase pode usar o Site URL como alternativa.
Os modelos de e-mail devem usar {{ .ConfirmationURL }} no botão, para verificar o token antes de voltar ao site. Não substitua por um link direto ao site.
Modelos simples em português estão em supabase/email-templates/. Eles devem ser colados manualmente em Authentication → Emails → Templates; não são aplicados automaticamente pelo GitHub.

## 4. Verificação real após configurar
Use dois endereços de teste que você controla, fora da equipe do projeto.
1. Crie uma conta e verifique entrega na caixa de entrada e spam; observe o registro de envio no provedor.
2. Antes de confirmar, tente entrar: a conta deve ser bloqueada como não confirmada.
3. Use Reenviar confirmação, aguarde o intervalo e confirme pelo link mais recente.
4. O link deve passar pelo endpoint de verificação Supabase e terminar no site público, na tela de entrada.
5. Entre, cadastre um registro e saia.
6. Abra Esqueci a senha, informe o e-mail e confira entrega.
7. Abra o link: deve aparecer Redefina sua senha. Senhas diferentes nos dois campos não devem salvar.
8. Salve a nova senha e confirme retorno à entrada. A senha antiga deve falhar; a nova deve funcionar e os dados devem permanecer.
9. Confira que um link de recuperação já usado não permite uma segunda alteração.
10. Repita com a outra conta e verifique que os registros ficam separados.
Não use mensagens de sucesso da API como prova de entrega na caixa de entrada. Os textos de recuperação e reenvio são genéricos para não revelar a existência de contas.

## Referências
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/auth/redirect-urls
- https://supabase.com/docs/reference/javascript/auth-resend
