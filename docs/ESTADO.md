# Estado do Sr. Post (para retomar sem perder contexto)

Atualizado em 24/12/2026 (Brasília). Arquitetura: `docs/AGENTES.md`. Portal, envio em lote, música, local e relatório: `docs/PORTAL.md`. TikTok: `docs/TIKTOK.md`. Entrada por API: `docs/AGENTE.md`. Meta: `docs/META-CONFIG.md`. App Review: `docs/APP-REVIEW.md`.

Desde 24/12 uma sessão só cuida de tudo (não há mais a divisão entre gestor e operador).

## No ar (Supabase, projeto `qmmhqhebxynycjxqxber`)

| Peça | Versão | Conferência em 24/12 |
| --- | --- | --- |
| Função `api` (portal, painel, ingestão, Instagram, publicador) | v14, commit `6b5f87d` | `/health` 200; rotas com chave e com link respondem 401 sem credencial; publicador rodando a cada minuto sem erro |
| Função `agents` (central, banco de pautas, chaves, motor `/tick`) | v2, commit `6b5f87d` | `/health` 200; uma execução de demonstração percorreu plano, roteiro, legenda, arte e fila |
| Função `chat` (diagnóstico, somente leitura) | v2, commit `6b5f87d` | `/health` 200 |
| Função `render` (arte por template e story 9:16) | v2 | Idêntica ao repositório |
| Função `inbox` (caixa de entrada) | v3, commit `f905d79` | `/health` 200; a rodada seguinte leu só a conta real (`utmbuilder.com.br`) e não gravou erro. Contas simuladas ficam de fora |
| Migrações | 0001 a 0011 e 0100 | Aplicadas (0010 música, 0011 relatórios) |
| Agendadores | `srpost-worker` e `srpost-agents` (1 min), `srpost-inbox` (2 min) | Sem falha depois da publicação |
| Portal no GitHub Pages | `main` em `f0c459d` (PRs #5 e #6) | `admin.html`, `agentes.html`, `index.html`, `relatorio.html`, `lote.js` e `config.js` respondem 200 com o conteúdo novo |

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

Testes da API: `deno test --allow-all tests/` em `supabase/functions/api` (74 testes, com checagem de tipos).

## Falta testar em produção

1. Telas novas em um navegador, com a chave do painel: central de agentes, Novo agente pelo assistente, envio em lote com um ZIP real, música e relatório.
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
- Existe uma chave de painel temporária de teste, criada em 24/12 ("Teste automatizado (temporária, 24/12)"). Revogar quando os testes terminarem.
