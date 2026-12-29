# Portal B2B da MCS

Catálogo de atacado da MCS (multicategoria: sinalização automotiva, iluminação, pet e o que mais estiver no Tiny), ligado ao Tiny.

- **Catálogo aberto**: qualquer pessoa vê produtos, fotos, ficha técnica e aplicações.
- **Preço fechado**: o preço de atacado só aparece para CNPJ aprovado (entrega 2).
- **Tiny é a fonte**: produtos, fotos e estoque vêm do Tiny pela API v3. O portal **só lê** o Tiny.
- **Painel** (`/painel`): conectar o Tiny, sincronizar, escolher o que aparece no site, preencher aplicações e dados técnicos (um a um ou por planilha CSV) e aprovar cadastros.

## Como funciona a ligação com o Tiny

| O quê | De onde | Quando |
| --- | --- | --- |
| Produtos (código, nome, EAN, NCM, categoria, medidas, fotos) | `GET /produtos` e `GET /produtos/{id}` | A cada `SYNC_PRODUTOS_HORAS` (padrão 6 h). Só relê o detalhe de produto novo ou alterado. |
| Fotos | anexos do produto no Tiny | Baixadas para `data/media` quando mudam (as URLs do Tiny podem expirar). |
| Estoque disponível | `GET /estoque/{id}` | A cada `SYNC_ESTOQUE_MINUTOS` (padrão 30 min), só dos produtos que aparecem no site. |

Todas as chamadas passam por uma fila com intervalo mínimo (`RATE_LIMIT_DELAY_MS`), igual aos outros sistemas da MCS. Cada leitura espera até `TINY_TIMEOUT_MS` (padrão 60000) e é repetida até 3 vezes se o Tiny não responder.

O que o Tiny não guarda bem (aplicações, tensão, LED/lâmpada, cor, lado, referências originais, nome comercial, destaque)
fica no próprio portal, em `data/conteudo.json`, ligado ao código (SKU) do produto.

Para conferir nomes de campo de verdade: `GET /api/painel/tiny/amostra?id=<id do produto>` (com o header `x-admin-key`).

## Rodar

```bash
npm install
cp env.example .env   # preencha ADMIN_PASSWORD; DEMO=true para ver o visual sem o Tiny
npm run dev           # http://localhost:3010
npm test
```

## Deploy (Easypanel)

1. App a partir deste repositório, com o `Dockerfile`.
2. **Volume em `/app/data`** (sem ele o deploy apaga o login do Tiny, as fotos e o conteúdo do painel).
3. Variáveis do `env.example`. Domínio sugerido: `b2b.mcs.ind.br`.
4. Criar um app no Tiny para o portal com o endereço de retorno `https://<domínio>/oauth/callback`.
5. Entrar em `/painel`, clicar em **Conectar Tiny**. A primeira sincronização começa sozinha.

## Próximas entregas

- **Entrega 2**: login do cliente aprovado, preço pela lista de preço do Tiny, carrinho, pedido rápido por planilha, fila de conferência e envio do pedido aprovado para o Tiny.
- **Entrega 3**: área do cliente (histórico, nota, rastreio, repetir pedido, vários usuários por empresa).

## Catálogo online e atacado (v43)

`/catalogo-online` mostra todos os produtos numa página, com quantidade em cada linha. O pedido é montado ali e os dados (CPF ou CNPJ) só são pedidos no fim; a entrega e o pagamento seguem em `/finalizar`. O carrinho é o mesmo do resto do site.

- **CPF:** sem limite de quantidade, preço de varejo.
- **CNPJ:** preço de atacado liberado na hora se a empresa estiver ativa na Receita (BrasilAPI), a partir da quantidade mínima do mesmo produto. Cadastro **recusado** no painel nunca recebe atacado; **aprovado** recebe mesmo com a consulta fora do ar.
- O desconto de cada departamento e a quantidade mínima ficam no painel, em **Preços e descontos > Atacado para CNPJ**. Enquanto tudo estiver em branco, o site não oferece atacado.
- O atacado é calculado sobre o preço cheio e não soma com promoção: vale o menor preço. O cupom soma.
- O servidor confere o CNPJ de novo ao criar o pedido e recusa (409) se o valor dos produtos for diferente do que o cliente viu.

