import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

function readReport(file) {
  return readFileSync(new URL('../reports/' + file, import.meta.url), 'utf8');
}

const workflow = JSON.parse(readReport('opticore-site-rate-limit-expurgo.workflow.json'));
const permissions = readReport('preparacao-expurgo-rate-limit.sql');
const audit = readReport('conferencia-expurgo-rate-limit-somente-leitura.sql');
const [schedule, postgres, stop] = workflow.nodes;
const hour = 60 * 60 * 1000;
const minute = 60 * 1000;
const now = Date.parse('2026-12-15T15:00:00Z');

function syntheticPurge(windows) {
  // Interpreta exclusivamente o predicado estático esperado. Não conecta ao banco.
  const predicate = permissions.match(
    /DELETE FROM ONLY opticore_site_leads\.rate_limit_windows\s+WHERE updated_at (<) inicio - interval '(\d+) hours'\s+AND window_start (<=) inicio - interval '(\d+) minutes';/,
  );
  assert.ok(predicate);
  const cutoff = now - Number(predicate[2]) * hour;
  const windowEndCutoff = now - Number(predicate[4]) * minute;
  const remaining = windows.filter(({ updatedAt, windowStart }) => !(
    updatedAt !== null && windowStart !== null &&
    updatedAt < cutoff && windowStart <= windowEndCutoff
  ));
  return {
    remaining,
    result: {
      executado_em: new Date(now).toISOString(),
      janelas_excluidas: windows.length - remaining.length,
    },
  };
}

test('expurgo estrito, janela ativa, timestamps ausentes e reexecução', () => {
  const exact = now - 24 * hour;
  const active = now - 10 * minute;
  const windows = [
    { id: 'antiga', updatedAt: exact - 1, windowStart: exact - hour },
    { id: 'limite-24h', updatedAt: exact, windowStart: exact - hour },
    { id: 'ainda-recente', updatedAt: exact + 1, windowStart: exact - hour },
    { id: 'atual', updatedAt: now, windowStart: now },
    { id: 'antiga-com-janela-ativa', updatedAt: exact - 1, windowStart: active + 1 },
    { id: 'antiga-com-janela-encerrada', updatedAt: exact - 1, windowStart: active },
    { id: 'sem-atualizacao', updatedAt: null, windowStart: exact - hour },
    { id: 'sem-inicio', updatedAt: exact - 1, windowStart: null },
    { id: 'atualizacao-futura', updatedAt: now + 1, windowStart: now + 1 },
  ];
  const { remaining, result } = syntheticPurge(windows);
  assert.deepEqual(remaining.map(({ id }) => id), [
    'limite-24h', 'ainda-recente', 'atual', 'antiga-com-janela-ativa',
    'sem-atualizacao', 'sem-inicio', 'atualizacao-futura',
  ]);
  assert.deepEqual(result, { executado_em: '2026-12-15T15:00:00.000Z', janelas_excluidas: 2 });
  assert.equal(syntheticPurge(remaining).result.janelas_excluidas, 0);
  assert.equal(syntheticPurge([]).result.janelas_excluidas, 0);
});

test('uma ação de escrita, sem retorno de registros e com guardas de estrutura', () => {
  const statements = permissions.split('\n').filter((line) => /^\s*(DELETE|UPDATE|INSERT|TRUNCATE)\s/i.test(line));
  assert.deepEqual(statements.map((line) => line.trim()), [
    'DELETE FROM ONLY opticore_site_leads.rate_limit_windows',
  ]);
  assert.doesNotMatch(permissions, /opticore_site_leads\.leads|\bRETURNING\b|site_admin/i);
  assert.match(permissions, /LOCK TABLE ONLY opticore_site_leads\.rate_limit_windows IN ROW EXCLUSIVE MODE/);
  assert.match(permissions, /current_database\(\) <> 'opticore_site_leads_homolog'/);
  for (const guard of ['pg_trigger', 'pg_rewrite', 'pg_constraint', 'pg_inherits', 'relrowsecurity']) {
    assert.ok(permissions.includes(guard));
  }
  assert.match(permissions, /GET DIAGNOSTICS removidas = ROW_COUNT;\s+RETURN QUERY SELECT inicio, removidas;/);
});

