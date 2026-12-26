import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

describe('public release surface', () => {
  it('documents the supported providers, safe-send boundary, and clone-first setup', () => {
    const readme = read('README.md');
    for (const heading of [
      '## Features',
      '## Supported providers',
      '## MCP tools',
      '## Quick start',
      '## Gmail setup',
      '## QQ Mail setup',
      '## Proxy setup',
      '## Security model',
      '## Architecture',
      '## Troubleshooting',
      '## FAQ',
      '## Roadmap',
      '## Contributing',
      '## License',
    ]) {
      expect(readme).toContain(heading);
    }
    expect(readme).toMatch(/Windows Credential Manager/);
    expect(readme).toMatch(/preview[\s\S]{0,160}confirm/i);
    expect(readme).not.toMatch(/npx\s+-y\s+imap-mcp-server/);
    expect(readme).not.toMatch(/raw\.githubusercontent\.com\/nikolausm/);
    expect(readme).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
  });

  it('ships machine-readable mail-agent package metadata', () => {
    const pkg = JSON.parse(read('package.json')) as {
      description?: string;
      keywords?: string[];
      files?: string[];
    };
    expect(pkg.description).toMatch(/Gmail/);
    expect(pkg.description).toMatch(/QQ Mail/);
    expect(pkg.keywords).toEqual(expect.arrayContaining(['qqmail', 'qq邮箱', 'gmail-api']));
    const manifest = JSON.parse(read('server.json'));
    expect(manifest.description.length).toBeLessThanOrEqual(100);
    expect(manifest.title).toMatch(/QQ Mail.*Gmail/);
    expect(manifest.packages[0].version).toBe(manifest.version);
    expect(read('README.md')).toContain('imap_list_accounts,mail_inbox_digest');
    expect(read('docs/agent-integration.md')).toContain('mail_inbox_digest');
    expect(pkg.keywords).toEqual(expect.arrayContaining([
      'gmail-mcp',
      'qq-mail-mcp',
      'email-mcp-server',
      'email-agent',
      'oauth2',
    ]));
    expect(pkg.files).toEqual(expect.arrayContaining([
      'SECURITY.md',
      'docs/agent-integration.md',
    ]));
  });

  it('keeps install helpers local, non-destructive, and aligned with the Node floor', () => {
    for (const path of ['install.ps1', 'install.sh']) {
      const script = read(path);
      expect(script).toMatch(/22\.12/);
      expect(script).not.toMatch(/git\s+(clone|pull)/);
      expect(script).not.toMatch(/claude_desktop_config\.json/);
      expect(script).not.toMatch(/imap_add_account[\s\S]{0,80}(password|credential)/i);
    }
  });

  it('ships an agent-readable contract and current security model', () => {
    const agentGuide = read('docs/agent-integration.md');
    const security = read('SECURITY.md');
    expect(agentGuide).toMatch(/read-only/i);
    expect(agentGuide).toContain('imap_confirm_send');
    expect(agentGuide).toMatch(/Windows Credential Manager/);
    expect(security).toMatch(/refresh token/i);
    expect(security).toMatch(/QQ Mail authorization code/i);
    expect(security).toMatch(/preview[\s\S]{0,160}confirm/i);
    expect(security).not.toMatch(/Gmail[\s\S]{0,80}app-specific password/i);
  });
});

  it('keeps release metadata consistent and automated publishing disabled', () => {
    const pkg = JSON.parse(read('package.json')) as Record<string, unknown>;
    expect(pkg).toMatchObject({ name: 'mail-agent-mcp', version: '0.2.1' });
    const lock = JSON.parse(read('package-lock.json'));
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[''].version).toBe(pkg.version);
    const url = `https://github.com/SinoEdwards/mail-agent-mcp/releases/download/v${pkg.version}/mail-agent-mcp-${pkg.version}-win32-x64.mcpb`;
    expect(read('README.md')).toContain(url);
    expect(read('README.md')).toContain(JSON.parse(read('server.json')).packages[0].fileSha256);
    expect(JSON.parse(read('mcpb/manifest.json'))).toMatchObject({
      version: pkg.version, name: pkg.name,
      compatibility: { platforms: ['win32'], runtimes: { node: '>=22.12.0' } },
      user_config: { access: { default: 'counts' } },
      server: { type: 'node', mcp_config: {
        command: 'node', args: ['${__dirname}/server/start.mjs'],
        env: { MAIL_AGENT_ACCESS: '${user_config.access}' },
      } },
    });
    expect(read('CHANGELOG.md')).toContain('## [' + pkg.version + ']');
    expect(pkg).toMatchObject({
      mcpName: 'io.github.SinoEdwards/qqmail-gmail-agent-mcp',
      repository: {
        type: 'git',
        url: 'git+https://github.com/SinoEdwards/mail-agent-mcp.git',
      },
      homepage: 'https://github.com/SinoEdwards/mail-agent-mcp#readme',
      bugs: { url: 'https://github.com/SinoEdwards/mail-agent-mcp/issues' },
    });
    const server = JSON.parse(read('server.json')) as Record<string, unknown>;
    expect(server).toMatchObject({
      name: 'io.github.SinoEdwards/qqmail-gmail-agent-mcp',
      version: pkg.version,
      packages: [{ registryType: 'mcpb', identifier: url, version: pkg.version,
        fileSha256: expect.stringMatching(/^[0-9a-f]{64}$/), transport: { type: 'stdio' } }],
      repository: { url: 'https://github.com/SinoEdwards/mail-agent-mcp' },
    });
    expect(() => read('.github/workflows/release.yml')).toThrow();
    expect(read('.github/workflow-drafts/release.yml')).not.toMatch(/npm publish|mcp-publisher|id-token:\s*write/i);
  });

  it('keeps public CI read-only, credential-free, and reproducible', () => {
    const ci = read('.github/workflows/ci.yml');
    const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
    expect(ci).toMatch(/permissions:\s*\n\s+contents: read/);
    expect(ci).toMatch(/node-version: \[22\.x, 24\.x\]\s+os: \[ubuntu-latest\]/);
    expect(ci).toMatch(/- os: windows-latest\s+node-version: '22\.12\.0'/);
    expect(ci).toMatch(/if: github\.event_name == 'pull_request'\s+run: git diff --check "HEAD\^1" HEAD --/);
    for (const command of [
      'npm ci',
      'npm test',
      'npm run build',
      'npm run lint',
      'npm run check:agent',
      'npm run check:secrets',
      'npm audit --omit=dev --audit-level=high',
      'npm audit --audit-level=high',
      'npm pack --dry-run',
    ]) expect(ci).toContain(command);
    for (const output of ['dist/index.js', 'dist/setup.js', 'dist/enroll.js']) {
      expect(ci).toContain(output);
    }
    expect(ci).not.toMatch(/skip_tests|test:coverage|contents: write|pull-requests: write/i);
    expect(ci).not.toMatch(/GMAIL|QQ|CLIENT_SECRET|AUTHORIZATION_CODE|CREDENTIAL/i);
    expect(pkg.scripts?.['check:secrets']).toBe('node scripts/check-release-secrets.mjs');
    expect(read('scripts/check-release-secrets.mjs')).toContain(
      "'git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard']",
    );
  });

  it('keeps registry publication manual and separate from CI', () => {
    const workflow = read('.github/workflows/publish-mcpb.yml');
    expect(workflow).toMatch(/on:\s+workflow_dispatch:/);
    expect(workflow).toMatch(/github.actor == github.repository_owner/);
    expect(workflow).toContain('github.ref == \'refs/heads/main\'');
    expect(workflow).toContain('sha256sum -c');
    expect(workflow).toContain('login github-oidc');
    expect(workflow).not.toMatch(/npm publish|contents: write|secrets\.|^  (push|release|pull_request|schedule):/m);
    for (const path of [
      '.github/workflows/release.yml',
      '.github/workflows/dependabot-auto-merge.yml',
      '.github/workflows/claude.yml',
      '.github/workflows/claude-code-review.yml',
    ]) expect(() => read(path)).toThrow();
  });
