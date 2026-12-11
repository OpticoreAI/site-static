# Opticore AI — Novo site institucional (Astro)

**Branch de homologacao** `homologacao/novo-site-astro` no repositorio `OpticoreAI/site-static`. Esta branch contem a implementacao Astro do novo site, **nao e a versao em producao**. A `main` e a previa historica `preview/site-review-20260827` nao sao alteradas.

## Como validar

- Ambiente Node.js 24 LTS (compativel com Astro 7.4.x).
- `npm ci`
- `npm run test:prebuild`
- `npm run build`
- `node tests/test-marketing.cjs src/components/ContactForm.astro`
- `node tests/test-n8n-sandbox.mjs`
- `node tests/test-backup-rollback.mjs`
- `npx playwright-core install chromium`
- Definir `CHROME_PATH` para o binario do Chromium e rodar `node tests/validate-site.mjs`.

GitHub Actions executa os testes automaticamente a cada push nessa branch, arquivando o `dist/`, relatorios e capturas como **artefatos de teste**. O workflow **nao faz deploy**, nao ativa leads reais, nao publica em GitHub Pages e nao altera o Portal.

## Implantacao futura

O `dist/` contem 15 paginas HTML (14 indexaveis e 404). Deploy somente apos revisar o relatorio de CI, formularios, LGPD e ambiente de homologacao isolado na Hetzner. No ambiente de testes, impedir indexacao usando cabecalho `X-Robots-Tag: noindex, nofollow`, sem alterar robots/canonicals do site de producao. Segredos jamais entram no Git; `PUBLIC_FORM_WEBHOOK_URL` e `PUBLIC_TURNSTILE_SITEKEY` sao apenas configuracoes publicas do build, com backend em modo fechado/teste ate a autorizacao. O nome do dominio e URLs SEO permanecem os oficiais.

## Regras de seguranca

Repositorio publico: jamais adicionar tokens, variaveis privadas, exportacoes de dados, JSONs de automacao interna, backups, relatorios de clientes ou dumps. O codigo frontend e ativos publicos estao aqui; documentos operacionais e ZIPs historicos permanecem no Drive corporativo.
