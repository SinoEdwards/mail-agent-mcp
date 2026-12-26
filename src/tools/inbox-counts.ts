import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { GmailAuthorizationError } from '../credentials/gmail-token-exchange.js';
import type { AccountManager } from '../services/account-manager.js';
import type { GmailApiService } from '../services/gmail-api-service.js';
import type { ImapService } from '../services/imap-service.js';

const provider = z.enum(['qq', 'gmail']);
const result = z.union([
  z.object({ provider, unread: z.number().int().nonnegative() }),
  z.object({ provider, error: z.enum(['not_configured', 'multiple_accounts', 'incomplete', 'unavailable', 'invalid_client', 'invalid_grant']) }),
]);

export function inboxCountsTool(
  server: McpServer,
  accounts: AccountManager,
  imap: ImapService,
  gmail: GmailApiService,
): void {
  async function count(p: z.infer<typeof provider>, all?: boolean): Promise<z.infer<typeof result>> {
    try {
      const ids = accounts.getProviderIds(p);
      if (!ids.length) return { provider: p, error: 'not_configured' };
      if (ids.length > 1 && !all) return { provider: p, error: 'multiple_accounts' };
      if (ids.length > 10 || new Set(ids).size !== ids.length) return { provider: p, error: 'incomplete' };
      let unread = 0;
      const seen = new Set<string>();
      for (const id of ids) {
        const account = accounts.getAccount(id);
        if (account?.auth?.provider !== p) return { provider: p, error: 'unavailable' };
        const target = account.auth.credentialTarget;
        if (target && seen.has(target)) return { provider: p, error: 'incomplete' };
        seen.add(target);
        try {
          unread += p === 'gmail' ? await gmail.inboxUnreadCount(account) : await imap.inboxUnreadCount(account.id);
          if (!Number.isSafeInteger(unread)) return { provider: p, error: 'incomplete' };
        } catch (error) {
          if (ids.length > 1) return { provider: p, error: 'incomplete' };
          throw error;
        }
      }
      return { provider: p, unread };
    } catch (error) {
      return { provider: p, error: error instanceof GmailAuthorizationError ? error.code : 'unavailable' };
    }
  }

  server.registerTool('mail_inbox_counts', {
    title: 'QQ Mail + Gmail unread counts',
    description: 'Count unread INBOX messages without reading subjects, senders, bodies or attachments. Choose qq, gmail or both. By default requires one enrolled account per selected provider. Set allAccounts only for an explicit combined total. Report errors separately, never as zero.',
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      provider: z.enum(['qq', 'gmail', 'both']),
      allAccounts: z.boolean().optional().describe('Sum all accounts of each selected provider, up to ten. No partial totals.'),
    },
    outputSchema: { inboxes: z.array(result) },
  }, async ({ provider, allAccounts }) => {
    const inboxes = provider === 'both'
      ? await Promise.all([count('qq', allAccounts), count('gmail', allAccounts)])
      : [await count(provider, allAccounts)];
    const structuredContent = { inboxes };
    return {
      isError: inboxes.every(i => 'error' in i),
      structuredContent,
      content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
    };
  });
}
