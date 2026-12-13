# Previa visual do novo site - GitHub Pages

Esta previa substitui apenas o conteudo publicado anteriormente no GitHub Pages em https://opticoreai.github.io/site-static/. O codigo da previa antiga continua preservado na branch preview/site-review-20260827.

## Seguranca e escopo
- Nao altera o servico site-static da Hetzner, DNS, main, Portal ou URLs oficiais.
- O GitHub Pages e publico, sem senha. Nao usar dados reais em formularios: todos sao compilados em modo simulado e nao ha webhook de leads no build.
- Antes de disponibilizar, o fluxo injeta em todas as paginas uma meta tag robots noindex, nofollow, noarchive, e reescreve links internos para /site-static/ apenas no diretorio dist/.
- O cabecalho HTTP X-Robots-Tag e Basic Auth nao estao disponiveis nesta previa; portanto ela serve para revisar visual, navegacao e cookies, nao para homologar autenticacao, API real, SSL da Hetzner, DNS, cabecalhos ou integracao n8n.
- O arquivo robots.txt da previa permite crawl para que os buscadores consigam ler a tag noindex inserida no HTML; isso nao equivale a controle de acesso.
- Clicar em links absolutos para WhatsApp ou Portal abre os respectivos servicos externos reais. Nao usar esses fluxos como teste de homologacao.

## Publicacao e retorno
- Branch exclusiva: homologacao/novo-site-astro.
- Workflow: .github/workflows/pages-astro-preview.yml.
- URL esperada apos execucao confirmada com sucesso: https://opticoreai.github.io/site-static/.
- Envia somente dist/ ao Pages (nao publica fonte, relatorios ou backups).
- Verificar 15 HTML, navegacao/ativos em /site-static/, celular, consentimento e 404.
- Um futuro push em preview/site-review-20260827 pode reativar o workflow antigo, substituindo novamente a previa. Nao alterar essa branch durante a revisao do Astro.
- Para futura publicacao oficial, usar a configuracao de producao existente na Hetzner, somente apos aceite e plano de rollback. O Pages nao substitui a homologacao de integracoes.