## Desconto no Pix (v44)

- Percentual em **Painel > Preços e descontos > Desconto por forma de pagamento** (3% até alguém mudar; 0 desliga). Soma com promoção e atacado; não soma com cupom; não vale sobre o frete.
- O cliente escolhe Pix ou cartão em `/finalizar` e pode trocar na página do pedido. O servidor cobra o valor do **método realmente usado** (`src/loja/forma.ts`), nunca o da opção marcada no navegador.
- O boleto saiu do site. Boletos de pedidos antigos continuam sendo reconhecidos.

## Pedido rápido em destaque e limpeza das descrições (v45)

- O catálogo online (`/catalogo-online`) aparece como **Pedido rápido** no menu, na faixa do topo, no rodapé e no segundo banner da página inicial.
- A descrição que vem do anúncio perde o que só vale no marketplace: links do Mercado Livre e da Shopee, "disponível no FULL", "pergunte no campo de perguntas". O anúncio não muda. Se o link era de um produto que também está no site, ele vem primeiro em "Da mesma categoria".
- O site mostra um e-mail só, o `EMAIL_ATENDIMENTO`. O `EMAIL_COMERCIAL` segue apenas na identificação enviada ao Melhor Envio.
- Os textos de compra (Pix e cartão) já saem certos do servidor, sem depender do JavaScript.

## Contato pelo chat (v42)

Depois da primeira resposta da IA, o chat mostra um cartão opcional com nome, WhatsApp e e-mail, e o aceite da política de privacidade. "Agora não" esconde o cartão naquele navegador.

- **Pessoa física:** vira um contato na aba **Contatos do chat** do painel (`data/contatos-chat.json`), com as últimas mensagens da conversa e um botão para chamar no WhatsApp. Apagado sozinho depois de 12 meses parado.
- **Empresa (marcou "Compro para empresa" e informou o CNPJ):** entra como cadastro pendente na aba **Cadastros**, com a consulta à Receita, igual ao formulário de `/cadastro`.
- Os dois avisam a equipe no Telegram, se `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID` estiverem preenchidos.

## Peso e medidas do ML no Tiny (v50)

Aba **Peso do ML no Tiny** no painel (só administrador): lista os produtos cujo peso ou medida da embalagem no anúncio do Mercado Livre está vazio ou diferente no cadastro do Tiny. Os produtos marcados são gravados no Tiny (`PUT /produtos/{id}`), só nos campos mostrados. Antes de gravar, o sistema lê o Tiny de novo; depois, relê e confere que nenhum outro campo mudou. Se mudou, para tudo e avisa. Precisa da permissão de **escrita em Produtos** no app do site no Tiny. Variações (cor, medida) ficam de fora. Histórico (com o cadastro de antes) em `data/peso-tiny.json`. Desde a v53 o peso líquido recebe o mesmo peso do anúncio (`B2B_PESO_LIQUIDO_TINY=false` desliga); o frete usa só o bruto.

## Anúncios do Mercado Livre (fotos, categoria e descrição)

No Tiny da MCS, as fotos, a árvore de categoria e a descrição completa ficam no anúncio do Mercado Livre, não no cadastro do produto. O portal pede esses dados ao analytics (ml-analytics, rota `/api/vitrine-b2b/anuncios`) e casa pelo SKU.

