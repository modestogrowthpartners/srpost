# Portal do cliente Sr. Post

Portal onde o cliente aprova os criativos arrastando (direita aprova, esquerda reprova, para cima pede ajuste), acompanha os posts e conecta as próprias contas de Instagram e TikTok. O time usa um painel separado para cadastrar clientes, gerar links e subir criativos.

Documentos relacionados: [App Review da Meta](APP-REVIEW.md) e [TikTok: caminho de publicação](TIKTOK.md).

## O que existe

| Peça | Onde fica |
| --- | --- |
| Portal do cliente | `portal/index.html` (GitHub Pages: `/srpost/portal/`) |
| Painel do time | `portal/admin.html` (`/srpost/portal/admin.html`) |
| Páginas públicas | `portal/privacidade.html`, `portal/termos.html`, `portal/exclusao-de-dados.html` |
| Endereço da API | `portal/config.js` |
| API (Edge Function `api`) | `supabase/functions/api/` |
| Banco | `supabase/migrations/` (0001 base, 0002 login da Meta, 0003 multi-plataforma) |
| Projeto Supabase | `srpost` (ref `qmmhqhebxynycjxqxber`, região São Paulo) |

## Como funciona

1. O time cadastra o cliente e o agente no painel e gera um **link de acesso**. O link abre o portal sem senha. O token fica só no aparelho do cliente; no banco fica apenas o hash.
2. Os criativos entram na fila pelo painel (upload) ou pela entrada do agente (API de ingestão, com chave por cliente: ver `docs/AGENTE.md`). Cada criativo já chega com legenda, hashtags, link e opções.
3. O cliente decide cada criativo, um por um. Antes de aprovar, ele vê e pode mudar as quatro opções do post (story, legenda, música e local). Aprovado vira um post agendado **por rede de destino** (Instagram, TikTok ou os dois), mais um story quando a opção está ligada: na data sugerida ou, se não houver, no próximo horário livre do agente.
4. A cada minuto o publicador (pg_cron chamando `/worker/tick`) publica os posts vencidos pelo adaptador de cada conta, respeitando o ritmo por conta, cuida das conexões e atualiza métricas.
5. O cliente acompanha na aba Posts, em **Andamento**: na fila, enviando, publicado ou falhou (com o motivo e o botão de tentar de novo) e a lista dos próximos posts com data e hora. A tela atualiza sozinha. Abaixo ficam os resultados de cada post, separados por rede.

## Conector multi-cliente

Cada cliente conecta as próprias contas na aba Agente > Contas conectadas. A publicação passa pela interface `PublisherAdapter` (`lib/publishers.ts`), que tem um adaptador por provedor:

| Rede | Adaptador | Como conecta | Token |
| --- | --- | --- | --- |
| Instagram | `meta` (API oficial) | Facebook Login for Business | Token da Página, criptografado no Vault |
| TikTok | `uploadpost` (provedor) | Tela de autorização do TikTok, via provedor | Fica no provedor |

## Opções por criativo

As regras ficam em um único lugar (`lib/options.ts`) e valem para o portal, o painel, a ingestão e a publicação. Onde a API da rede não aceita, a opção aparece travada, com o motivo.

| Opção | Instagram | TikTok |
| --- | --- | --- |
| Subir também no story | Sim. Vira uma publicação extra, depois do post principal, sem legenda, link, local e figurinhas. No carrossel, leva a primeira imagem | Travada: não há story pela API |
| Com legenda | Sim no feed e no Reel (legenda, link e hashtags). Travada em story: a API não aceita legenda em story | Sim |
| Com música | Sim em Reel, com uma faixa da biblioteca do Instagram escolhida no painel ou no portal (Audio API da Meta). Travada em foto, carrossel e story: a API só aceita música em Reels | Sim em post de foto ou carrossel (música automática do provedor). Em vídeo, sai o áudio do próprio arquivo |
| Com localização | Sim no feed e no Reel, quando o criativo tem `location_id`. Travada em story | Travada: exige ID de local do TikTok e um seletor que o Sr. Post ainda não tem |

O link do criativo vai no fim da legenda, como texto. Com a legenda desligada, o link também não vai.

Por dentro, o story extra é um criativo filho (`creatives.story_of`) criado na aprovação. Ele some junto se o cliente desfizer a aprovação.

## Formatos e recursos

