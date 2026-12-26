import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runEnrollmentCli } from '../src/enroll.js';
import { setupAction } from '../src/setup-desktop.js';
import { checkMailbox, diagnosis } from '../src/tools/mail-doctor.js';
import { credentialTarget } from '../src/credentials/credential-backend.js';
import { GmailAuthorizationError } from '../src/credentials/gmail-token-exchange.js';
import type { ImapAccount } from '../src/types/index.js';

const user = 'local@example.test';
const qq: ImapAccount = {
  id: 'q', name: 'Work', user, tls: true, host: 'imap.qq.com', port: 993, password: '',
  auth: { provider: 'qq', kind: 'credential', credentialTarget: credentialTarget('qq', user) },
};
const gmail: ImapAccount = {
  ...qq, id: 'g', host: 'imap.gmail.com',
  auth: { provider: 'gmail', kind: 'oauth2', credentialTarget: credentialTarget('gmail', user), clientId: 'private' },
};
const context = () => ({
  accounts: () => [qq, gmail], enroll: vi.fn(), check: vi.fn().mockResolvedValue('ok'),
});

describe('local Windows wizard', () => {
  it('lists only local display fields without client IDs, secrets or credential paths', async () => {
    const ctx = context();
    const result = await setupAction({ action: 'list' }, ctx);
    expect(result.accounts).toEqual([
      { id: 'q', provider: 'qq', email: user, name: 'Work', access: 'provider' },
      { id: 'g', provider: 'gmail', email: user, name: 'Work', access: 'legacy' },
    ]);
    expect(ctx.check).not.toHaveBeenCalled();
    expect(ctx.enroll).not.toHaveBeenCalled();
  });
  it('checks the selected account and limits error output to known codes', async () => {
    const ctx = context();
    ctx.check.mockRejectedValue(new Error('private'));
    expect(await setupAction({ action: 'check', id: 'g' }, ctx)).toEqual({ status: 'unavailable' });
    expect(ctx.check).toHaveBeenCalledWith(gmail);
    expect(await setupAction({ action: 'check', id: 'missing' }, ctx)).toEqual({ status: 'not_configured' });
  });
  it('routes repairs to the selected provider with no secrets in arguments', async () => {
    const ctx = context();
    expect(await setupAction({ action: 'repair', id: 'g', access: 'counts' }, ctx)).toEqual({ status: 'saved' });
    expect(ctx.enroll.mock.calls[0][0]).toEqual(['gmail-repair', 'g', '--access=counts']);
    expect(await setupAction({ action: 'repair', id: 'q', secret: 'test' }, ctx)).toEqual({ status: 'saved' });
    expect(ctx.enroll.mock.calls[1][0]).toEqual(['qq-repair', 'q']);
    expect(await ctx.enroll.mock.calls[1][1].prompt('QQ Mail authorization code')).toBe('test');
    expect(await setupAction({ action: 'repair', id: 'q', secret: '' }, ctx)).toEqual({ status: 'invalid_input' });
  });
  it('enrolls two distinct Gmail accounts through the real CLI prompts with staged verification', async () => {
    const root = mkdtempSync(join(tmpdir(), 'setup-enroll-'));
    vi.stubEnv('IMAP_MCP_CONFIG_DIR', root);
    const store = new Map<string, string>();
    const fixtureGrant = 'private-grant';
    try {
      for (const [i, access] of ['counts', 'digest'].entries()) {
        const email = 'test' + i + '@example.test';
        const response = await setupAction({
          action: 'add', provider: 'gmail', email, name: 'Test ' + i, secret: 'private-value', clientId: 'fixture', access,
        }, { ...context(), enroll: (args, options) => runEnrollmentCli(args, {
          ...options, platform: 'win32',
          credentials: {
            read: () => undefined, write: (k, v) => { store.set(k, v); }, delete: k => store.delete(k),
          },
          runGmailOAuth: async request => {
            expect(request.access).toBe(access);
            expect(request.loginHint).toBe(email);
            return { refreshToken: fixtureGrant, redirectUri: 'http://127.0.0.1' };
          },
          verifyGmailHttps: async (candidate, credentials) => {
            expect(store.size).toBe(i * 2);
            expect(candidate.auth).toMatchObject({ access });
            expect(credentials.read(candidate.auth!.credentialTarget)?.read()).toBe(fixtureGrant);
          },
        }) });
        expect(response).toEqual({ status: 'saved' });
      }
      const metadata = readFileSync(join(root, 'accounts.json'), 'utf8');
      expect(metadata).not.toMatch(/private-value|private-grant/);
      expect(JSON.parse(metadata).map((a: ImapAccount) => a.auth)).toMatchObject([{ access: 'counts' }, { access: 'digest' }]);
      expect(store.size).toBe(4);
    } finally {
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('rejects duplicate, malformed and unsupported setups before enrollment', async () => {
    const ctx = context();
    const fields = { action: 'add', provider: 'gmail', email: user, secret: 'test', clientId: 'test', access: 'digest' };
    expect((await setupAction(fields, ctx)).status).toBe('duplicate');
    for (const input of [{ ...fields, access: 'wrong' }, { ...fields, email: 'bad' }, { action: 'run' }]) {
      expect((await setupAction(input, ctx)).status).toBe('invalid_input');
    }
    expect(ctx.enroll).not.toHaveBeenCalled();
    expect((await setupAction({ ...fields, email: 'other@example.test' }, ctx)).status).toBe('saved');
    expect(ctx.enroll.mock.calls[0][0]).toEqual(['gmail', '--access=digest']);
  });
});

describe('credential-free diagnostic results', () => {
  it('rejects changed destinations and avoids raw network errors', async () => {
    const imap = { authenticateOnly: vi.fn() };
    const api = { verifyAccount: vi.fn() };
    for (const patch of [{ host: 'invalid.example' }, { tls: false }, { port: 143 }]) {
      expect(await checkMailbox({ ...qq, ...patch }, imap, api)).toBe('unsafe_config');
    }
    expect(imap.authenticateOnly).not.toHaveBeenCalled();
    expect(await checkMailbox(qq, imap, api)).toBe('ok');
    api.verifyAccount.mockRejectedValue(new GmailAuthorizationError('invalid_grant', 400));
    expect(await checkMailbox(gmail, imap, api)).toBe('invalid_grant');
    expect(diagnosis(Object.assign(new Error('private'), { code: 'ENOTFOUND' }))).toBe('dns');
    expect(diagnosis(new Error('private'))).toBe('unavailable');
  });
});
