import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const registry = JSON.parse(readFileSync('server.json', 'utf8'));
const pkg = registry.packages[0];
const archive = resolve(process.argv[2] ?? join('artifacts', basename(pkg.identifier)));
assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'), pkg.fileSha256);
const temp = mkdtempSync(join(tmpdir(), 'Mail 邮箱 '));
try {
  execFileSync('tar.exe', ['-xf', archive, '-C', temp]);
  const manifest = JSON.parse(readFileSync(join(temp, 'manifest.json'), 'utf8'));
  assert.equal(manifest.version, registry.version);
  const entry = join(temp, 'server/start.mjs');
  const options = { cwd: temp, env: {
    SystemRoot: process.env.SystemRoot, PATH: process.env.PATH,
    IMAP_MCP_CONFIG_DIR: join(temp, 'empty'), IMAP_DOWNLOAD_DIR: join(temp, 'downloads'),
  }};
  const desktop = input => JSON.parse(execFileSync(process.execPath, ['server/enroll.js', '--desktop'],
    { ...options, input: JSON.stringify(input), encoding: 'utf8' }));
  assert.deepEqual(desktop({ action: 'list' }), { status: 'ok', accounts: [] });
  assert.deepEqual(desktop({ action: 'check', id: 'missing' }), { status: 'not_configured' });
  assert.deepEqual(desktop({ action: 'add', provider: 'gmail', email: 'invalid' }), { status: 'invalid_input' });
  assert.ok(readFileSync(join(temp, 'Setup.cmd'), 'utf8').includes('Setup.ps1'));
  const ui = execFileSync('powershell.exe', ['-NoProfile', '-STA', '-File', 'server/Setup.ps1', '-SelfTest'],
    { ...options, env: { ...process.env, ...options.env } });
  assert.match(ui.toString(), /Local setup UI OK/);
  const help = execFileSync(process.execPath, ['server/enroll.js', '--help'], options);
  assert.match(help.toString(), /qq\|gmail/);
  execFileSync(process.execPath, ['--input-type=module', '-e',
    "import koffi from 'koffi'; koffi.load('Advapi32.dll'); await import('@napi-rs/canvas')"], options);
  const invalid = spawnSync(process.execPath, [entry, 'typo'], { ...options, timeout: 5000 });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr.toString(), /Choose one mail access profile/);
  writeFileSync(join(temp, '.env'), 'IMAP_MCP_ENABLED_TOOLS=imap_confirm_send\n');
  execFileSync(process.execPath, [resolve('scripts/check-agent.mjs'), entry], {
    ...options, stdio: 'inherit', env: { ...options.env, TMP: temp, TEMP: temp },
  });
  console.log('MCPB checksum, Windows extraction, native modules, enrollment help and access profiles OK');
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
