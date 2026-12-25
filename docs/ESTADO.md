# Estado do Sr. Post (para retomar sem perder contexto)

Atualizado em 25/12/2026 (Brasília). Arquitetura: `docs/AGENTES.md`. Portal, envio em lote, música, local e relatório: `docs/PORTAL.md`. TikTok: `docs/TIKTOK.md`. Entrada por API: `docs/AGENTE.md`. Meta: `docs/META-CONFIG.md`. App Review: `docs/APP-REVIEW.md`.

Desde 24/12 uma sessão só cuida de tudo (não há mais a divisão entre gestor e operador).

## No ar (Supabase, projeto `qmmhqhebxynycjxqxber`)

| Peça | Versão | Conferência em 24/12 |
| --- | --- | --- |
| Função `api` (portal, painel, ingestão, Instagram, publicador) | v15, commit `79d5250` (25/12) | `/health` 200; rotas com chave e com link respondem 401 sem credencial |
| Função `agents` (central, banco de pautas, chaves, motor `/tick`) | v2, commit `6b5f87d` | `/health` 200; uma execução de demonstração percorreu plano, roteiro, legenda, arte e fila |
| Função `chat` (diagnóstico, somente leitura) | v2, commit `6b5f87d` | `/health` 200 |
| Função `render` (arte por template e story 9:16) | v2 | Idêntica ao repositório |
| Função `inbox` (caixa de entrada) | v3, commit `f905d79` | `/health` 200; a rodada seguinte leu só a conta real (`utmbuilder.com.br`) e não gravou erro. Contas simuladas ficam de fora |
| Migrações | 0001 a 0011 e 0100 | Aplicadas (0010 música, 0011 relatórios) |
| Agendadores | `srpost-worker` e `srpost-agents` (1 min), `srpost-inbox` (2 min) | Sem falha depois da publicação |
| Portal no GitHub Pages | `main` em `79d5250` (PRs #5, #6 e #7) | Conferido em 25/12 no navegador, com a chave do painel: endereço por tela, trilha, voltar, avançar, marca que leva ao início e 30 trocas rápidas de tela sem a lista cobrir o cliente |

### Como publicar as funções

As funções `api`, `agents` e `chat` são publicadas com um arquivo `index.ts` de uma linha, que importa o código do próprio repositório em um commit fixo:

```ts
import "https://raw.githubusercontent.com/modestogrowthpartners/srpost/<commit>/supabase/functions/api/index.ts";
```

O Supabase empacota o código e as dependências na hora da publicação, então a função não depende do GitHub para rodar. Para publicar outra versão: enviar o commit para o GitHub, trocar o hash nessa linha, publicar e conferir `/health`. O commit publicado aparece no próprio arquivo da função (Supabase > Edge Functions > código). Quem preferir a CLI pode usar `supabase functions deploy <nome> --no-verify-jwt` a partir do repositório: o resultado é o mesmo. O `build.sh` continua servindo para gerar o pacote de arquivo único, se for preciso.

A `inbox` é publicada do mesmo jeito. A `render` continua publicada com o código-fonte.

## Entregue em 24/12 (PR #5, no ar)

| Entrega | Onde | Teste |
| --- | --- | --- |
| Central de agentes, Novo agente, visão ao vivo, chat, painel de chaves, banco de pautas, arte por template, story 9:16, botões da caixa de entrada (trabalho do operador, de 15/11) | `portal/agentes.html`, `portal/agentes-live.js`, `portal/admin.html`, `portal/index.html` | Motor testado em produção em 24/12 com uma execução de demonstração (Sandbox Agente): plano, roteiro, legenda, arte por template, fila, aprovação com story, publicação simulada no Instagram e no TikTok e story em 9:16 (`media_url` terminando em `-story.jpg`, `fit_source` com a arte original). **Telas ainda não vistas em um navegador em produção** |
| Envio em lote por ZIP, com data e hora por criativo e agenda em sequência | `portal/lote.js`, `portal/admin.html` | 11 testes do leitor (`node portal/tests/lote.test.mjs`) e teste de tela em Chrome com API simulada |
| Música da biblioteca do Instagram nos Reels (escolha no painel e no portal) | `lib/instagram.ts`, `lib/audio.ts`, `lib/options.ts`, `lib/publishers.ts`, `portal/admin.html`, `portal/index.html`, migração 0010 | Testes de regra (`tests/publish_test.ts`) e teste de tela. **Publicação real com faixa ainda não testada** |
| Local pelo link da Página do Facebook, além do ID | `lib/instagram.ts` (`parsePlaceRef`), `lib/admin.ts`, `portal/admin.html` | Testes de regra e de tela |
| Recusa de música ou de local vira falha com código próprio e o portal oferece publicar sem o item | `lib/publishers.ts` (`refineFailure`), `lib/portal.ts`, `portal/index.html` | Testes de regra e de tela. A identificação da recusa é pela mensagem da Meta; ajustar quando houver um caso real |
| Relatório de tendências por cliente, sem IA, ao vivo e com foto semanal | `lib/report.ts`, `portal/relatorio.html`, migração 0011 | `tests/report_test.ts` e teste de tela. A foto semanal é guardada pelo publicador no minuto 7 de cada hora |

Testes da API: `deno test --allow-all tests/` em `supabase/functions/api` (81 testes na `proximo`, com checagem de tipos). Testes de tela: `portal/tests/ui/README.md`.

## Em revisão: branch `visual` (ainda não está no ar)

Identidade do site (srpost.com.br) aplicada ao portal do cliente e ao painel do time. Só passa a valer depois de mesclar na `main`.

| Entrega | Onde |
| --- | --- |
| Folha de marca comum a todas as telas: grade de fundo, canto cortado, botões em caixa alta (pêssego sobre tinta), etiquetas quadradas, marcador quadrado nos títulos | `portal/marca.css` (entra depois do estilo de cada página) |
| O robô do site, desenhado por código: na marca do topo e nas telas de entrada, de erro e vazias | `portal/marca.js` (qualquer elemento com `data-bot="<humor>"` recebe o robô) |
| Início do painel com os números do dia (clientes, na fila, em ajuste, agendados, publicados, com falha), lista com as iniciais do cliente e cadastro recolhido | `portal/admin.html` |
| Mesma marca na caixa de entrada, no relatório, na central de agentes, no portal do cliente e nas páginas legais | `portal/*.html` |

Conferido em fotos com as fontes reais (computador e celular) e, na central de agentes, por pré-visualização na página que está no ar. Os testes de tela continuam passando.

## Entregue em 25/12 (PR #7, no ar)

As telas valem desde a mescla na `main`; a função `api` foi publicada no commit `79d5250`.

| Entrega | Onde | Teste |
| --- | --- | --- |
| Navegação do painel: cada tela tem endereço (`#clientes`, `#cliente/<id>`, `#config`), o voltar do navegador e o recarregar funcionam, a marca "Sr. Post" leva ao início, o menu marca a tela atual | `portal/admin.html` | `portal/tests/ui/nav_ui.test.mjs` e `nav_loop.test.mjs` |
| Nenhuma tela em branco ou sem saída: todo erro fica na tela com o motivo, "Tentar de novo" e um caminho de volta. Antes, a caixa de entrada ficava em branco quando a API falhava e o painel pedia a chave de novo | `portal/admin.html`, `portal/caixa.html`, `portal/relatorio.html`, `portal/agentes.html` | `portal/tests/ui/nav_audit.test.mjs`: 55 combinações de tela e estado, 56 problemas antes, 0 depois |
| Resposta atrasada não cobre mais a tela aberta depois (achado no loop em produção: clicar em Clientes e logo em um cliente podia voltar para a lista) | `portal/admin.html` (`open`, contador `NAV`) | `nav_ui.test.mjs` |
| Rascunhos de criativos protegidos: atualizar a tela não descarta o que ainda não foi enviado, sair da tela pede confirmação e fechar a aba dispara o aviso do navegador | `portal/admin.html` (`UP`, `guard`) | `nav_ui.test.mjs` |
| Ação sem volta (revogar link, revogar chave, remover chave de integração) pede um segundo clique; botões de gerar e salvar não repetem a ação em clique duplo | `portal/admin.html` (`sureBtn`, `hold`) | `nav_ui.test.mjs` |
| Menu igual nas telas do time (Clientes, Agentes, Caixa de entrada, Configuração, Sair) e trilha "Clientes / cliente / Relatório" | `portal/caixa.html`, `portal/relatorio.html`, `portal/agentes.html` | `nav_audit.test.mjs` |
| ZIP com uma pasta só de imagens: oferta "Juntar em um carrossel" | `portal/lote.js`, `portal/admin.html` | `portal/tests/lote.test.mjs` (12) e `lote.fuzz.mjs` |
| Foto semanal do relatório diz "na semana" em vez de "nos últimos 7 dias" | `lib/report.ts` | `tests/report_test.ts` |
| Caixa de entrada não lê conta simulada | `supabase/functions/inbox/index.ts` | Já no ar (inbox v3) |

### Testes em loop de 24 e 25/12

| O que rodou | Quanto | Resultado |
| --- | --- | --- |
| Leitor de ZIP com arquivos aleatórios | 1.800 rodadas (9 sementes × 200) | Achou o ZIP de pasta única tratado como embrulho. Corrigido com a oferta de carrossel |
| Regras da API e do relatório com dados aleatórios (`tests/fuzz_test.ts`) | 12.000 rodadas | Sem falha de código (duas propriedades do teste estavam erradas e foram ajustadas) |
| Envio em lote na tela, com falhas sorteadas no meio do envio | 400 rodadas (100, 150 e 150), mais de 1.100 criativos | Uma falha era do teste, mas mostrou um risco real: escolher outro ZIP enquanto a tela recarregava descartava os rascunhos. Corrigido |
| Relatório na tela, no computador e no celular | 100 relatórios aleatórios | Sem falha (a que apareceu era da espera do teste) |
| Navegação do painel com a API falhando | 560 passos (5 sementes) | Sem tela em branco, sem erro sem saída |
| Painel em produção, só leitura | 100 trocas de tela | 1 falha: a resposta atrasada da lista cobriu o cliente. Corrigido na `proximo` |
| Central de agentes em produção, só leitura | 100 trocas de tela | Sem erro de script; agente inexistente mostra erro com volta |
| Funções em produção (`/health`) | 400 chamadas (100 por função) | 400 respostas 200 |

Não entrou no loop: o seletor de música (tem teste de tela, sem repetição aleatória), publicação real e TikTok.

## Falta testar em produção

1. Telas em um navegador, com a chave do painel. Já visto em 25/12, só leitura: lista de clientes, cliente, configuração e central de agentes (central, novo agente, ao vivo, chat e página do agente). Falta ver funcionando de ponta a ponta: Novo agente pelo assistente, envio em lote com um ZIP real, música e relatório. Depois de mesclar a `proximo`, repetir a conferência das telas com a navegação nova.
2. Teste real no UTM Builder, com o ok do dono para cada publicação: story, foto, carrossel e Reel, com legenda, local e música. Nunca rodou: Reel, carrossel, local e música em conta real.
3. Responder DM pela caixa de entrada (a conta de teste não tem Página; pode não funcionar).

## Depende do dono

| Item | Para quê |
| --- | --- |
| `UPLOAD_POST_API_KEY` (plano Professional do Upload-Post) | Conectar e publicar no TikTok. Sem a chave, nenhuma conta de TikTok conecta. Dá para colar em Painel > Configuração > Chaves e integrações |
| `ANTHROPIC_API_KEY` | O agente escrever plano, roteiro e legenda sozinho em cliente real. Sem ela, cliente real usa o banco de pautas (texto pronto) ou o envio em lote |
| App Review e verificação da empresa na Meta | Clientes sem papel no app conectarem o Instagram. Roteiro em `docs/APP-REVIEW.md` |
| Trocar a chave inicial do painel | Ela passou por um chat em novembro |
| Revisar os textos legais | Controladora, prazos de guarda e de exclusão e contato foram suposições |

## Limites que não dependem de código

- Vídeo gerado sozinho: a arte por template só faz imagem. Reel precisa do vídeo enviado pelo time (upload ou ZIP) ou de um gerador pago.
- Música: só em Reel do Instagram e só as faixas que a Meta libera para aplicativos. TikTok: só a música automática do provedor em post de foto.
- Tendências do TikTok e hashtags em alta do Instagram não têm API disponível para este app hoje.
- Relatório por e-mail: não há provedor de e-mail configurado. O relatório fica no portal e no painel.

## Cuidados

- PR: só arquivos em `portal/`, `supabase/` e `docs/`. Nunca alterar o `index.html` da raiz (é a landing page).
- No conteúdo do UTM Builder: sempre sobre UTM e rastreamento.
- Não enviar App Review, não iniciar verificação de empresa e não pôr o app da Meta em modo Live sem o dono.
- A conta `utmbuilder.com.br` está conectada com o id `9fb6d675-9a6f-4502-a802-71805491ca8b`. Todos os agentes estão com a automação pausada.
- Chaves de painel ativas: "Chave inicial do painel" (passou por um chat em novembro, o dono preferiu manter), "Chave do dono (gerada em 24/12)" e "Teste automatizado (temporária, 24/12)". O valor da temporária não existe mais em lugar nenhum.
- Custo de texto por IA: reprovar não chama o Claude; pedir ajuste refaz roteiro e legenda (2 chamadas), no máximo 3 vezes por post; post novo são 3 chamadas. Não existe teto mensal por cliente. **Próxima entrega, aprovada pelo dono em 25/12: cardápio de pautas (o cliente aprova a ideia antes de o post completo ser gerado) e teto mensal por cliente.** Ainda não começou.
- A chave "Teste automatizado (temporária, 24/12)" continua ativa a pedido do dono (25/12): não revogar sem ele pedir.
