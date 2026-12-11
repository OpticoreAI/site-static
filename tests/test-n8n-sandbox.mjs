import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startN8nSandboxServer } from './n8n-sandbox-server.mjs';

async function run() {
  const { server, url, getState } = await startN8nSandboxServer();
  const checks = [];

  async function post(body, key = 'key-default-0001') {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  }

  try {
    // 1. Valid request -> HTTP 201, sanitized UTMs, PII masked in storage, 1 notification, conversionConfirmed=true
    const longMaliciousUtm = 'google_ads<script>alert(1)</script>_' + 'x'.repeat(100);
    const r1 = await post(
      {
        nome: 'Maria Oliveira',
        empresa: 'Exemplo SA',
        email: 'maria@exemplo.com.br',
        telefone: '(11) 98888-7777',
        prioridade: 'API Oficial do WhatsApp',
        mensagem: 'Contato de teste sandbox',
        consentAccepted: true,
        turnstileToken: 'sandbox-valid-token',
        utm_source: longMaliciousUtm,
        utm_medium: 'cpc!@#',
        utm_campaign: 'campanha_2026',
        lead_source: 'api-oficial',
        page_path: '/api-oficial-whatsapp.html',
      },
      'req-uuid-0001'
    );
    assert.equal(r1.status, 201);
    assert.equal(r1.data.conversionConfirmed, true);
    assert.ok(r1.data.sanitizedUtm.utm_source.length <= 64);
    assert.ok(!r1.data.sanitizedUtm.utm_source.includes('<'));
    assert.equal(r1.data.sanitizedUtm.utm_medium, 'cpc');
    checks.push({ id: 'N8N-01', check: 'Envio valido, UTM sanitizada/limitada e conversao confirmada', status: 'PASSOU' });

    // 2. Idempotency (same Idempotency-Key -> HTTP 200 deduplicated, zero duplicate lead/notification)
    const r2 = await post(
      {
        nome: 'Maria Oliveira',
        email: 'maria@exemplo.com.br',
        telefone: '(11) 98888-7777',
        prioridade: 'API Oficial do WhatsApp',
        consentAccepted: true,
        turnstileToken: 'sandbox-valid-token',
      },
      'req-uuid-0001'
    );
    assert.equal(r2.status, 200);
    assert.equal(r2.data.deduplicated, true);
    assert.equal(r2.data.conversionConfirmed, false);
    assert.equal(getState().persistedLeads.length, 1);
    assert.equal(getState().notifications.length, 1);
    checks.push({ id: 'N8N-02', check: 'Idempotencia e notificacao sem duplicidade', status: 'PASSOU' });

    // 3. Antispam: Honeypot filled -> 400
    const r3 = await post(
      {
        nome: 'Bot',
        email: 'bot@spam.test',
        telefone: '11999990000',
        prioridade: 'API Oficial do WhatsApp',
        consentAccepted: true,
        turnstileToken: 'sandbox-valid-token',
        website_hp: 'http://spam.example',
      },
      'req-uuid-0002'
    );
    assert.equal(r3.status, 400);
    assert.equal(r3.data.error, 'spam_honeypot_triggered');
    checks.push({ id: 'N8N-03', check: 'Protecao antispam (honeypot + token Turnstile)', status: 'PASSOU' });

    // 4. Server-side validation (invalid email/missing consent -> 422)
    const r4 = await post(
      {
        nome: 'Sem Consentimento',
        email: 'invalido',
        telefone: '123',
        prioridade: 'NaoExiste',
        consentAccepted: false,
        turnstileToken: 'sandbox-valid-token',
      },
      'req-uuid-0003'
    );
    assert.equal(r4.status, 422);
    assert.equal(r4.data.error, 'validation_failed');
    checks.push({ id: 'N8N-04', check: 'Validacao server-side rigorosa e consentimento obrigatorio', status: 'PASSOU' });

    // 5. PII masking check in persisted storage
    const savedRaw = JSON.stringify(getState().persistedLeads[0]);
    assert.ok(!savedRaw.includes('maria@exemplo.com.br'));
    assert.ok(!savedRaw.includes('98888'));
    assert.ok(savedRaw.includes('ma***@exemplo.com.br'));
    checks.push({ id: 'N8N-05', check: 'Mascaramento/protecao de dados pessoais nos logs', status: 'PASSOU' });

    // 6. Rate limiting (>5 requests from same loopback IP -> HTTP 429)
    await post({ turnstileToken: 'bad' }, 'req-uuid-0004');
    const r6 = await post({ turnstileToken: 'bad' }, 'req-uuid-0005');
    assert.equal(r6.status, 429);
    assert.equal(r6.data.error, 'rate_limit_exceeded');
    checks.push({ id: 'N8N-06', check: 'Rate limiting por IP (HTTP 429)', status: 'PASSOU' });

    const reportPath = path.join(process.cwd(), 'reports', 'relatorio-n8n-sandbox.json');
    fs.writeFileSync(reportPath, JSON.stringify({ executedAt: new Date().toISOString(), status: 'PASSOU', checks }, null, 2), 'utf8');
    console.log(`N8N_SANDBOX_CHECKS=${checks.length} FAILURES=0`);
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