| Variável | Para quê |
| --- | --- |
| `ML_ANALYTICS_URL` | Endereço do analytics, ex.: `https://analytics.mcs.ind.br` |
| `ML_ANALYTICS_KEY` | A `SERVICE_API_KEY` do analytics |
| `MP_ACCESS_TOKEN` | Venda pelo site: Access Token de produção da aplicação no Mercado Pago |
| `MP_PUBLIC_KEY` | v33: Public Key de produção da mesma aplicação. Com ela, o cliente paga dentro do site (cartão, Pix e boleto, Checkout Transparente). Sem ela, paga na tela do Mercado Pago (Checkout Pro) |
| `MP_PARCELAS_MAX` | v33: máximo de parcelas no cartão (padrão 12) |
| `MELHOR_ENVIO_TOKEN` | Token do Melhor Envio para calcular o frete (`MELHOR_ENVIO_SANDBOX=true` usa o ambiente de teste) |
| `CEP_ORIGEM` | CEP de onde os pedidos saem |
| `PUBLIC_URL` | Endereço do site com https (ex.: `https://mcs.ind.br`); o Mercado Pago usa para avisar o pagamento |
| `B2B_DESCONTO_ML` | Valor inicial do desconto sobre o anúncio do Mercado Livre, em % (padrão 10). Desde a v26 a base do preço, os descontos por departamento, as promoções com data e os cupons ficam na aba Preços e descontos do painel (`data/precos.json`) |
| `TINY_ECOMMERCE_ID` | Id do canal de venda do site no Tiny (em branco, o pedido entra sem canal) |
| `TINY_SITUACAO_PEDIDO` | Situação do pedido pago no Tiny: `0` em aberto (padrão) ou `3` aprovado |
| `TINY_PEDIDOS` | `false` desliga o lançamento automático do pedido no Tiny |
| `ABANDONO_MINUTOS` | Carrinho parado há mais que isto aparece na aba Carrinhos abandonados do painel (padrão 30) |
| `ABANDONO_DIAS` | Depois destes dias o contato de quem não comprou é apagado sozinho (padrão 30) |
| `EMPRESA_RAZAO_SOCIAL`, `EMPRESA_ENDERECO`, `EMAIL_ATENDIMENTO` | v40: razão social, endereço e e-mail de atendimento que aparecem nas páginas de políticas (`/trocas-e-devolucoes`, `/politica-de-privacidade`, `/termos-de-uso`). A razão social e o endereço já vêm no código e as variáveis só sobrescrevem; o e-mail padrão é `atendimento@mcs.ind.br` |
| `GA4_ID` | Opcional. Id de medição do Google Analytics (ex.: `G-XXXXXXX`). Liga o aviso de cookies; só carrega para quem aceita |
| `CLARITY_ID` | Opcional. Id do projeto no Microsoft Clarity. Mesmo comportamento |
| `FRETE_PESO_PADRAO`, `FRETE_ALTURA_PADRAO`, `FRETE_LARGURA_PADRAO`, `FRETE_COMPRIMENTO_PADRAO` | Medidas usadas no frete quando nem o anúncio do ML nem o Tiny têm peso ou tamanho (kg e cm; padrão 0,5 / 10 / 15 / 20) |
| `B2B_MEDIDAS_ML` | Padrão `true`: peso e medidas do frete saem da embalagem informada no anúncio do Mercado Livre (precisa do analytics v123+); o que o anúncio não tiver vem do Tiny. `false` volta a usar só o Tiny |
| `B2B_ML_DESCRICAO` | `false` para não usar a descrição do anúncio (padrão: usa) |
| `B2B_TITULO_ML` | Padrão `true`: o nome do produto no site é o título do anúncio do Mercado Livre (com a cor ou opção da variação no fim). `false` volta ao nome do Tiny. Nome dado no painel vale mais |
| `B2B_SO_COM_ANUNCIO` | `true` para sincronizar só produtos que têm anúncio ativo no ML com o mesmo SKU (os outros nem têm o detalhe lido). Kit com anúncio próprio entra mesmo com `B2B_OCULTAR_TIPOS=K`. Junto com `B2B_CATEGORIA_SITE` as duas somam: entra quem tem anúncio ou está na categoria |
| `B2B_CATEGORIA_SITE` | Categorias do Tiny que escolhem os produtos do site. Só entra o que está numa delas ou numa subcategoria. Uma categoria (ex.: `Site MCS`): a subcategoria vira o departamento. Várias separadas por `;` (ex.: `Acessórios para Veículos; Casa, Móveis e Decoração`): a própria categoria é o departamento. `todas`: qualquer produto que tenha categoria no Tiny. Produto sem anúncio usa o preço de venda do Tiny |
| `B2B_SO_COM_FOTO` | `true` para o site mostrar só produtos com foto |
| `B2B_CATEGORIAS_ABRIR` | Categorias de primeiro nível que o menu abre no segundo (padrão: `Acessórios para Veículos`) |

A foto do cadastro do Tiny tem prioridade; a do anúncio entra quando o Tiny não tem. Sem as duas primeiras variáveis, nada muda.
