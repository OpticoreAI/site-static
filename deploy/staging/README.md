# Opticore AI — Prévia isolada no EasyPanel

Este conjunto de arquivos prepara **somente a homologação** do site institucional. Não publica nem substitui `www.opticoreai.com.br`, a branch `main`, a prévia antiga ou o Portal em `/portal/`.

## Fonte exata

- GitHub: [OpticoreAI/site-static](https://github.com/OpticoreAI/site-static)
- Branch: `homologacao/novo-site-astro`
- Build path: `/` (raiz do repositório)
- Builder: **Dockerfile** (não Railpack/Nixpacks)
- Dockerfile path: `Dockerfile.staging`
- Porta interna do container: `8080`; protocolo HTTP
- Destino: **novo serviço App exclusivo de homologação** em um projeto existente do EasyPanel ou em projeto exclusivo, se houver capacidade. Não reutilizar o serviço do Portal nem o serviço da produção.

## M3 — Correções isoladas preparadas em 21/12/2026

Reutilizar os dois blocos abaixo do [Nginx candidato](nginx.conf). O SHA-256 da configuração coincide com o manifesto A1 de 16/12. O [ensaio anterior](../../reports/relatorio-bancada-recuperacao-m3-a1-2026-12-16.md#m3--nginx-http-e-proteção-da-origem) cobre a configuração da prévia. Para uma janela futura, preparar dois diffs independentes contra o snapshot do vhost institucional efetivo. A configuração completa deste diretório é de homologação.

### 1. Cabeçalhos de segurança

No nível `server` do Nginx institucional, incorporar as três diretivas dos controles já validados. Verificar `add_header` nos níveis subordinados e a resposta pública para evitar perdas por herança ou duplicidade com Traefik e Cloudflare. Na prévia, conservar `X-Robots-Tag` e `Cache-Control` existentes. CSP, Permissions-Policy e HSTS têm aprovações próprias.

```nginx
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header X-Frame-Options "SAMEORIGIN" always;
```

**Aceite para a futura janela** — Os três valores aparecem uma vez em respostas institucionais representativas `200`, `3xx` do Site e `404`. O Portal continua sob seus roteadores prioritários e com sua própria política. Se houver sobreposição ou conflito no vhost efetivo, resolver a propriedade das rotas antes de aplicar. **Rollback** — Restaurar somente as linhas de cabeçalhos anteriores e verificar o escopo afetado.

### 2. Alias da Home

Integrar a regra exata do candidato ao vhost institucional com o mesmo `root` efetivo. Se já existirem blocos exatos, reconciliar suas diretivas no diff. Servir a Home diretamente evita que a resolução interna de `index.html` entre no redirecionamento do alias.

```nginx
location = / {
    try_files /index.html =404;
}

location = /index.html {
    absolute_redirect off;
    return 301 /$is_args$args;
}
```

**Aceite para a futura janela** — Nos dois hostnames e esquemas de entrada, confirmar que a regra existente de host canônico e HTTPS, combinada com o `Location` relativo, termina em `https://www.opticoreai.com.br/` com query preservada e sem loop. Se o destino efetivo não satisfizer esse contrato, preparar uma variante com endereço canônico explícito e ensaiar essa diferença antes da aprovação. Conferir `GET` e `HEAD` na Home e no alias, `404` real em URL inexistente e o caminho ACME separado. **Rollback** — Restaurar os blocos exatos anteriores e a resolução original da Home. A expiração de um `301` já armazenado pelo cliente pode depender do cache.

## Criar o serviço no EasyPanel

1. Abrir o projeto apropriado na VPS Hetzner e escolher **New Service → App**, nome sugerido `site-astro-hml`.
2. Em **Source**, selecionar **GitHub**, informar `OpticoreAI/site-static`, a branch `homologacao/novo-site-astro` e **Build Path** `/`. O repositório é público e não requer token para leitura.
3. Em **Build**, escolher **Dockerfile** e configurar **Dockerfile path** `Dockerfile.staging`.
4. Em **Domains**, usar inicialmente um **domínio temporário exclusivo gerado pelo EasyPanel**, com **target port 8080** e HTTPS. Não apontar para os domínios atuais do site ou do Portal. Se não houver domínio temporário, registrar um subdomínio isolado somente após conferir o DNS.
5. Em **Security**, **ativar Basic Auth** com credenciais fortes criadas e guardadas diretamente no EasyPanel. Não enviar senha por chat nem salvar em Git/Drive.
6. Deixar **Auto Deploy desligado** durante a revisão. Não adicionar `PUBLIC_FORM_WEBHOOK_URL`, senhas, bancos nem variáveis de produção ao serviço. O Dockerfile desativa de propósito qualquer webhook de leads no build.
7. Clicar em **Deploy** apenas no serviço novo. Consultar **Deployments/Logs** e **Overview**. Confirmar a revisão Git em execução e healthcheck.
8. Abrir o domínio da prévia via HTTPS; confirmar que a tela está protegida por Basic Auth, e então testar páginas, menus, responsividade e cookies.
9. Confirmar o cabeçalho HTTP `X-Robots-Tag: noindex, nofollow, noarchive`. `/portal/` no próprio domínio da prévia deve retornar HTTP 404. Links para o Portal são URLs absolutas de produção; **não seguir fluxos reais durante o teste visual**.

## Verificações obrigatórias após subir

- [ ] Serviço novo com hostname isolado e Basic Auth (sem alterações em `www.opticoreai.com.br`).
- [ ] Página inicial e 14 rotas indexáveis renderizam; erro 404 correto.
- [ ] Fontes e imagens locais carregam (desktop e mobile).
- [ ] Cookies: recusar, aceitar, reabrir preferências, navegação por teclado.
- [ ] Formulários: **modo simulado nesta primeira subida**, sem enviar dados externos. Para validação real, configurar uma build separada apontando *apenas* para gateway/Turnstile de homologação após auditoria.
- [ ] WhatsApp e links de Portal conferidos sem executar ações no Portal.
- [ ] Headers `noindex`, Basic Auth e HTTPS.
- [ ] Auditoria visual/SEO na prévia: Basic Auth restringe robôs, então configurar acesso de auditoria controlado sem retirar o `noindex`.
- [ ] Registrar evidência (domínio, revisão, resultado), preparar rollback e solicitar aceite antes de modificar produção.

## Comando de smoke test (quando houver URL e acesso)

Usar `curl` com credenciais informadas **apenas no próprio terminal** (sem inserir senha na linha de comando que possa entrar no histórico):

```powershell
$site = Read-Host "URL HTTPS da homologacao, sem barra no final"
curl.exe -I "$site/"
curl.exe -I "$site/portal/cliente/"
```

Quando Basic Auth estiver ativo, os exemplos sem autenticação podem retornar `401` (isso é esperado). Verificar os cabeçalhos internos após autenticar pelo navegador ou usando uma sessão segura.

## Reversão

Nenhum dado persistente é criado pela imagem estática. Para voltar à revisão anterior **do serviço de homologação**, selecionar uma revisão do GitHub e fazer o deploy do serviço de homologação. Nunca tentar reverter a produção a partir deste Dockerfile.

Referência de configuração: [documentação do serviço App do EasyPanel](https://easypanel.io/docs/services/app).
