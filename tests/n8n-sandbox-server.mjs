import http from 'node:http';

/**
 * Servidor sandbox local (loopback 127.0.0.1) que simula o fluxo seguro do webhook n8n
 * sem conectar a nenhum endpoint de producao ou CRM real.
 */
export function startN8nSandboxServer() {
  const processedKeys = new Map();
  const rateCounters = new Map();
  const persistedLeads = [];
  const notifications = [];

  const ALLOWED_PRIORITIES = new Set([
    'Atendimento WhatsApp com IA',
    'Automação de Processos Empresariais',
    'Qualificação de Leads com IA',
    'Criação de Sites e Landing Pages',
    'API Oficial do WhatsApp',
    'Marketing e Automação de Publicações',
    'Diagnóstico Operacional Completo',
  ]);

  function sanitizeUtm(value) {
    if (typeof value !== 'string') return '';
    return value
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '')
      .slice(0, 64);
  }

  function maskEmail(email) {
    const [u, d] = email.split('@');
    if (!d) return '***';
    return `${u.slice(0, 2)}***@${d}`;
  }

  function maskPhone(phone) {
    const digits = phone.replace(/\D/g, '');
    return digits.length >= 4 ? `***${digits.slice(-4)}` : '***';
  }

  const server = http.createServer((req, res) => {
    const reqUrl = req.url || '/';
    if (req.method !== 'POST' || reqUrl !== '/sandbox-webhook/leads') {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'not_found' }));
      return;
    }

    const clientIp = req.socket.remoteAddress || '127.0.0.1';
    const currentCount = (rateCounters.get(clientIp) || 0) + 1;
    rateCounters.set(clientIp, currentCount);
    if (currentCount > 5) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'rate_limit_exceeded' }));
      return;
    }

    const idempotencyKey = String(req.headers['idempotency-key'] || '').trim();
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 64) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'missing_or_invalid_idempotency_key' }));
      return;
    }

    if (processedKeys.has(idempotencyKey)) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          deduplicated: true,
          leadId: processedKeys.get(idempotencyKey),
          conversionConfirmed: false,
        })
      );
      return;
    }

    const chunks = [];
    let bodyBytes = 0;
    req.on('data', (chunk) => {
      bodyBytes += chunk.length;
      if (bodyBytes <= 32768) chunks.push(chunk);
    });

    req.on('end', () => {
      if (bodyBytes > 32768) {
        res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'payload_too_large' }));
        return;
      }

      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'invalid_json' }));
        return;
      }

      // Antispam: honeypot ou token Turnstile simulado invalido
      if (typeof body.website_hp === 'string' && body.website_hp.trim() !== '') {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'spam_honeypot_triggered' }));
        return;
      }

      if (body.turnstileToken !== 'sandbox-valid-token') {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'antispam_verification_failed' }));
        return;
      }

      // Validacao server-side rigorosa
      const nome = typeof body.nome === 'string' ? body.nome.trim().slice(0, 120) : '';
      const empresa = typeof body.empresa === 'string' ? body.empresa.trim().slice(0, 120) : '';
      const email = typeof body.email === 'string' ? body.email.trim().slice(0, 160) : '';
      const telefone = typeof body.telefone === 'string' ? body.telefone.trim().slice(0, 32) : '';
      const prioridade = typeof body.prioridade === 'string' ? body.prioridade.trim() : '';
      const mensagem = typeof body.mensagem === 'string' ? body.mensagem.trim().slice(0, 1200) : '';
      const consentAccepted = body.consentAccepted === true;

      const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
      if (!nome || !emailValid || telefone.replace(/\D/g, '').length < 8 || !ALLOWED_PRIORITIES.has(prioridade) || !consentAccepted) {
        res.writeHead(422, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'validation_failed' }));
        return;
      }

      // Sanitizacao e limitacao de UTM + protecao de PII nos registros internos
      const cleanUtm = {
        utm_source: sanitizeUtm(body.utm_source),
        utm_medium: sanitizeUtm(body.utm_medium),
        utm_campaign: sanitizeUtm(body.utm_campaign),
      };

      const leadId = `sbx_${persistedLeads.length + 1}`;
      processedKeys.set(idempotencyKey, leadId);

      persistedLeads.push({
        leadId,
        leadSource: sanitizeUtm(body.lead_source || 'site_form') || 'site_form',
        pagePath: String(body.page_path || '/').slice(0, 120),
        prioridade,
        empresaMasked: empresa ? `${empresa.slice(0, 3)}***` : '',
        emailMasked: maskEmail(email),
        phoneMasked: maskPhone(telefone),
        mensagemLength: mensagem.length,
        consentAccepted,
        utm: cleanUtm,
        createdAt: new Date().toISOString(),
      });

      notifications.push({
        leadId,
        channel: 'sandbox-internal-log',
        prioridade,
        sentAt: new Date().toISOString(),
      });

      res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          deduplicated: false,
          leadId,
          sanitizedUtm: cleanUtm,
          conversionConfirmed: true,
        })
      );
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        url: `http://127.0.0.1:${addr.port}/sandbox-webhook/leads`,
        getState: () => ({ persistedLeads, notifications, rateCounters: Object.fromEntries(rateCounters) }),
      });
    });
  });
}
