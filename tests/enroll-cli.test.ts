import { describe, expect, it, vi } from 'vitest';
import type { CredentialBackend } from '../src/credentials/credential-backend.js';
import { credentialTarget, gmailClientSecretTarget } from '../src/credentials/credential-backend.js';
import { CredentialRollbackError, type CredentialRotationOptions } from '../src/credentials/credential-rotation.js';
import { runEnrollmentCli, type EnrollmentCliDependencies } from '../src/enroll.js';
import type { ImapAccount } from '../src/types/index.js';

const SYNTHETIC_REFRESH_TOKEN_1 = ["dummy-new-r", "efresh-token"].join('');
const SYNTHETIC_CLIENT_SECRET_2 = ["dummy-cli", "ent-secret"].join('');

const account = (user = 'owner@qq.com'): ImapAccount => ({
  id: 'qq-account', name: 'QQ Mail', host: 'imap.qq.com', port: 993,
  user, password: '', tls: true,
  auth: { kind: 'credential', provider: 'qq', credentialTarget: credentialTarget('qq', user) },
});

function setup(accounts: ImapAccount[] = [account()]) {
  const output: string[] = [];
  const credentials = {} as CredentialBackend;
  const prompt = vi.fn(async () => 'dummy-new-authorization-code');
  const rotate = vi.fn(async (options: Parameters<NonNullable<EnrollmentCliDependencies['rotateCredential']>>[0]) => {
    await options.verify();
  });
  const authenticateOnly = vi.fn(async () => undefined);
  const deps: EnrollmentCliDependencies = {
    platform: 'win32', getAccounts: () => accounts, credentials, prompt,
    rotateCredential: rotate, authenticateOnly,
    writeOutput: (text) => { output.push(text); },
  };
  return { deps, credentials, prompt, rotate, authenticateOnly, output };
}