| Recurso | Instagram | TikTok |
| --- | --- | --- |
| Foto no feed | Sim | Sim (post de foto) |
| Carrossel (2 a 10 mídias) | Sim, imagens e vídeos | Sim, só imagens |
| Reels / vídeo | Sim | Sim |
| Stories | Sim, foto ou vídeo, sem legenda | Não existe |
| Legenda e hashtags | Sim (2.200 caracteres, 30 hashtags) | Sim |
| Localização | Sim, pelo `location_id` (ID da Página do Facebook do local). O painel aceita o ID ou o link da Página. Não vale para stories | A VERIFICAR: o provedor tem `tiktok_location_id`, mas exige um recurso extra na conexão. Não implementado |
| Busca de local por nome | Depende do recurso Page Public Metadata Access da Meta (App Review). Sem ele, o painel aceita o ID ou um link que traga o número da Página (`facebook.com/profile.php?id=...`); link só com o nome da Página é recusado com a orientação de onde achar o ID | Não se aplica |
| Marcar conteúdo gerado por IA | Sim (`is_ai_generated`) | Sim (`is_aigc`) |

### Música

| Caso | Situação |
| --- | --- |
| Instagram: escolher música da biblioteca no Reel | Implementado. A busca usa `GET /ig_audio` com a conta do cliente (sem busca, devolve as faixas em alta) e a faixa vai em `audio_configuration` no contêiner `REELS`, com volume da música e do vídeo de 1 a 100. Só aparecem as faixas que a Meta libera para aplicativos. Exige Facebook Login. Busca testada com a conta real em 15/11/2026; a publicação com faixa ainda não foi testada em conta real |
| Instagram: nome do áudio do Reel | Implementado (`audio_name`). Só renomeia o áudio original, uma única vez, e não vale quando há faixa da biblioteca |
| Instagram: música em foto, carrossel e stories | Não existe pela API. A opção aparece travada, com o motivo |
| TikTok: música automática em post de fotos | Implementado (`auto_add_music` do provedor). O TikTok escolhe a faixa |
| TikTok: escolher faixa no vídeo | **A VERIFICAR.** O provedor aceita `tiktok_music_id` da Biblioteca Comercial de Música, mas exige o recurso "music" na conexão. Não implementado |

Como funciona no produto: o time escolhe a faixa ao subir o vídeo ou na lista de criativos da fila; o cliente pode escolher, trocar, desligar ou tirar a faixa no portal, pelo interruptor Música. Se a rede recusar a faixa na publicação, o post falha com o código `musica_recusada` e o portal oferece **Publicar sem a música**. O mesmo vale para o local (`local_recusado`, **Publicar sem o local**). Para conta simulada (demonstração), a busca devolve faixas de exemplo.

## Segurança

- Todas as tabelas têm RLS ligado, sem policies e sem permissão para `anon`/`authenticated`. Só a Edge Function (service role) acessa o banco.
- Tokens do Instagram ficam no Supabase Vault (criptografados em repouso), lidos só por funções restritas ao service role.
- Painel e ingestão usam chaves (`srp_adm_...` e `srp_ing_...`) guardadas como hash. Crie uma chave por pessoa ou sistema e revogue quando precisar (Painel > Configuração).
- O bucket `creatives` é público porque o Instagram precisa baixar a mídia por URL. Os caminhos têm UUID aleatório.

## Conexão com o Instagram (Facebook Login for Business)

O app da Meta do Sr. Post (ID `1014813347720716`) usa o login unificado: o cliente entra com o Facebook, libera a Página e o Instagram profissional ligado a ela, e a API publica com o token da Página (`graph.facebook.com`).

O que precisa estar configurado:

1. **Segredos da Edge Function** (Supabase > Edge Functions > Secrets): `IG_APP_ID` e `IG_APP_SECRET`, com o ID e a chave secreta do app da Meta.
2. **Configuração de login** (Facebook Login for Business > Configurations): o ID fica na tabela `settings`, chave `ig_login_config_id` (hoje `1724468293011778`). Para trocar sem redeploy, atualize essa linha ou crie o segredo `IG_LOGIN_CONFIG_ID`.
3. **Permissões da configuração de login**: `instagram_basic`, `instagram_content_publish`, `pages_show_list` e `pages_read_engagement` são obrigatórias (sem elas a conexão é recusada com o motivo "permissoes"). `instagram_manage_insights` é necessária para as métricas dos posts.
4. **URLs cadastradas na Meta** (aparecem em Painel > Configuração):
   - Redirecionamento OAuth válido: `https://qmmhqhebxynycjxqxber.supabase.co/functions/v1/api/instagram/callback`
   - Desautorização: `.../api/instagram/deauthorize`
   - Exclusão de dados: `.../api/instagram/data-deletion`