test('permissões da função e da conta de execução', () => {
  assert.match(permissions, /CREATE ROLE opticore_rate_limit_runner\s+NOLOGIN NOINHERIT NOSUPERUSER/);
  assert.match(permissions, /CREATE ROLE opticore_rate_limit_owner\s+NOLOGIN NOINHERIT NOSUPERUSER/);
  assert.match(permissions, /SECURITY DEFINER\s+SET search_path = pg_catalog, pg_temp/);
  assert.match(permissions, /REVOKE ALL ON FUNCTION opticore_rate_limit_maintenance\.expurgar_janelas\(\) FROM PUBLIC/);
  const grants = [...permissions.matchAll(/^GRANT ([^;]+?)\s+TO opticore_rate_limit_runner;/gm)]
    .map((match) => match[1]);
  assert.deepEqual(grants, [
    'CONNECT ON DATABASE opticore_site_leads_homolog',
    'USAGE ON SCHEMA opticore_rate_limit_maintenance',
    'EXECUTE ON FUNCTION opticore_rate_limit_maintenance.expurgar_janelas()',
  ]);
  assert.doesNotMatch(permissions, /PASSWORD|opticore_site_leads_writer/i);
});

test('consultas de conferência são de leitura e repetem os critérios', () => {
  assert.match(audit, /BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;/);
  assert.match(audit, /ROLLBACK;\s*$/);
  assert.doesNotMatch(audit, /^\s*(DELETE|INSERT|UPDATE|TRUNCATE|ALTER|CREATE|CALL|COMMIT)\b/im);
  assert.doesNotMatch(audit, /\bSELECT\s+(?:\*|ip_hmac|request_count)\b/i);
  assert.match(audit, /updated_at < transaction_timestamp\(\) - interval '24 hours'\s+AND window_start <= transaction_timestamp\(\) - interval '10 minutes'/);
});

test('export fica inativo, com agenda horária e sem credenciais', () => {
  assert.equal(workflow.active, false);
  assert.equal(workflow.nodes.length, 3);
  assert.equal(schedule.type, 'n8n-nodes-base.scheduleTrigger');
  assert.deepEqual(schedule.parameters.rule.interval, [{ field: 'hours', hoursInterval: 1, triggerAtMinute: 0 }]);
  assert.deepEqual(workflow.connections[schedule.name].main, [[{ node: postgres.name, type: 'main', index: 0 }]]);
  assert.equal(workflow.settings.timezone, 'America/Sao_Paulo');
  assert.equal(workflow.settings.callerPolicy, 'none');
  assert.ok(workflow.nodes.every((node) => !('credentials' in node)));
  assert.equal(postgres.parameters.query,
    'SELECT executado_em, janelas_excluidas\nFROM opticore_rate_limit_maintenance.expurgar_janelas();');
});

test('roteamento declarado dedica a falha a uma mensagem fixa e limita persistência', () => {
  assert.equal(postgres.onError, 'continueErrorOutput');
  assert.equal(postgres.retryOnFail, false);
  assert.deepEqual(workflow.connections[postgres.name].main, [
    [], [{ node: stop.name, type: 'main', index: 0 }],
  ]);
  assert.equal(stop.type, 'n8n-nodes-base.stopAndError');
  assert.deepEqual(stop.parameters, {
    errorType: 'errorMessage', errorMessage: 'A3_EXPURGO_POSTGRES_FALHOU',
  });
  assert.equal(workflow.settings.saveDataSuccessExecution, 'all');
  assert.equal(workflow.settings.saveDataErrorExecution, 'none');
  assert.equal(workflow.settings.saveExecutionProgress, false);
  assert.equal(workflow.settings.saveManualExecutions, false);
});
