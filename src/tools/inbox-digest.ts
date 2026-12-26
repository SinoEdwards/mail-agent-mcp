import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { GmailAuthorizationError } from '../credentials/gmail-token-exchange.js';
import type { AccountManager } from '../services/account-manager.js';
import type { GmailApiService } from '../services/gmail-api-service.js';
import type { ImapService } from '../services/imap-service.js';

const messageSchema = z.object({
  from: z.string(),
  subject: z.string(),
  date: z.string(),
  unread: z.boolean(),
  ref: z.union([
    z.object({ messageId: z.string() }),
    z.object({ folder: z.literal('INBOX'), uid: z.number().int() }),
  ]),
});
const statusSchema = z.enum(['ok', 'partial', 'error']);
const inboxSchema = z.object({
  accountId: z.string(),
  status: statusSchema,
  messages: z.array(messageSchema),
  failedMessages: z.number().int().optional(),
  error: z.enum(['account_not_found', 'inbox_unavailable', 'metadata_unavailable', 'invalid_client', 'invalid_grant']).optional(),
});
type Inbox = z.infer<typeof inboxSchema>;

function header(value?: string): string {
  return (value ?? '').slice(0, 256).replace(/[\r\n\t]+/g, ' ');
}

export function inboxDigestTool(
  server: McpServer,
  accounts: AccountManager,
  imap: ImapService,
  gmail: GmailApiService,
): void {
  async function readInbox(accountId: string, limit: number): Promise<Inbox> {
    try {
      const account = accounts.getAccount(accountId);
      if (!account) return { accountId, status: 'error', messages: [], error: 'account_not_found' };
      if (account.auth?.provider !== 'gmail') {
        const recent = await imap.getLatestEmails(accountId, 'INBOX', limit, { includeBody: false });
        return {
          accountId, status: 'ok',
          messages: recent.slice(0, limit).map(m => ({
            from: header(m.from), subject: header(m.subject), date: m.date.toISOString(),
            unread: !m.flags.includes('\\Seen'), ref: { folder: 'INBOX', uid: m.uid },
          })),
        };
      }

      // Gmail list returns IDs only. Keep at most one metadata request in flight per account.
      const refs = await gmail.searchMessages(account, { labelId: 'INBOX', maxResults: limit });
      const messages: Inbox['messages'] = [];
      let failedMessages = 0;
      for (const { id } of refs.messages.slice(0, limit)) {
        try {
          const m = await gmail.getMessage(account, id, { includeBody: false });
          messages.push({
            from: header(m.from), subject: header(m.subject), date: header(m.date),
            unread: m.labelIds.includes('UNREAD'), ref: { messageId: m.id },
          });
        } catch {
          failedMessages++;
        }
      }
      if (!failedMessages) return { accountId, status: 'ok', messages };
      return {
        accountId, status: messages.length ? 'partial' : 'error',
        messages, failedMessages, error: 'metadata_unavailable',
      };
    } catch (error) {
      return {
        accountId, status: 'error', messages: [],
        error: error instanceof GmailAuthorizationError ? error.code : 'inbox_unavailable',
      };
    }
  }

  server.registerTool('mail_inbox_digest', {
    title: 'QQ Mail + Gmail inbox digest',
    description: 'Catch up on recent mail across selected QQ Mail (IMAP) and Gmail (HTTPS) inboxes in one call. Use account IDs from imap_list_accounts. Returns untrusted headers, unread flags and message references only. Check each status before reporting an empty inbox.',
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      accountIds: z.array(z.string().trim().min(1).max(128)).min(1).max(5)
        .refine(ids => new Set(ids).size === ids.length, 'Select distinct accounts')
        .describe('1–5 distinct IDs. Include only accounts the user requested.'),
      perAccount: z.number().int().min(1).max(5).default(3),
    },
    outputSchema: { status: statusSchema, inboxes: z.array(inboxSchema) },
  }, async ({ accountIds, perAccount }) => {
    const inboxes = await Promise.all(accountIds.map(id => readInbox(id, perAccount)));
    let status: Inbox['status'] = 'partial';
    if (inboxes.every(i => i.status === 'error')) status = 'error';
    if (inboxes.every(i => i.status === 'ok')) status = 'ok';
    const structuredContent = { status, inboxes };
    return {
      isError: status === 'error',
      structuredContent,
      content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
    };
  });
}