Requisitos do cliente: Instagram profissional (Empresa ou Criador) ligado a uma Página do Facebook que ele administra. Se a Página exigir Autorização de Publicação da Página (PPA), ela precisa estar concluída.

Enquanto o app estiver em modo de desenvolvimento, só pessoas com papel no app (administrador, desenvolvedor ou testador) conseguem conectar. Para liberar qualquer cliente, o app precisa de acesso avançado às permissões acima via App Review (verificação da empresa, política de privacidade publicada e vídeo do fluxo).

Se o cliente liberar mais de uma conta no login, o portal conecta a primeira e avisa. Para escolher outra, ele desconecta e refaz o login marcando só a conta desejada.

Diagnóstico: a última falha de conexão fica registrada e aparece em Painel > Configuração. A versão da API é `v27.0` por padrão; para mudar, crie o segredo `IG_API_VERSION`.

## API de ingestão (n8n ou agente gerador)

Crie uma chave do tipo Ingestão em Painel > Configuração e envie no cabeçalho `x-api-key`.

```bash
curl -X POST "https://qmmhqhebxynycjxqxber.supabase.co/functions/v1/api/ingest/creatives" \
  -H "x-api-key: srp_ing_SUA_CHAVE" -H "content-type: application/json" \
  -d '{
    "client_slug": "identificador-do-cliente",
    "items": [
      {
        "media_url": "https://exemplo.com/video.mp4",
        "format": "reel",
        "title": "Título interno",
        "caption": "Legenda do post",
        "hashtags": "#exemplo",
        "platforms": ["instagram", "tiktok"],
        "suggested_at": "2026-11-20T18:30:00-03:00",
        "location_id": "123456789012345",
        "location_name": "Nome do local",
        "audio_name": "Som original - Marca",
        "ai_generated": true,
        "external_ref": "id-unico-do-seu-fluxo"
      },
      {
        "title": "Carrossel",
        "caption": "Legenda do carrossel",
        "media": [
          { "media_url": "https://exemplo.com/1.jpg" },
          { "media_url": "https://exemplo.com/2.jpg" }
        ],
        "auto_music": true
      }
    ]
  }'
```

- `format`: `reel` (vídeo), `feed` (imagem ou carrossel) ou `story`. Sem `format`, vídeo vira Reel e imagem vira post no feed.
- `media`: lista de 2 a 10 itens para carrossel. Sem `media`, use `media_url` ou `media_path` no próprio item.
- `platforms`: redes de destino. Sem esse campo, vale o padrão do agente do cliente. Story nunca vai para o TikTok.
- `location_id`: ID numérico da Página do Facebook do local, ou um link do Facebook que traga esse número (só Instagram). `audio`: faixa da biblioteca do Instagram para o Reel, no formato `{ "id": "...", "title": "...", "artist": "...", "audio_volume": 80, "video_volume": 50 }` (o `id` vem da busca do painel; só vale para Reel). `audio_name`: nome do áudio original do Reel. `auto_music`: música automática do TikTok em posts de foto.
- `external_ref` evita duplicar o mesmo criativo se o fluxo rodar duas vezes.
- As mídias precisam ser https e continuar públicas até a publicação. Para hospedar no Supabase, peça uma URL de upload em `POST /ingest/upload-url` (`client_slug`, `filename`, `content_type`), envie o arquivo com `PUT` na `signed_url` e use o `path` retornado como `media_path`.

## Envio em lote (ZIP)

No painel, na página do cliente, o bloco **Novos criativos > Envio em lote (ZIP)** recebe um ZIP com os criativos prontos. O ZIP é aberto no próprio navegador (`portal/lote.js`, sem biblioteca e sem servidor): nada é enviado até o time conferir a lista e clicar em enviar.

