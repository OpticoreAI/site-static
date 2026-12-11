import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function listFilesRecursive(baseDir, relBase = '') {
  const results = [];
  if (!fs.existsSync(baseDir)) return results;
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    const abs = path.join(baseDir, entry.name);
    const rel = relBase ? path.join(relBase, entry.name) : entry.name;
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(abs, rel));
    } else if (entry.isFile()) {
      results.push({ rel: rel.replace(/\\/g, '/'), sha256: sha256File(abs) });
    }
  }
  return results.sort((a, b) => a.rel.localeCompare(b.rel));
}

function copyTree(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyTree(s, d);
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
    }
  }
}

async function run() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'opticore-rollback-test-'));
  const publicHtml = path.join(tmpRoot, 'public_html');
  const backupDir = path.join(tmpRoot, 'backup_v_anterior');
  const distSource = path.join(process.cwd(), 'dist');

  try {
    // 1. Setup simulated production root: previous site + isolated /portal/ app + isolated sibling app
    fs.mkdirSync(path.join(publicHtml, 'portal', 'cliente'), { recursive: true });
    fs.mkdirSync(path.join(publicHtml, 'other-app'), { recursive: true });

    fs.writeFileSync(path.join(publicHtml, 'index.html'), '<html><title>Versao Anterior</title></html>', 'utf8');
    fs.writeFileSync(path.join(publicHtml, '.htaccess'), '# htaccess anterior', 'utf8');
    fs.writeFileSync(path.join(publicHtml, 'legacy-only.html'), '<html>Antiga</html>', 'utf8');
    fs.writeFileSync(path.join(publicHtml, 'portal', 'cliente', 'index.html'), 'PORTAL_INTACTO_V1', 'utf8');
    fs.writeFileSync(path.join(publicHtml, 'portal', 'config.json'), '{"portal":true}', 'utf8');
    fs.writeFileSync(path.join(publicHtml, 'other-app', 'app.txt'), 'APP_EXTERNA_INTACTA', 'utf8');

    const protectedDirs = new Set(['portal', 'other-app']);
    const preSiteSnapshotManifest = listFilesRecursive(publicHtml).filter(
      (f) => !protectedDirs.has(f.rel.split('/')[0])
    );
    const prePortalManifest = listFilesRecursive(path.join(publicHtml, 'portal'));
    const preOtherManifest = listFilesRecursive(path.join(publicHtml, 'other-app'));

    // 2. Step A: Backup institutional files only (never altering or touching /portal or /other-app)
    fs.mkdirSync(backupDir, { recursive: true });
    for (const entry of fs.readdirSync(publicHtml, { withFileTypes: true })) {
      if (protectedDirs.has(entry.name)) continue;
      const src = path.join(publicHtml, entry.name);
      const dst = path.join(backupDir, entry.name);
      if (entry.isDirectory()) copyTree(src, dst);
      else fs.copyFileSync(src, dst);
    }

    // 3. Step B: Controlled deploy of new dist/ (simulated from current build or placeholder if run standalone)
    for (const entry of fs.readdirSync(publicHtml, { withFileTypes: true })) {
      if (protectedDirs.has(entry.name)) continue;
      fs.rmSync(path.join(publicHtml, entry.name), { recursive: true, force: true });
    }
    if (fs.existsSync(distSource) && fs.existsSync(path.join(distSource, 'index.html'))) {
      copyTree(distSource, publicHtml);
    } else {
      fs.writeFileSync(path.join(publicHtml, 'index.html'), '<html><title>Nova Versao</title></html>', 'utf8');
    }

    assert.equal(fs.existsSync(path.join(publicHtml, 'legacy-only.html')), false);
    assert.deepEqual(listFilesRecursive(path.join(publicHtml, 'portal')), prePortalManifest);
    assert.deepEqual(listFilesRecursive(path.join(publicHtml, 'other-app')), preOtherManifest);

    // 4. Step C: Execute Rollback back to previous version
    for (const entry of fs.readdirSync(publicHtml, { withFileTypes: true })) {
      if (protectedDirs.has(entry.name)) continue;
      fs.rmSync(path.join(publicHtml, entry.name), { recursive: true, force: true });
    }
    copyTree(backupDir, publicHtml);

    const postRollbackSiteManifest = listFilesRecursive(publicHtml).filter(
      (f) => !protectedDirs.has(f.rel.split('/')[0])
    );
    assert.deepEqual(postRollbackSiteManifest, preSiteSnapshotManifest);
    assert.deepEqual(listFilesRecursive(path.join(publicHtml, 'portal')), prePortalManifest);
    assert.deepEqual(listFilesRecursive(path.join(publicHtml, 'other-app')), preOtherManifest);

    const reportPath = path.join(process.cwd(), 'reports', 'relatorio-backup-rollback.json');
    fs.writeFileSync(
      reportPath,
      JSON.stringify(
        {
          executedAt: new Date().toISOString(),
          status: 'PASSOU',
          restoredFilesCount: postRollbackSiteManifest.length,
          portalIntactCount: prePortalManifest.length,
          otherAppIntactCount: preOtherManifest.length,
          sha256Match: true,
        },
        null,
        2
      ),
      'utf8'
    );
    console.log(
      `ROLLBACK_TEST=PASSOU RESTORED_FILES=${postRollbackSiteManifest.length} PORTAL_INTACT=${prePortalManifest.length}`
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