describe('qq-repair enrollment CLI', () => {
  it.each(['--help', '-h'])('prints usage for %s without platform or prompt requirements', async (flag) => {
    const output: string[] = [];
    const prompt = vi.fn(async () => 'should-not-be-used');
    await expect(runEnrollmentCli([flag], {
      platform: 'linux',
      stdinIsTTY: false,
      prompt,
      writeOutput: (text) => { output.push(text); },
    })).resolves.toBeUndefined();
    expect(prompt).not.toHaveBeenCalled();
    expect(output.join('')).toContain('Usage: mail-agent-enroll <qq|gmail|qq-repair [account-id-or-name]|gmail-repair [account-id-or-name]>');
  });

  it('rejects the default secret prompt on non-TTY stdin before rotation or authentication', async () => {
    const state = setup();
    const deps = { ...state.deps, prompt: undefined, stdinIsTTY: false };
    await expect(runEnrollmentCli(['qq-repair'], deps)).rejects.toThrow(
      'QQ credential repair requires an interactive terminal for secret input',
    );
    expect(state.rotate).not.toHaveBeenCalled();
    expect(state.authenticateOnly).not.toHaveBeenCalled();
  });

  it('allows an injected prompt when the process stdin is non-TTY', async () => {
    const state = setup();
    await runEnrollmentCli(['qq-repair'], { ...state.deps, stdinIsTTY: false });
    expect(state.prompt).toHaveBeenCalledOnce();
    expect(state.rotate).toHaveBeenCalledOnce();
  });

  it('repairs exactly one eligible account without account mutation', async () => {
    const state = setup();
    await runEnrollmentCli(['qq-repair'], state.deps);
    expect(state.prompt).toHaveBeenCalledWith('QQ Mail authorization code', { secret: true });
    expect(state.rotate).toHaveBeenCalledOnce();
    const options = state.rotate.mock.calls[0]![0];
    expect(options.target).toBe(credentialTarget('qq', 'owner@qq.com'));
    expect(options.expectedTarget).toBe(options.target);
    expect(options.credentials).toBe(state.credentials);
    expect(state.authenticateOnly).toHaveBeenCalledWith(expect.objectContaining({ id: 'qq-account' }), state.credentials);
    expect(state.output.join('')).toBe('QQ Mail credential repaired successfully.\n');
  });

  it.each([[[]], [[account(), account('second@qq.com')]]])(
    'rejects zero or multiple eligible accounts before prompting or credential I/O',
    async (accounts) => {
      const state = setup(accounts);
      await expect(runEnrollmentCli(['qq-repair'], state.deps)).rejects.toThrow(
        'QQ credential repair requires an account selector when zero or multiple eligible accounts exist',
      );
      expect(state.prompt).not.toHaveBeenCalled();
      expect(state.rotate).not.toHaveBeenCalled();
      expect(state.authenticateOnly).not.toHaveBeenCalled();
    },
  );

  it('rejects a non-canonical target before prompting or credential I/O', async () => {
    const mismatched = account();
    mismatched.auth = { kind: 'credential', provider: 'qq', credentialTarget: 'wrong-target' };
    const state = setup([mismatched]);
    await expect(runEnrollmentCli(['qq-repair'], state.deps)).rejects.toThrow('QQ credential target mismatch');
    expect(state.prompt).not.toHaveBeenCalled();
    expect(state.rotate).not.toHaveBeenCalled();
  });

  it('selects one QQ account by id without treating the selector as a secret', async () => {
    const first = account();
    const second = account('second@qq.com');
    second.id = 'second-account';
    const state = setup([first, second]);
    await runEnrollmentCli(['qq-repair', 'second-account'], state.deps);
    expect(state.rotate.mock.calls[0]![0].target).toBe(credentialTarget('qq', 'second@qq.com'));
    expect(state.prompt).toHaveBeenCalledWith('QQ Mail authorization code', { secret: true });
  });

  it('rejects extra argv without treating it as an authorization code', async () => {
    const state = setup();
    await expect(runEnrollmentCli(['qq-repair', 'qq-account', 'dummy-secret-from-argv'], state.deps)).rejects.toThrow(
      'QQ credential repair accepts at most one account selector',
    );
    expect(state.prompt).not.toHaveBeenCalled();
    expect(state.rotate).not.toHaveBeenCalled();
    expect(state.output.join('')).not.toContain('dummy-secret-from-argv');
  });

  it('sanitizes verification errors and never exposes prompt or cause secrets', async () => {
    const state = setup();
    state.authenticateOnly.mockRejectedValue(new Error('provider leaked dummy-old-secret and dummy-new-authorization-code'));
    let caught: unknown;
    try { await runEnrollmentCli(['qq-repair'], state.deps); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe('QQ credential repair failed; the previous credential was restored');
    expect((caught as Error).message).not.toMatch(/dummy-old-secret|dummy-new-authorization-code/);
    expect(state.output.join('')).not.toMatch(/dummy-old-secret|dummy-new-authorization-code/);
  });

  it('reports rollback failure as a fixed inconsistent-state error without leaking its cause', async () => {
    const state = setup();
    state.rotate.mockRejectedValue(new CredentialRollbackError(
      new Error('verification leaked dummy-old-secret and dummy-new-authorization-code'),
    ));
    let caught: unknown;
    try { await runEnrollmentCli(['qq-repair'], state.deps); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe(
      'QQ credential repair failed; credential state may be inconsistent and repair must be rerun',
    );
    expect((caught as Error).message).not.toMatch(/dummy-old-secret|dummy-new-authorization-code/);
    expect(state.output.join('')).not.toMatch(/dummy-old-secret|dummy-new-authorization-code/);
  });

  it('releases the repair lock after a failed attempt', async () => {
    const first = setup();
    first.authenticateOnly.mockRejectedValue(new Error('verification failed'));
    await expect(runEnrollmentCli(['qq-repair'], first.deps)).rejects.toThrow(
      'QQ credential repair failed; the previous credential was restored',
    );
    const second = setup();
    await expect(runEnrollmentCli(['qq-repair'], second.deps)).resolves.toBeUndefined();
    expect(second.rotate).toHaveBeenCalledOnce();
  });

  it('rejects concurrent repair for the same target', async () => {
    const first = setup();
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    first.authenticateOnly.mockImplementation(() => blocked);
    const firstRun = runEnrollmentCli(['qq-repair'], first.deps);
    await vi.waitFor(() => expect(first.authenticateOnly).toHaveBeenCalledOnce());
    const second = setup();
    await expect(runEnrollmentCli(['qq-repair'], second.deps)).rejects.toThrow('QQ credential repair is already in progress');
    expect(second.prompt).not.toHaveBeenCalled();
    expect(second.rotate).not.toHaveBeenCalled();
    release();
    await firstRun;
  });
});


describe('gmail-repair enrollment CLI', () => {
  const gmailAccount = (user = 'owner@gmail.com'): ImapAccount => ({
    id: 'gmail-account', name: 'Gmail', host: 'imap.gmail.com', port: 993,
    user, password: '', tls: true,
    auth: {
      kind: 'oauth2',
      provider: 'gmail',
      credentialTarget: credentialTarget('gmail', user),
      clientId: 'desktop-client-id',
      clientSecretTarget: gmailClientSecretTarget(user),
    },
  });

  function gmailSetup(accounts: ImapAccount[] = [gmailAccount()]) {
    const disposed: boolean[] = [];
    const values = new Map<string, string>([
      [gmailClientSecretTarget('owner@gmail.com'), 'dummy-client-secret'],
    ]);
    const credentials: CredentialBackend = {
      read: (target) => {
        const value = values.get(target);
        if (value === undefined) return undefined;
        const index = disposed.push(false) - 1;
        return {
          read: () => value,
          dispose: () => { disposed[index] = true; },
        };
      },
      write: (target, secret) => { values.set(target, secret); },
      delete: (target) => values.delete(target),
    };
    const output: string[] = [];
    const runGmailOAuth = vi.fn(async () => ({
      refreshToken: SYNTHETIC_REFRESH_TOKEN_1,
      redirectUri: 'http://127.0.0.1:12345/oauth2/callback',
    }));
    const rotate = vi.fn(async (options: CredentialRotationOptions) => {
      await options.verify();
    });
    const authenticateOnly = vi.fn(async () => undefined);
    const deps: EnrollmentCliDependencies = {
      platform: 'win32',
      getAccounts: () => accounts,
      credentials,
      prompt: vi.fn(async () => 'unused'),
      runGmailOAuth,
      rotateCredential: rotate,
      authenticateOnly,
      writeOutput: (text) => { output.push(text); },
    };
    return { deps, disposed, runGmailOAuth, rotate, authenticateOnly, output };
  }

  it('changes only the selected account ceiling after successful HTTPS verification', async () => {
    const current = gmailAccount();
    const state = gmailSetup([current, { ...gmailAccount('second@example.test'), id: 'other' }]);
    const saveGmailAuth = vi.fn();
    const verifyGmailHttps = vi.fn(async () => { expect(saveGmailAuth).not.toHaveBeenCalled(); });
    await runEnrollmentCli(['gmail-repair', current.id, '--access=digest'], {
      ...state.deps, verifyGmailHttps, saveGmailAuth,
    });
    expect(state.runGmailOAuth).toHaveBeenCalledWith(expect.objectContaining({ access: 'digest' }));
    expect(verifyGmailHttps).toHaveBeenCalledOnce();
    expect(saveGmailAuth).toHaveBeenCalledWith(current, { ...current.auth, access: 'digest' });
    expect(state.authenticateOnly).not.toHaveBeenCalled();
  });

  it('preserves the current ceiling during ordinary repairs', async () => {
    const current = gmailAccount();
    if (current.auth?.kind === 'oauth2') current.auth.access = 'counts';
    const state = gmailSetup([current]);
    const verifyGmailHttps = vi.fn();
    await runEnrollmentCli(['gmail-repair'], { ...state.deps, verifyGmailHttps });
    expect(verifyGmailHttps).toHaveBeenCalledOnce();
    expect(state.runGmailOAuth).toHaveBeenCalledWith(expect.objectContaining({ access: 'counts' }));
    expect(state.authenticateOnly).not.toHaveBeenCalled();
  });

  it('verifies the new OAuth client against the selected mailbox before updating credentials', async () => {
    const state = gmailSetup();
    const { credentials } = state.deps;
    const mailbox = gmailAccount();
    const target = gmailClientSecretTarget(mailbox.user);
    const prompt = vi.fn().mockResolvedValueOnce('replacement-client').mockResolvedValueOnce('replacement-value');
    const verifyGmailHttps = vi.fn(async (candidate, reader) => {
      expect(candidate.user).toBe(mailbox.user);
      expect(reader.read(target).read()).toBe('replacement-value');
      expect(credentials!.read(target)!.read()).toBe(SYNTHETIC_CLIENT_SECRET_2);
    });
    const saveGmailAuth = vi.fn(async () => {});
    await runEnrollmentCli(['gmail-repair', '--replace-client'], {
      ...state.deps, prompt, verifyGmailHttps, saveGmailAuth,
    });
    expect(prompt).toHaveBeenNthCalledWith(2, 'Gmail OAuth client secret', { secret: true });
    expect(verifyGmailHttps).toHaveBeenCalledOnce();
    expect(saveGmailAuth).toHaveBeenCalledWith(mailbox, expect.objectContaining({ clientId: 'replacement-client' }));
    expect(credentials!.read(target)!.read()).toBe('replacement-value');
    expect(state.output.join('')).not.toContain('replacement-value');
  });

  it.each(['verify', 'save'])('preserves both previous credentials after %s failure', async stage => {
    const state = gmailSetup();
    const backend = state.deps.credentials!;
    const user = gmailAccount().user;
    const fail = async () => { throw new Error('private diagnostic'); };
    const pass = async () => {};
    await expect(runEnrollmentCli(['gmail-repair', 'gmail-account', '--replace-client'], {
      ...state.deps, verifyGmailHttps: stage === 'verify' ? fail : pass,
      saveGmailAuth: stage === 'save' ? fail : pass,
    })).rejects.toThrow(/Gmail repair failed/);
    expect(backend.read(gmailClientSecretTarget(user))!.read()).toBe(SYNTHETIC_CLIENT_SECRET_2);
    expect(backend.read(credentialTarget('gmail', user))).toBeUndefined();
  });

  it('refuses piped OAuth client replacements or duplicate accounts sharing credentials', async () => {
    const state = gmailSetup([gmailAccount(), { ...gmailAccount(), id: 'duplicate' }]);
    const args = ['gmail-repair', 'gmail-account', '--replace-client'];
    await expect(runEnrollmentCli(args, { ...state.deps, prompt: undefined, stdinIsTTY: false }))
      .rejects.toThrow(/interactive/);
    await expect(runEnrollmentCli(args, state.deps)).rejects.toThrow(/shared/);
    expect(state.runGmailOAuth).not.toHaveBeenCalled();
  });

  it('reauthorizes Gmail with the bound client secret and verifies the replacement', async () => {
    const state = gmailSetup();
    await runEnrollmentCli(['gmail-repair'], state.deps);
    expect(state.runGmailOAuth).toHaveBeenCalledWith(expect.objectContaining({
      clientId: 'desktop-client-id',
      clientSecret: SYNTHETIC_CLIENT_SECRET_2,
      loginHint: 'owner@gmail.com',
    }));
    expect(state.disposed).toEqual([true]);
    expect(state.rotate.mock.calls[0]![0]).toEqual(expect.objectContaining({
      target: credentialTarget('gmail', 'owner@gmail.com'),
      expectedTarget: credentialTarget('gmail', 'owner@gmail.com'),
      replacement: 'dummy-new-refresh-token',
    }));
    expect(state.authenticateOnly).toHaveBeenCalledOnce();
    expect(state.output.join('')).not.toContain('dummy-client-secret');
    expect(state.output.join('')).not.toContain('dummy-new-refresh-token');
  });

  it('uses Gmail HTTPS verification during rotation when requested', async () => {
    vi.stubEnv('IMAP_MCP_GMAIL_TRANSPORT', 'https');
    try {
      const state = gmailSetup();
      const verifyGmailHttps = vi.fn(async () => undefined);
      await runEnrollmentCli(['gmail-repair'], { ...state.deps, verifyGmailHttps });
      expect(state.rotate).toHaveBeenCalledOnce();
      expect(verifyGmailHttps).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'gmail-account' }),
        state.deps.credentials,
      );
      expect(state.authenticateOnly).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('selects one Gmail account from multiple eligible accounts', async () => {
    const second = gmailAccount('second@gmail.com');
    second.id = 'second-gmail';
    delete (second.auth as { clientSecretTarget?: string }).clientSecretTarget;
    const state = gmailSetup([gmailAccount(), second]);
    await runEnrollmentCli(['gmail-repair', 'second-gmail'], state.deps);
    expect(state.rotate.mock.calls[0]![0].target).toBe(credentialTarget('gmail', 'second@gmail.com'));
  });
});