| No ZIP | Vira |
| --- | --- |
| Imagem solta (JPG, PNG, WEBP) | Post no feed (ou story, se o time trocar o formato) |
| Vídeo solto (MP4, MOV) | Reel (ou story) |
| Subpasta com 2 a 10 mídias | Carrossel, na ordem dos nomes. Acima de 10, entram as 10 primeiras, com aviso |
| `nome.txt` ao lado de `nome.jpg` | Legenda daquele criativo. Se as últimas linhas só tiverem hashtags, elas vão para o campo de hashtags |
| `legenda.txt` dentro da subpasta | Legenda do carrossel |
| Uma planilha `.csv` | Legenda, hashtags, link, data, hora, formato, redes e título de cada criativo |

Regras da planilha:

- Colunas aceitas: `arquivo`, `legenda`, `hashtags`, `link`, `data`, `hora`, `formato`, `redes`, `titulo`, `story`, `local_id`, `local`, `ia`. Só `arquivo` é obrigatória. O painel tem um botão que baixa o modelo.
- `arquivo` é o nome da mídia, com ou sem extensão, ou o nome da subpasta do carrossel. Acento, maiúscula, espaço e hífen não atrapalham a comparação.
- Separador ponto e vírgula ou vírgula, em UTF-8 ou no formato que o Excel salva.
- `data` em `28/12/2026` ou `2026-12-28`; `hora` em `18:30` ou `18h30`. Data sem hora usa o primeiro horário do agente. O horário é o do computador de quem envia.
- `formato`: `feed`, `reel` ou `story`. `redes`: `instagram`, `tiktok` ou `ambos`.
- Com planilha, a ordem das linhas vira a ordem dos criativos. O que não está na planilha vem depois, por nome.
- Quando a planilha não traz legenda para um criativo, vale o `.txt` dele.

**Agendar em sequência** distribui os criativos da lista pelos horários informados, um em cada horário, dia após dia, e pode preencher só os que ficaram sem data. Cada criativo continua com o próprio campo de data e hora.

No envio, cada criativo vai em uma chamada, na ordem da lista, direto para a fila de aprovação do cliente, com a data escolhida em `suggested_at`. Se um falhar, os anteriores já estão na fila, o motivo aparece no próprio criativo e os demais continuam na tela para corrigir e reenviar, sem duplicar. Depois que o cliente aprova, o post sai na data escolhida; se ela já tiver passado, sai no próximo horário livre do agente.

Limites: 100 criativos por ZIP, 50 MB por mídia, ZIP sem senha.

Testes: `node portal/tests/lote.test.mjs` (leitor de ZIP, planilha, datas e agenda).

## Relatório de tendências

Página `portal/relatorio.html`. O cliente abre pelo botão **Relatório** do portal; o time abre pelo botão **Relatório** na página do cliente, no painel. Não usa IA: cada frase de recomendação sai de uma regra fixa e traz o número que a sustenta (`lib/report.ts`).

| Bloco | De onde vem |
| --- | --- |
| O que fazer agora | Regras sobre os números do período: frequência combinada, fila parada, falhas, variação do alcance, formato e horário que renderam mais, hashtags, músicas em alta e caixa de entrada |
| Números do período | Posts publicados, alcance, interações e engajamento, comparados com o período anterior de mesmo tamanho |
| Alcance médio por formato | Reels, carrosséis, fotos e stories, pela média de contas alcançadas por post |
| Horários que renderam mais | Dia da semana e hora, no fuso do cliente. Stories ficam de fora |
| Posts com mais alcance | Os cinco primeiros do feed, com link |
| Hashtags usadas no período | Alcance médio dos posts em que cada uma apareceu |
| Músicas em alta no Instagram | `GET /ig_audio` sem busca, com a conta do cliente |
| Fila e caixa de entrada | Criativos esperando aprovação, aprovados, falhas, comentários e mensagens |

Períodos: últimos 7 ou 30 dias, calculados na hora. A cada semana completa (segunda a domingo, no fuso do cliente) o publicador guarda uma foto na tabela `reports`; o histórico aparece no seletor **Semanas guardadas**. A página tem botão de imprimir ou salvar em PDF.

O que fica de fora, e o relatório diz isso na própria tela: tendências do TikTok (o Creative Center não tem API pública), hashtags em alta e perfis de referência do Instagram (dependem do recurso Instagram Public Content Access, que passa por App Review) e envio por e-mail (não há provedor de e-mail configurado).

Rotas: `GET /portal/report` e `GET /admin/clients/{id}/report`, com `?days=7`, `?days=30` ou `?week=<início da semana em ISO>`.

