# Experiência no celular e aplicativo instalável
## Navegação e leitura
Abaixo de 760 px, há navegação fixa com Visão, Lançar, Contas, Metas e Mais. Ela aparece apenas após entrar na conta.
Mais reúne atalhos para recorrências, gráficos, backup e instruções de instalação.
Formulários ficam em uma coluna; campos usam fonte de 16 px para evitar ampliação automática durante a edição em navegadores móveis. Botões têm área mínima de 44 px.
Listas de movimentações organizam descrição, valor e ações em blocos. Tabelas e gráficos largos rolam dentro de suas áreas.
O layout considera a área segura do aparelho. Os atalhos respeitam preferência por movimento reduzido e tentam recolher o menu quando o teclado reduz a área visível.

## Instalação
No Android com navegador compatível, toque em Instalar e aceite a solicitação do navegador. Se ela não aparecer, confira o menu do Chrome: Instalar aplicativo ou Adicionar à tela inicial.
No iPhone/iPad, abra no Safari → Compartilhar → Adicionar à Tela de Início. Os nomes podem variar por versão.
O botão Instalar também abre orientações quando a instalação automática não está disponível.
O aplicativo usa nome, ícones e abertura própria em modo standalone, sem exigir instalação por loja.
Instalar não confirma e-mail nem muda as regras de login. A sessão continua em memória; reabrir/recarregar pode exigir novo login.

## Internet e privacidade
É necessária internet para autenticar, consultar registros atualizados e salvar alterações. Não há fila de pagamentos/lançamentos offline nem sincronização posterior.
A conexão perdida mostra um aviso. Abrir ou recarregar o aplicativo sem rede mostra uma página neutra.
O service worker armazena somente arquivos públicos da interface, em lista explícita: JavaScript, CSS, manifesto, ícones e página offline.
Ele não intercepta APIs Supabase nem POSTs. Não armazena respostas de autenticação, dados financeiros, backups ou HTML com dados de conta.
Dados já exibidos podem continuar em memória na aba aberta quando a rede cai; o aviso informa que é necessário reconectar. O cache não os preserva para reabrir o app.
Este cache não substitui os backups da conta ou administrativos.

## Atualizações
Quando há um novo service worker aguardando, a interface oferece Atualizar agora. O usuário deve salvar o que estiver preenchendo antes de aceitar a recarga.
O worker não força recarga de uma tela em edição. Não foi adicionada atualização automática de dados ou aviso por push.
Arquivos estáticos usam rede primeiro e cache como alternativa. Navegações offline recebem offline.html, nunca a última tela financeira.
Novas versões que mudarem o conjunto de arquivos devem atualizar a versão CACHE em sw.js.

## Hospedagem
Manifesto, service worker, ícones e rotas usam caminhos relativos. O escopo funciona tanto na raiz local quanto em /Zelowymoney/ no GitHub Pages.
A instalação exige contexto seguro (HTTPS; localhost é permitido para desenvolvimento).
server.js serve os novos recursos com MIME correto e Cache-Control: no-cache. O GitHub Pages controla seus próprios cabeçalhos HTTP.
Nenhuma mudança de banco, chave ou provedor foi necessária.

## Verificação
O teste Chrome scripts/mobile-browser-smoke.mjs usa API simulada e o caminho /Zelowymoney/.
Ele verifica o fluxo de contas existente, larguras 320/360/390/430/768/1024 px, ausência de rolagem horizontal da página, fontes dos campos, alvos do menu, foco, ajuda de instalação, critérios de instalação, escopo do worker, cache público e fallback offline sem dados financeiros.
As verificações não substituem testes em aparelhos físicos, especialmente instalação, teclado virtual e comportamento do Safari no iOS.
