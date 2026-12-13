# Prévia visual do novo site — GitHub Pages

URL confirmada em 13/12/2026: https://opticoreai.github.io/site-static/

## Publicação

- Fonte do site Astro: branch homologacao/novo-site-astro deste repositório.
- Publicador **já existente**: .github/workflows/preview-pages.yml, na branch preview/site-review-20260827.
- O workflow de publicação faz checkout da branch Astro, compila 15 páginas e publica somente o dist/ no GitHub Pages.
- Execução aprovada: https://github.com/OpticoreAI/site-static/actions/runs/49110718876
- A branch preview/site-review-20260827 preserva os arquivos HTML e visuais antigos como referência; seu workflow foi adaptado para utilizar Astro.
- O workflow separado que tentava publicar diretamente da branch Astro foi desativado após bloqueio de política do ambiente GitHub Pages. A homologação do Astro continua com os CI próprios.

## Limites e segurança

- O GitHub Pages é público e sem Basic Auth. Não armazenar segredos ou dados de cliente; não enviar dados reais.
- Os formulários são compilados sem webhook e funcionam somente em modo simulado.
- O build de prévia insere meta robots noindex/noarchive em todas as páginas e ajusta URLs locais para /site-static/ exclusivamente no dist/.
- O servidor GitHub Pages não permite controlar X-Robots-Tag/HTTP headers. Esta prévia valida design, navegação, fontes, imagens e cookies, não integrações reais, DNS/EasyPanel ou homologação de backend.
- Links de Portal e WhatsApp são externos e apontam para os serviços reais. Não testar fluxos comerciais e cadastro nesta prévia.
- Nenhuma alteração no serviço site-static do EasyPanel, no domínio institucional, na main ou no Portal.

## Atualizações futuras

- Alterações na branch Astro acionam apenas CI; **não atualizam automaticamente a URL publicada**.
- Para atualizar a prévia, reexecutar o workflow da branch preview/site-review-20260827 por meio do GitHub Actions ou atualizar conscientemente o workflow nessa branch. Registrar o SHA da fonte na execução.
- Próximas etapas: conferir visual em desktop e mobile, cookies e links, colher aprovação, validar formulários reais em ambiente seguro e só então planejar publicação de produção com rollback.