## Tentativas de publicação e reconexão

Cada tentativa de publicação fica registrada na tabela `post_attempts` (fase, resultado, código e mensagem como a rede devolveu) e aparece no painel do time, abaixo do post. O registro não é apagado quando o post sai, e as falhas também vão para o log da função (`publish_attempt`).

Como o worker trata cada falha:

| Situação | Tratamento |
| --- | --- |
| Token inválido, expirado ou revogado (Meta 190 ou 102) | A conta vira `expired`, o post volta para a fila sem gastar tentativa e sai depois da reconexão |
| Suspeita de spam (4/2207051) ou bloqueio temporário (368) | A conta inteira entra em pausa (1 hora, dobrando a cada recusa, até 24 horas). Nova tentativa no fim da pausa, até 4 tentativas |
| Limite de chamadas | Nova tentativa em 15 minutos, até 5 tentativas |
| Limite de publicações informado pela Meta atingido | Espera 1 hora sem gastar tentativa |
| Falha temporária da Meta ou de rede | Nova tentativa em 2 minutos, até 5 tentativas |
| Limite diário de publicações (9/2207042) | Nova tentativa em 6 horas |
| Conta do Instagram restrita (25/2207050) | Falha definitiva: o dono da conta precisa resolver no aplicativo |
| A rede recusou a música do Reel ou o local do post | Falha definitiva com código próprio (`musica_recusada`, `local_recusado`). O portal oferece publicar sem aquele item, sem refazer a aprovação |

As novas tentativas são agendadas 5 segundos antes do ciclo desejado do cron (que roda a cada minuto), para não perder a rodada por segundos. Uma trava no banco impede duas execuções do publicador ao mesmo tempo.

Reconexão: a cada 6 horas o worker confere se cada conexão continua válida. Quando a conta fica `expired`, o portal mostra um aviso fixo em todas as abas com o botão de reconectar, que leva direto ao login da rede. Os posts aprovados continuam agendados. No retorno do login, a função `respread_overdue` recoloca na fila os posts atrasados há mais de 30 minutos: o mais antigo sai no ciclo seguinte e os demais vão para os próximos horários livres do agente.

## Ritmo de publicação por conta

Para não disparar o filtro de spam das redes, o publicador segue estas regras, sempre por conta:

| Regra | Valor | Origem |
| --- | --- | --- |
| Posts por conta a cada ciclo | 1 | Regra do Sr. Post |
| Intervalo mínimo entre publicações da mesma conta | 15 minutos (ajustável em Configuração) | Regra do Sr. Post. A Meta não documenta um intervalo |
| Teto de publicações por conta em 24 horas | 12 (ajustável, até 50) | Regra do Sr. Post |
| Limite da Meta | O que a API informar para a conta (em 15/11/2026 devolveu 100 em 24 horas para a conta conectada; a documentação cita 50 em um trecho e 100 em outro) | O publicador consulta `content_publishing_limit` antes de cada publicação e espera se o limite foi atingido |
| Pausa após suspeita de spam (4/2207051) ou bloqueio temporário (368) | 1 hora, dobrando a cada nova recusa, até 24 horas. Vale para a conta inteira | Regra do Sr. Post |

O horário em que a conta pode publicar de novo é calculado no banco (`account_next_allowed`) e usado tanto pelo publicador quanto pela previsão mostrada ao cliente em Andamento. O ritmo não evita que a Meta recuse um post: ele reduz a chance e evita insistir depois de uma recusa.

## Isolamento entre clientes

- Portal: o link mágico identifica o cliente e toda consulta filtra por ele.
- Entrada do agente: a chave por cliente só envia para a fila daquele cliente.
- Publicação: a conta usada é sempre a do cliente dono do post, e fica registrada em cada tentativa (`post_attempts.detail.conta`).
- Banco: chaves estrangeiras compostas impedem que um post aponte para criativo ou conta de outro cliente.

## Cliente de demonstração e conta simulada

Clientes marcados como demonstração podem usar uma **conta simulada** (painel, bloco Ritmo de publicação). Ela percorre o fluxo inteiro (fila, envio, publicado ou falha) sem chamar nenhuma rede. Serve para demonstrar o produto e para testar. Contas simuladas não existem em clientes reais: o banco recusa.

## Identidade visual

