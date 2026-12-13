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
