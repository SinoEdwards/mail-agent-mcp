import { z } from 'zod';
import { gmailAccessLevels } from './credentials/gmail-access.js';
import type { EnrollmentCliDependencies } from './enroll.js';
import type { ImapAccount } from './types/index.js';
import { diagnosis, type Diagnosis } from './tools/mail-doctor.js';

const field = z.string().trim().min(1).max(1024).regex(/^[^\x00-\x1f\x7f]+$/);
const access = z.enum(gmailAccessLevels);
const request = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }).strict(),
  z.object({ action: z.literal('check'), id: field }).strict(),
  z.object({ action: z.literal('repair'), id: field, access: access.optional(),
    clientId: field.optional(), secret: field.optional() }).strict(),
  z.object({ action: z.literal('add'), provider: z.enum(['qq', 'gmail']),
    email: z.string().trim().max(254).email(), name: field.optional(),
    access: access.optional(), clientId: field.optional(), secret: field }).strict(),
]);

type Dependencies = {
  accounts(): ImapAccount[];
  check(account: ImapAccount): Promise<Diagnosis>;
  enroll(args: string[], deps: EnrollmentCliDependencies): Promise<void>;
};
interface SetupResult {
  status: Diagnosis | 'invalid_input' | 'duplicate' | 'saved' | 'repair_failed';
  accounts?: Array<{ id: string; name: string; email: string; provider: string; access: string }>;
}

// Local UI only. No arbitrary command, prompt, provider endpoint or path comes from the form.
export async function setupAction(input: unknown, deps: Dependencies): Promise<SetupResult> {
  const parsed = request.safeParse(input);
  if (!parsed.success) return { status: 'invalid_input' };
  const req = parsed.data;
  try {
    const accounts = deps.accounts();
    if (req.action === 'list') {
      return { status: 'ok', accounts: accounts.map(a => ({
        id: a.id, name: a.name, email: a.user, provider: a.auth!.provider,
        access: a.auth?.kind === 'oauth2' ? a.auth.access ?? 'legacy' : 'provider',
      })) };
    }
    let args: string[];
    const fields = new Map<string, string>();
    if (req.action === 'add') {
      if (accounts.some(a => a.auth?.provider === req.provider && a.user.toLowerCase() === req.email.toLowerCase())) {
        return { status: 'duplicate' };
      }
      fields.set('Email address', req.email);
      fields.set('Account name', req.name ?? req.email);
      args = [req.provider];
    } else {
      const found = accounts.find(a => a.id === req.id);
      if (!found?.auth) return { status: 'not_configured' };
      if (req.action === 'check') return { status: await deps.check(found) };
      if (found.auth.provider === 'qq' &&
        (found.host !== 'imap.qq.com' || found.port !== 993 || found.tls !== true)) return { status: 'unsafe_config' };
      args = [found.auth.provider + '-repair', found.id];
    }
    if (args[0].startsWith('gmail')) {
      if (!req.access || Boolean(req.clientId) !== Boolean(req.secret)
        || (req.action === 'add' && !req.clientId)) return { status: 'invalid_input' };
      if (req.clientId && req.secret) {
        fields.set('Gmail OAuth desktop client ID', req.clientId);
        fields.set('Gmail OAuth client secret', req.secret);
        if (req.action === 'repair') args.push('--replace-client');
      }
      args.push('--access=' + req.access);
    } else {
      if (!req.secret || req.clientId || req.access) return { status: 'invalid_input' };
      fields.set('QQ Mail authorization code', req.secret);
    }
    await deps.enroll(args, {
      writeOutput: () => {},
      prompt: async label => {
        const value = fields.get(label);
        if (!value) throw new Error('Unknown prompt');
        return value;
      },
    });
    return { status: 'saved' };
  } catch (error) {
    if (error instanceof Error && /rollback failed|inconsistent/.test(error.message)) return { status: 'repair_failed' };
    return { status: diagnosis(error) };
  }
}

export async function readSetupRequest(): Promise<unknown> {
  let data = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    data += chunk;
    if (data.length > 16384) throw new Error('Invalid request');
  }
  return JSON.parse(data);
}
