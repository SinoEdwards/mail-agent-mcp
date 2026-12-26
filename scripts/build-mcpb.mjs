// Build from an allowlist plus a fresh production install outside the checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync } from 'fflate';

assert.equal(process.platform + '-' + process.arch, 'win32-x64');
const manifest = JSON.parse(readFileSync('mcpb/manifest.json', 'utf8'));
const temp = mkdtempSync(join(tmpdir(), 'mail-mcpb-'));
try {
  for (const name of ['package.json', 'package-lock.json']) copyFileSync(name, join(temp, name));
  execFileSync(process.execPath, [process.env.npm_execpath, 'ci', '--omit=dev',
    '--ignore-scripts', '--no-audit', '--no-fund', '--no-bin-links'], { cwd: temp, stdio: 'inherit' });
  const files = Object.create(null);
  function collect(dir) {
    for (const entry of readdirSync(join(temp, dir), { withFileTypes: true })) {
      const path = dir + '/' + entry.name;
      // imapflow includes a test-only TLS private key in its published test fixtures.
      if (path === 'node_modules/imapflow/test') continue;
      if (entry.isDirectory()) collect(path);
      else if (path !== 'node_modules/.package-lock.json') {
        assert.ok(entry.isFile() && !/^(\.env.*|\.npmrc|.*\.(pem|pfx|key|p12))$/i.test(entry.name), path);
        files[path] = readFileSync(join(temp, path));
      }
    }
  }
  collect('node_modules');
  assert.ok(files['node_modules/@koromix/koffi-win32-x64/win32_x64/koffi.node']);
  assert.ok(files['node_modules/@napi-rs/canvas-win32-x64-msvc/skia.win32-x64-msvc.node']);
  for (const [name, source] of Object.entries({
    'manifest.json': 'mcpb/manifest.json', 'README.md': 'mcpb/README.md',
    LICENSE: 'LICENSE', 'SECURITY.md': 'SECURITY.md', 'server/start.mjs': 'mcpb/start.mjs',
    'Setup.cmd': 'mcpb/Setup.cmd', 'server/Setup.ps1': 'mcpb/Setup.ps1', 'server/Setup.xaml': 'mcpb/Setup.xaml',
    'server/index.js': 'dist/index.js', 'server/enroll.js': 'dist/enroll.js',
  })) files[name] = Buffer.from(readFileSync(source, 'utf8').replaceAll('\r\n', '\n'));
  files['Setup.cmd'] = Buffer.from(files['Setup.cmd'].toString().replaceAll('\n', '\r\n'));
  files['server/package.json'] = Buffer.from('{"type":"module"}\n');
  const data = zipSync(Object.fromEntries(Object.keys(files).sort().map(k => [k, files[k]])),
    { level: 6, mtime: new Date(2000, 0, 1) });
  mkdirSync('artifacts', { recursive: true });
  const output = 'artifacts/' + manifest.name + '-' + manifest.version + '-win32-x64.mcpb';
  writeFileSync(output, data, { flag: 'wx' });
  console.log(output, data.length, 'bytes', createHash('sha256').update(data).digest('hex'));
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
