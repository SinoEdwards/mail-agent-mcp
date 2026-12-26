import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { GmailAuthorizationError } from '../credentials/gmail-token-exchange.js';
import type { AccountManager } from '../services/account-manager.js';
import type { GmailApiService } from '../services/gmail-api-service.js';
import type { ImapService } from '../services/imap-service.js';

const provider = z.enum(['qq', 'gmail']);
const result = z.union([
  z.object({ provider, unread: z.number().int().nonnegative() }),
  z.object({ provider, error: z.enum(['not_configured', 'multiple_accounts', 'unavailable', 'invalid_client', 'invalid_grant']) }),
]);

export function inboxCountsTool(
  server: McpServer,
  accounts: AccountManager,
  imap: ImapService,
  gmail: GmailApiService,
): void {
  async function count(p: z.infer<typeof provider>): Promise<z.infer<typeof result>> {
    try {
      const ids = accounts.getProviderIds(p);
      if (!ids.length) return { provider: p, error: 'not_configured' };
      if (ids.length > 1) return { provider: p, error: 'multiple_accounts' };
      const account = accounts.getAccount(ids[0]);
      if (account?.auth?.provider !== p) return { provider: p, error: 'unavailable' };
      const unread = p === 'gmail'
        ? await gmail.inboxUnreadCount(account)
        : await imap.inboxUnreadCount(account.id);
      return { provider: p, unread };
    } catch (error) {
      return { provider: p, error: error instanceof GmailAuthorizationError ? error.code : 'unavailable' };
    }
  }

  server.registerTool('mail_inbox_counts', {
    title: 'QQ Mail + Gmail unread counts',
    description: 'Count unread INBOX messages without reading subjects, senders, bodies or attachments. Choose qq, gmail or both. Requires one enrolled account per selected provider. Report errors separately, never as zero.',
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: { provider: z.enum(['qq', 'gmail', 'both']) },
    outputSchema: { inboxes: z.array(result) },
  }, async ({ provider }) => {
    const inboxes = provider === 'both'
      ? await Promise.all([count('qq'), count('gmail')])
      : [await count(provider)];
    const structuredContent = { inboxes };
    return {
      isError: inboxes.every(i => 'error' in i),
      structuredContent,
      content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
    };
  });
}