O portal e o painel usam a identidade do site (srpost.com.br): fontes Chakra Petch e Space Mono, paleta Azul Post, Marinho Tela, Tinta, Aço e Pêssego LED, canto cortado, grade de fundo, marcador quadrado e o robô.

- `portal/marca.css` entra depois do estilo de cada página e define só a aparência comum (topo, botões, cartões, etiquetas, campos, avisos). O que é de uma tela só continua no `<style>` da própria página.
- `portal/marca.js` desenha o robô por código, sem arquivo de imagem. Qualquer elemento com `data-bot="feliz"` (ou `pensando`, `postando`, `piscando`, `dormindo`) recebe o desenho; com `data-crop="head"`, só a cabeça, como na marca do topo.
- Elemento com canto cortado não mostra contorno de foco por fora (o corte esconde). Nesses, o foco é desenhado por dentro.
- Tela nova: incluir `<link rel="stylesheet" href="marca.css">` depois do `<style>` e `<script src="marca.js"></script>`, e usar as classes `brand`, `btn`, `panel`, `pill`, `notice`, `kpi`.

## Navegação e estados de erro

Regras que valem para todas as telas (conferidas por `portal/tests/ui/`):

- **Sempre há caminho para o início.** A marca "Sr. Post" no topo leva ao início em qualquer estado: lista de clientes nas telas do time, posts para aprovar no portal do cliente. As telas do time têm o mesmo menu, na mesma ordem: Clientes, Agentes, Caixa de entrada, Configuração, Sair.
- **Cada tela do painel tem endereço**: `admin.html#clientes`, `#cliente/<id>` e `#config`. O voltar do navegador troca de tela, recarregar fica na mesma tela e um link salvo abre direto. Depois de entrar de novo, a pessoa volta para a tela em que estava.
- **Nenhuma tela em branco.** Quando uma tela não abre, ela mostra o motivo, o botão "Tentar de novo" e a volta ("Voltar para Clientes" ou "Voltar ao portal"). Falha de rede não apaga a chave guardada nem o que foi digitado. Chave ou link recusado leva para a entrada com o motivo escrito.
- **Falha ao atualizar não derruba a tela.** Se uma ação deu certo e só a atualização falhou, a tela fica como estava e um aviso diz que os dados podem estar desatualizados. Aviso de erro fica na tela até ser fechado.
- **Rascunhos protegidos.** Criativos em "Novos criativos" que ainda não foram enviados sobrevivem às atualizações da tela do cliente. Sair da tela com rascunho pede confirmação ("Ficar nesta tela" ou "Sair e descartar") e fechar a aba dispara o aviso do navegador.
- **Ação sem volta pede segundo clique** no mesmo botão (revogar link, revogar chave, remover chave de integração, excluir criativo). Botões de gerar e salvar ficam desligados enquanto o pedido está em andamento.
- **A última tela pedida é a que aparece.** Uma resposta atrasada do servidor nunca cobre a tela aberta depois.

## Limites conhecidos

- **Tamanho de arquivo:** 50 MB por mídia (limite do bucket, alinhado ao plano gratuito do Supabase). O Instagram aceita Reels de até 300 MB; para arquivos maiores é preciso plano pago ou hospedar a mídia fora.
- **Formato:** Reels em MP4 ou MOV com H.264 e áudio AAC. Imagens do feed em JPEG, proporção entre 4:5 e 1,91:1 (o painel converte para JPEG, mas não recorta).
- **Carrossel:** até 10 mídias. A API da Meta aceita até 20, mas mantive 10 por segurança. No Instagram todas seguem a proporção da primeira.
- **TikTok:** depende da chave do provedor (`UPLOAD_POST_API_KEY`) e a conta do cliente precisa estar pública. Fotos em JPG ou WEBP.
- **Limite do Instagram:** a referência de `content_publishing_limit` cita 50 publicações por conta a cada 24 horas e o guia de publicação cita 100. Na consulta real de 15/11/2026 a API devolveu 100 para a conta conectada. O publicador usa sempre o número que a API devolve.
- Métricas chegam cerca de 1 hora após a publicação e são atualizadas a cada hora nos 3 primeiros dias, depois a cada 12 horas.

## Publicar alterações

- Telas: commit em `portal/` e merge na `main` (GitHub Pages publica sozinho).
- API: redeploy da função `api` no Supabase (`supabase functions deploy api --no-verify-jwt`).
- Banco: nova migration em `supabase/migrations/`.
