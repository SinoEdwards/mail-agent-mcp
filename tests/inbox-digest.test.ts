import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { GmailAuthorizationError } from '../src/credentials/gmail-token-exchange.js';
import { registerTools } from '../src/tools/index.js';

const accounts = [
  { id: 'q', auth: { kind: 'credential', provider: 'qq' } },
  { id: 'g', auth: { kind: 'oauth2', provider: 'gmail' } },
];
const tool = 'mail_inbox_digest';

async function setup(allow?: string, configured = accounts) {
  vi.stubEnv('IMAP_MCP_ENABLED_TOOLS', allow);
  vi.stubEnv('IMAP_MCP_READ_ONLY', 'true');
  vi.stubEnv('IMAP_MCP_GMAIL_TRANSPORT', 'smtp');
  const server = new McpServer({ name: 'test', version: '1' });
  const client = new Client({ name: 'test', version: '1' });
  const getLatestEmails = vi.fn().mockResolvedValue([{
    uid: 42, from: 'q@example.test', subject: 'QQ', date: new Date(0), flags: ['\\Seen'],
    textContent: 'private body',
  }]);
  const searchMessages = vi.fn().mockResolvedValue({ messages: [{ id: '42' }] });
  const getMessage = vi.fn().mockResolvedValue({
    id: '42', labelIds: ['UNREAD'], from: 'g@example.test', subject: 'Gmail', body: 'private body',
  });
  const getAccount = vi.fn((id: string) => configured.find(account => account.id === id));
  const getProviderIds = vi.fn((p: string) => configured.filter(a => a.auth.provider === p).map(a => a.id));
  const qqCount = vi.fn().mockResolvedValue(0);
  const gmailCount = vi.fn().mockResolvedValue(4);
  registerTools(server, { getLatestEmails, inboxUnreadCount: qqCount } as any,
    { getAccount, getProviderIds, getAllAccounts: () => accounts } as any,
    {} as any, {} as any, { searchMessages, getMessage, inboxUnreadCount: gmailCount } as any);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  await client.connect(a);
  const digest = (args: Record<string, unknown>) => client.callTool({ name: tool, arguments: args });
  const counts = (provider: string) => client.callTool({ name: 'mail_inbox_counts', arguments: { provider } });
  return { client, counts, qqCount, gmailCount, digest, getLatestEmails, searchMessages, getMessage, getAccount };
}

afterEach(() => vi.unstubAllEnvs());

describe('private inbox counts', () => {
  it('returns only counts and provider labels, preserving real zeroes', async () => {
    const { client, counts, getLatestEmails, searchMessages, gmailCount } = await setup('mail_inbox_counts');
    expect((await counts('qq')).structuredContent).toEqual({ inboxes: [{ provider: 'qq', unread: 0 }] });
    expect(gmailCount).not.toHaveBeenCalled();
    expect((await counts('both')).structuredContent).toEqual({
      inboxes: [{ provider: 'qq', unread: 0 }, { provider: 'gmail', unread: 4 }],
    });
    gmailCount.mockRejectedValue(new Error('sensitive detail'));
    const result = await counts('both');
    expect(result.structuredContent).toEqual({
      inboxes: [{ provider: 'qq', unread: 0 }, { provider: 'gmail', error: 'unavailable' }],
    });
    expect(JSON.stringify(result)).not.toContain('sensitive detail');
    expect(getLatestEmails).not.toHaveBeenCalled();
    expect(searchMessages).not.toHaveBeenCalled();
    await client.close();
  });

  it('preserves actionable OAuth errors and stops if the selected provider changes', async () => {
    const { client, gmailCount, qqCount, counts, digest, getAccount, searchMessages } = await setup();
    gmailCount.mockRejectedValue(new GmailAuthorizationError('invalid_client', 401));
    expect((await counts('gmail')).structuredContent).toEqual({
      inboxes: [{ provider: 'gmail', error: 'invalid_client' }],
    });
    searchMessages.mockRejectedValue(new GmailAuthorizationError('invalid_grant', 400));
    expect((await digest({ accountIds: ['g'] })).structuredContent).toMatchObject({
      status: 'error', inboxes: [{ error: 'invalid_grant' }],
    });
    getAccount.mockReturnValueOnce(accounts[1]);
    expect((await counts('qq')).structuredContent).toEqual({
      inboxes: [{ provider: 'qq', error: 'unavailable' }],
    });
    expect(qqCount).not.toHaveBeenCalled();
    await client.close();
  });

  it('sums distinct accounts only on opt-in and never presents partial sums as totals', async () => {
    const { client, gmailCount } = await setup('mail_inbox_counts', [accounts[1], { ...accounts[1], id: 'g2' }]);
    const all = () => client.callTool({ name: 'mail_inbox_counts', arguments: { provider: 'gmail', allAccounts: true } });
    expect((await all()).structuredContent).toEqual({ inboxes: [{ provider: 'gmail', unread: 8 }] });
    gmailCount.mockRejectedValueOnce(new Error('private'));
    expect((await all()).structuredContent).toEqual({ inboxes: [{ provider: 'gmail', error: 'incomplete' }] });
    await client.close();
  });

  it('refuses implicit account selection with duplicate or absent providers', async () => {
    const { client, counts, qqCount, gmailCount } = await setup('mail_inbox_counts', [accounts[0], accounts[0]]);
    const result = await counts('both');
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({ inboxes: [
      { provider: 'qq', error: 'multiple_accounts' }, { provider: 'gmail', error: 'not_configured' },
    ] });
    expect(qqCount).not.toHaveBeenCalled();
    expect(gmailCount).not.toHaveBeenCalled();
    await client.close();
  });
});

