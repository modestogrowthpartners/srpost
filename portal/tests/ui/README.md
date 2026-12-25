# Testes de tela do portal

Abrem as páginas de `portal/` em um Chrome de verdade, com uma API imitada localmente (`mock.mjs`). Nada toca a produção.

| Arquivo | O que confere |
|---|---|
| `nav_audit.test.mjs` | Cada página em cada estado (normal, sem acesso, acesso recusado, API fora do ar, erro interno, erro do provedor): a tela nunca fica em branco, todo erro tem saída e as telas do time sempre mostram o caminho para o início. |
| `nav_ui.test.mjs` | Painel do time: endereço por tela, voltar e recarregar, marca que leva ao início, resposta fora de ordem, rascunhos protegidos, ações sem volta com segundo clique. |
| `nav_loop.test.mjs [passos] [semente]` | Passos aleatórios de navegação com a API falhando no meio do caminho. |

Como rodar, na raiz do repositório:

```
npm install --no-save puppeteer-core
node portal/tests/ui/nav_audit.test.mjs
node portal/tests/ui/nav_ui.test.mjs
node portal/tests/ui/nav_loop.test.mjs 120 7
```

O Chrome é procurado em `/usr/bin/google-chrome`; para outro caminho, use a variável `CHROME`.
