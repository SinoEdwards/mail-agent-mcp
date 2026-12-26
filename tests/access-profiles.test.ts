import { describe, expect, it, vi } from 'vitest';
import { gmailScope, verifyScope } from '../src/credentials/gmail-access.js';
import { runGmailOAuthLoopback } from '../src/credentials/gmail-oauth-loopback.js';
import { createGmailAccessTokenExchange } from '../src/credentials/gmail-token-exchange.js';
import { AccountAuthResolver } from '../src/credentials/account-auth.js';
import { credentialTarget } from '../src/credentials/credential-backend.js';
import { GmailApiService } from '../src/services/gmail-api-service.js';
import type { ImapAccount } from '../src/types/index.js';

const base = 'https://www.googleapis.com/auth/gmail.';
const user = 'fixture@example.test';
const account = (access: string) => ({
  id: 'local', user, auth: { provider: 'gmail', kind: 'oauth2', access, clientId: 'fixture',
    credentialTarget: credentialTarget('gmail', user) },
} as ImapAccount);

describe('Gmail HTTPS consent and per-account limits', () => {
  it('requests only necessary scopes and fails closed on any mismatch', () => {
    expect(gmailScope('counts')).toBe(base + 'metadata');
    expect(gmailScope('digest')).toBe(base + 'metadata');
    expect(gmailScope('read-only')).toBe(base + 'readonly');
    expect(gmailScope('full')).toBe(base + 'readonly ' + base + 'send');
    verifyScope('full', base + 'send ' + base + 'readonly');
    for (const value of [undefined, '', base + 'readonly', base + 'metadata ' + base + 'send']) {
      expect(() => verifyScope('counts', value)).toThrow(/scope/i);
    }
    expect(() => gmailScope('typo' as never)).toThrow();
  });

  it('checks the actual grant during loopback consent', async () => {
    for (const valid of [true, false]) {
      const consent = runGmailOAuthLoopback({
        clientId: 'fixture', access: 'counts', timeoutMs: 2000,
        openBrowser: async url => {
          const params = new URL(url).searchParams;
          expect(params.get('scope')).toBe(base + 'metadata');
          const callback = new URL(params.get('redirect_uri')!);
          callback.searchParams.set('state', params.get('state')!);
          callback.searchParams.set('code', 'test');
          await fetch(callback);
        },
        fetch: async () => Response.json({ refresh_token: 'test', scope: valid ? base + 'metadata' : base + 'send' }),
      });
      if (valid) await expect(consent).resolves.toMatchObject({ refreshToken: 'test' });
      else await expect(consent).rejects.toThrow(/scope/i);
    }
  });

  it('rejects expanded grants on refresh and blocks legacy protocols before credential access', async () => {
    const exchange = createGmailAccessTokenExchange({
      fetch: async () => Response.json({ access_token: 'test', scope: base + 'send' }),
    });
    await expect(exchange('test', account('read-only'))).rejects.toThrow(/scope/i);
    const read = vi.fn();
    for (const protocol of ['imap', 'smtp'] as const) {
      await expect(new AccountAuthResolver({ read }).resolve(account('full'), protocol)).rejects.toThrow(/HTTPS/);
    }
    expect(read).not.toHaveBeenCalled();
  });

  it('allows the HTTPS profile and label calls needed by a real counts account', async () => {
    const calls: string[] = [];
    const api = new GmailApiService(new AccountAuthResolver({
      read: () => ({ read: () => 'test', dispose() {} }),
    }, async () => 'test'), {
      transport: () => ({
        usingProxy: false, close: async () => {},
        fetch: async resource => {
          const url = new URL(String(resource));
          calls.push(url.pathname.split('/me/')[1]);
          return Response.json(url.pathname.endsWith('/profile') ? { emailAddress: user } : { messagesUnread: 0 });
        },
      }),
    });
    await api.verifyAccount(account('counts'));
    await expect(api.inboxUnreadCount(account('counts'))).resolves.toBe(0);
    expect(calls).toEqual(['profile', 'labels/INBOX']);
  });

  it('applies the mailbox ceiling even from a full client', async () => {
    const resolve = vi.fn().mockRejectedValue(new Error('should not authenticate'));
    const api = new GmailApiService({ resolve } as unknown as AccountAuthResolver);
    await expect(api.searchMessages(account('counts'))).rejects.toThrow(/access/i);
    await expect(api.searchMessages(account('digest'), { query: 'from:someone' })).rejects.toThrow(/access/i);
    await expect(api.getMessage(account('digest'), 'aa', { includeBody: true })).rejects.toThrow(/access/i);
    await expect(api.sendRawMessage(account('read-only'), Buffer.from('a'))).rejects.toThrow(/access/i);
    await expect(api.inboxUnreadCount(account('bogus'))).rejects.toThrow(/access/i);
    expect(resolve).not.toHaveBeenCalled();
  });
});
