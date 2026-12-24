# Estado do Sr. Post (para retomar sem perder contexto)

Atualizado em 24/12/2026 (Brasília). Arquitetura: `docs/AGENTES.md`. Portal, envio em lote, música, local e relatório: `docs/PORTAL.md`. TikTok: `docs/TIKTOK.md`. Entrada por API: `docs/AGENTE.md`. Meta: `docs/META-CONFIG.md`. App Review: `docs/APP-REVIEW.md`.

Desde 24/12 uma sessão só cuida de tudo (não há mais a divisão entre gestor e operador).

## No ar (Supabase, projeto `qmmhqhebxynycjxqxber`)

| Peça | Versão | Conferência em 24/12 |
| --- | --- | --- |
| Função `api` (portal, painel, ingestão, Instagram, publicador) | v13 | Código publicado comparado com a branch do operador: mesma lógica. `/health` 200 |
| Função `agents` (central, banco de pautas, chaves, motor `/tick`) | v1 | Idem. Central lista os 3 agentes |
| Função `chat` (diagnóstico, somente leitura) | v1 | Idem |
| Função `render` (arte por template e story 9:16) | v2 | Idêntica ao repositório |
| Função `inbox` (caixa de entrada) | v2 | Idêntica ao repositório |
| Migrações | 0001 a 0009 e 0100 | Aplicadas |
| Agendadores | `srpost-worker` e `srpost-agents` (1 min), `srpost-inbox` (2 min) | 3.600 execuções em 24 horas, nenhuma falha |
| Portal no GitHub Pages | `main` até `a0172ae` | As telas novas estão no PR #5, ainda não mesclado |

Como publicar as funções: `ESBUILD=/caminho/esbuild ./supabase/functions/build.sh /tmp/dist` gera `api`, `agents` e `chat` como arquivo único; `render` e `inbox` vão como código-fonte. Depois conferir `/health`.

## Pronto no PR #5 (branch `finalizar`), esperando publicação

A publicação depende de três passos, nesta ordem: aplicar as migrações `0010_reel_music.sql` e `0011_reports.sql` (só aditivas), publicar as funções `api` e `agents` com o pacote novo e mesclar o PR #5 na `main`.

| Entrega | Onde | Teste |
| --- | --- | --- |
| Central de agentes, Novo agente, visão ao vivo, chat, painel de chaves, banco de pautas, arte por template, story 9:16, botões da caixa de entrada (trabalho do operador, de 15/11) | `portal/agentes.html`, `portal/agentes-live.js`, `portal/admin.html`, `portal/index.html` | Funções já no ar desde 15/11. Telas ainda não vistas em produção |
| Envio em lote por ZIP, com data e hora por criativo e agenda em sequência | `portal/lote.js`, `portal/admin.html` | 11 testes do leitor (`node portal/tests/lote.test.mjs`) e teste de tela em Chrome com API simulada |
| Música da biblioteca do Instagram nos Reels (escolha no painel e no portal) | `lib/instagram.ts`, `lib/audio.ts`, `lib/options.ts`, `lib/publishers.ts`, `portal/admin.html`, `portal/index.html`, migração 0010 | Testes de regra (`tests/publish_test.ts`) e teste de tela. **Publicação real com faixa ainda não testada** |
| Local pelo link da Página do Facebook, além do ID | `lib/instagram.ts` (`parsePlaceRef`), `lib/admin.ts`, `portal/admin.html` | Testes de regra e de tela |
| Recusa de música ou de local vira falha com código próprio e o portal oferece publicar sem o item | `lib/publishers.ts` (`refineFailure`), `lib/portal.ts`, `portal/index.html` | Testes de regra e de tela. A identificação da recusa é pela mensagem da Meta; ajustar quando houver um caso real |
| Relatório de tendências por cliente, sem IA, ao vivo e com foto semanal | `lib/report.ts`, `portal/relatorio.html`, migração 0011 | `tests/report_test.ts` e teste de tela |

Testes da API: `deno test --allow-all tests/` em `supabase/functions/api` (74 testes, com checagem de tipos).

## Falta testar em produção (depois de publicar)

1. Telas novas no ar: central de agentes, Novo agente de ponta a ponta com cliente de demonstração, envio em lote com um ZIP real, relatório.
2. Story 9:16 no publicador com um story de demonstração (conferir `media_url` terminando em `-story.jpg` e `fit_source` preenchido).
3. Teste real no UTM Builder, com o ok do dono para cada publicação: story, foto, carrossel e Reel, com legenda, local e música. Nunca rodou: Reel, carrossel, local e música em conta real.
4. Responder DM pela caixa de entrada (a conta de teste não tem Página; pode não funcionar).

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
- Existe uma chave de painel temporária de teste, criada em 24/12 ("Teste automatizado (temporária, 24/12)"). Revogar quando os testes terminarem.
