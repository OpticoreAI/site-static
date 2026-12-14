# Experimento isolado: formulario guiado

Base: b4537ec84fd93269ac580e1986307c8128a08a95. Branch: experimento/formulario-guiado-20261214. Não é produção e não é a prévia pública. Nenhum deploy.

## Hipótese
Reduzir atrito em dispositivos móveis agrupando os sete assuntos existentes em uma primeira etapa e solicitando nome e apenas o contato escolhido na segunda. Não adicionar uma pergunta obrigatória de objetivo que repete o assunto. Empresa e mensagem permanecem opcionais. Voltar preserva o assunto e o contato não selecionado fica fora do payload (valor mantido temporariamente em memória da página para restauração se o visitante voltar ao canal anterior). A alternativa direta WhatsApp permanece disponível nas duas etapas, sem iniciar conversas automaticamente. A seleção do canal não é consentimento de marketing.

## Limites
Mantidos os enums, IDs, lead_source, payload, n8n, PostgreSQL, Turnstile, idempotência e fluxo de resposta existentes. O navegador experimental usa gateway inválido e Turnstile mock. A comparação é qualitativa e funcional, não medição de conversão. A versão original em homologação não muda. Sem adotar ou instalar Unslop; a triagem de 11/12 recomendou apenas seu método e revisão localizada da prévia. Nenhuma mudança em SEO, textos de oferta, degradês, Portal ou infraestrutura. Avaliar capturas e teste humano antes de decidir merge. A integração real continua pendente.
