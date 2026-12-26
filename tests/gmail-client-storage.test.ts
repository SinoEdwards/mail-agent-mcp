import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { AccountManager } from '../src/services/account-manager.js';
import { credentialTarget, gmailClientSecretTarget } from '../src/credentials/credential-backend.js';

it('updates one Gmail client in place, retaining other accounts and rejecting stale replacements', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mail-client-change-'));
  vi.stubEnv('IMAP_MCP_CONFIG_DIR', dir);
  try {
    const accounts = new AccountManager();
    const user = 'example@example.test';
    const auth = {
      kind: 'oauth2' as const, provider: 'gmail' as const,
      credentialTarget: credentialTarget('gmail', user), clientId: 'first',
      clientSecretTarget: gmailClientSecretTarget(user),
    };
    const original = await accounts.addAccount({
      user, auth, name: 'Personal', host: 'imap.gmail.com', port: 993, tls: true, password: '',
    });
    const other = await accounts.addAccount({
      user, name: 'Second', host: 'imap.qq.com', port: 993, tls: true, password: '',
      auth: { kind: 'credential', provider: 'qq', credentialTarget: credentialTarget('qq', user) },
    });
    const next = { ...auth, clientId: 'second' };
    await accounts.saveGmailAuth(original, next);
    await expect(accounts.saveGmailAuth(original, auth)).rejects.toThrow(/changed/);
    const fresh = new AccountManager();
    expect(fresh.getAccount(original.id)).toMatchObject({ name: 'Personal', auth: next });
    expect(fresh.getProviderIds('qq')).toEqual([other.id]);
    expect(fresh.getProviderIds('gmail')).toEqual([original.id]);
    expect((await readdir(dir)).filter(f => f.endsWith('.tmp'))).toEqual([]);
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});
