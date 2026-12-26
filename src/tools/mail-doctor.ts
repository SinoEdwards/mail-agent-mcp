import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { assertCredentialTarget } from '../credentials/account-auth.js';
import { GmailAuthorizationError } from '../credentials/gmail-token-exchange.js';
import { classifyNetworkError } from '../credentials/network-error.js';
import type { AccountManager } from '../services/account-manager.js';
import type { GmailApiService } from '../services/gmail-api-service.js';
import type { ImapService } from '../services/imap-service.js';
import type { ImapAccount } from '../types/index.js';

const status = z.enum(['ok', 'not_configured', 'unsafe_config', 'invalid_client', 'invalid_grant',
  'dns', 'tcp', 'timeout', 'tls', 'credentials', 'wrong_mailbox', 'scope', 'access_denied', 'unavailable']);
export type Diagnosis = z.infer<typeof status>;

export function diagnosis(error: unknown): Diagnosis {
  if (error instanceof GmailAuthorizationError) return error.code;
  const category = classifyNetworkError(error);
  if (category !== 'unknown') return category;
  const message = error instanceof Error ? error.message : '';
  for (const kind of ['dns', 'tcp', 'tls', 'timeout'] as const) {
    if (message.endsWith('(' + kind + ')')) return kind;
  }
  if (/timed out/i.test(message)) return 'timeout';
  if (/scope mismatch/.test(message)) return 'scope';
  if (/does not match the configured mailbox/.test(message)) return 'wrong_mailbox';
  if (/invalid_client/.test(message)) return 'invalid_client';
  if (/access_denied|status 403/.test(message)) return 'access_denied';
  if (/credential|authentication unavailable|QQ authentication|authorization code/i.test(message)
    || (error as { authenticationFailed?: boolean } | null)?.authenticationFailed) return 'credentials';
  return 'unavailable';
}

export async function checkMailbox(account: ImapAccount, imap: Pick<ImapService, 'authenticateOnly'>,
  gmail: Pick<GmailApiService, 'verifyAccount'>): Promise<Diagnosis> {
  if (!account.auth) return 'unsafe_config';
  try {
    assertCredentialTarget(account);
    if (account.auth.provider === 'qq' &&
      (account.host !== 'imap.qq.com' || account.port !== 993 || account.tls !== true)) return 'unsafe_config';
  } catch { return 'unsafe_config'; }
  try {
    if (account.auth.provider === 'gmail') await gmail.verifyAccount(account);
    else await imap.authenticateOnly(account);
    return 'ok';
  } catch (error) { return diagnosis(error); }
}

export function mailDoctorTool(server: McpServer, accounts: AccountManager, imap: ImapService, gmail: GmailApiService): void {
  server.registerTool('mail_doctor', {
    title: 'Check a QQ Mail or Gmail connection',
    description: 'Test one enrolled account ID from imap_list_accounts. Authenticates via QQ IMAP or Gmail HTTPS profile without opening messages. On failure use local Setup. Never request credentials in chat.',
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: { accountId: z.string().min(1).max(128) },
    outputSchema: { status, next: z.enum(['ready', 'open_setup', 'check_network', 'review_google_access']) },
  }, async ({ accountId }) => {
    let result: Diagnosis;
    try {
      const account = accounts.enrolledAccounts().find(a => a.id === accountId);
      result = account ? await checkMailbox(account, imap, gmail) : 'not_configured';
    } catch { result = 'unsafe_config'; }
    const next = result === 'ok' ? 'ready'
      : ['dns', 'tcp', 'tls', 'timeout'].includes(result) ? 'check_network'
      : ['scope', 'invalid_client', 'invalid_grant', 'access_denied', 'wrong_mailbox'].includes(result)
        ? 'review_google_access' : 'open_setup';
    const structuredContent = { status: result, next };
    return { isError: result !== 'ok', structuredContent, content: [{ type: 'text', text: JSON.stringify(structuredContent) }] };
  });
}