describe('mixed inbox digest through MCP', () => {
  it('discovers providers and reads only selected headers with distinct follow-up IDs', async () => {
    const { client, digest, getLatestEmails, searchMessages, getMessage } = await setup();
    const listed = (await client.listTools()).tools.find(t => t.name === tool);
    expect(listed?.annotations?.readOnlyHint).toBe(true);
    expect(listed?.outputSchema).toBeDefined();
    const accountList = await client.callTool({ name: 'imap_list_accounts', arguments: {} });
    expect(JSON.parse((accountList.content as any)[0].text).accounts.map((a: any) => a.provider))
      .toEqual(['qq', 'gmail']);
    const result = await digest({ accountIds: ['q', 'g'], perAccount: 1 });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({ status: 'ok', inboxes: [
      { accountId: 'q', status: 'ok', messages: [{ subject: 'QQ', unread: false,
        ref: { folder: 'INBOX', uid: 42 } }] },
      { accountId: 'g', status: 'ok', messages: [{ subject: 'Gmail', unread: true,
        ref: { messageId: '42' } }] },
    ] });
    expect(JSON.parse((result.content as any)[0].text)).toEqual(result.structuredContent);
    expect(JSON.stringify(result)).not.toContain('private body');
    expect(getLatestEmails).toHaveBeenCalledExactlyOnceWith('q', 'INBOX', 1, { includeBody: false });
    expect(searchMessages).toHaveBeenCalledExactlyOnceWith(accounts[1], { labelId: 'INBOX', maxResults: 1 });
    expect(getMessage).toHaveBeenCalledExactlyOnceWith(accounts[1], '42', { includeBody: false });
    await client.close();
  });

  it('distinguishes empty, failed and partial results without leaking errors or retrying via IMAP', async () => {
    const { client, digest, getLatestEmails, getMessage, searchMessages } = await setup(tool);
    expect((await client.listTools()).tools.map(t => t.name)).toEqual([tool]);
    getLatestEmails.mockResolvedValue([]);
    searchMessages.mockResolvedValue({ messages: [{ id: '42' }, { id: 'gone' }] });
    getMessage.mockResolvedValueOnce({ id: '42', subject: 'x'.repeat(9999), labelIds: [] })
      .mockRejectedValue(new Error('sensitive detail'));
    const mixed = await digest({ accountIds: ['g', 'q', 'missing'] });
    expect(mixed.structuredContent).toMatchObject({ status: 'partial', inboxes: [
      { status: 'partial', failedMessages: 1 }, { status: 'ok', messages: [] },
      { status: 'error', error: 'account_not_found' },
    ] });
    expect(JSON.stringify(mixed)).not.toContain('x'.repeat(300));
    searchMessages.mockRejectedValue(new Error('sensitive detail'));
    const failed = await digest({ accountIds: ['g'] });
    expect(failed.isError).toBe(true);
    expect(failed.structuredContent).toMatchObject({ status: 'error' });
    expect(JSON.stringify([mixed, failed])).not.toContain('sensitive detail');
    expect(getLatestEmails).toHaveBeenCalledTimes(1);
    await client.close();
  });

  it('reports all failed headers as an error and keeps a successful empty inbox distinct', async () => {
    const { client, digest, getMessage, searchMessages } = await setup();
    getMessage.mockRejectedValue(new Error('unavailable'));
    const failed = await digest({ accountIds: ['g'] });
    expect(failed.isError).toBe(true);
    expect(failed.structuredContent).toMatchObject({
      status: 'error', inboxes: [{ status: 'error', failedMessages: 1, error: 'metadata_unavailable' }],
    });
    searchMessages.mockResolvedValue({ messages: [] });
    const empty = await digest({ accountIds: ['g'] });
    expect(empty.structuredContent).toEqual({
      status: 'ok', inboxes: [{ accountId: 'g', status: 'ok', messages: [] }],
    });
    expect(searchMessages).toHaveBeenLastCalledWith(accounts[1], { labelId: 'INBOX', maxResults: 3 });
    await client.close();
  });

  it('rejects implicit, repeated or oversized selections before reading', async () => {
    const { client, digest, getAccount } = await setup();
    for (const args of [{}, { accountIds: [] }, { accountIds: ['g', 'g'] },
      { accountIds: ['q'], perAccount: 6 }, { accountIds: ['1','2','3','4','5','6'] }]) {
      expect((await digest(args)).isError).toBe(true);
    }
    expect(getAccount).not.toHaveBeenCalled();
    await client.close();
  });
});
