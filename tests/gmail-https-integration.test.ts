import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AccountAuthResolver } from '../src/credentials/account-auth.js';
import { credentialTarget } from '../src/credentials/credential-backend.js';
import type { AccountManager } from '../src/services/account-manager.js';
import { GmailApiService } from '../src/services/gmail-api-service.js';
import type { ImapService } from '../src/services/imap-service.js';
import { SmtpService } from '../src/services/smtp-service.js';
import type { SpamService } from '../src/services/spam-service.js';
import { registerTools } from '../src/tools/index.js';
import type { ImapAccount } from '../src/types/index.js';

const mailbox = 'sender@example.test';
const SYNTHETIC_OAUTH_VALUE = ['synthetic', 'oauth-value'].join('-');

async function connect(readOnly = false) {
  vi.stubEnv('IMAP_MCP_GMAIL_TRANSPORT', 'https');
  vi.stubEnv('IMAP_MCP_ENABLED_TOOLS', undefined);
  vi.stubEnv('IMAP_MCP_READ_ONLY', readOnly ? 'true' : undefined);
  const server = new McpServer({ name: 'mail-agent-test', version: '1.0.0' });
  const client = new Client({ name: 'mail-agent-test-client', version: '1.0.0' });
  const account: ImapAccount = {
    id: 'test-account', name: 'Test Gmail', user: mailbox, password: '',
    host: 'imap.gmail.com', port: 993, tls: true,
    auth: { provider: 'gmail', kind: 'oauth2', credentialTarget: credentialTarget('gmail', mailbox) },
  };
  const resolver = new AccountAuthResolver({
    read: () => ({ read: () => SYNTHETIC_OAUTH_VALUE, dispose: () => undefined }),
  }, async () => SYNTHETIC_OAUTH_VALUE);
  const request = vi.fn<typeof fetch>(async (input, init) => {
    const path = new URL(input.toString()).pathname;
    if (init?.method === 'GET' && path.endsWith('/profile')) {
      return Response.json({ emailAddress: mailbox });
    }
    expect(init?.method).toBe('POST');
    expect(path).toBe('/gmail/v1/users/sender%40example.test/messages/send');
    return Response.json({ id: 'synthetic-message', threadId: 'synthetic-thread' });
  });
  const gmailApi = new GmailApiService(resolver, {
    transport: () => ({ fetch: request, close: async () => undefined, usingProxy: false }),
  });
  const testConnection = vi.fn();
  const appendToSentFolder = vi.fn();
  const smtp = new SmtpService(resolver);
  const sendSmtp = vi.spyOn(smtp, 'sendEmail').mockRejectedValue(new Error('Unexpected SMTP attempt'));
  registerTools(
    server,
    { testConnection, appendToSentFolder } as unknown as ImapService,
    { getAccount: () => account, resolveAccountId: () => account.id } as unknown as AccountManager,
    smtp,
    {} as SpamService,
    gmailApi,
  );
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, server, request, testConnection, sendSmtp, appendToSentFolder };
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError).not.toBe(true);
  const content = result.content as Array<{ type: string; text: string }>;
  expect(content[0]?.type).toBe('text');
  return JSON.parse(content[0]!.text);
}

describe('Gmail HTTPS mode through MCP', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('checks the mailbox and confirms an HTTPS send through the same preview tools', async () => {
    const { client, server, request, testConnection, sendSmtp, appendToSentFolder } = await connect();
    try {
      await expect(call(client, 'imap_test_account', { accountId: 'test-account' }))
        .resolves.toMatchObject({ success: true, transport: 'gmail-api' });
      const preview = await call(client, 'imap_preview_send_email', {
        to: 'receiver@example.test', subject: 'Synthetic MIME', text: 'Synthetic body',
      });
      expect(preview.summary.transport).toBe('gmail-api');
      expect(request).toHaveBeenCalledTimes(1);

      const confirmation = { draftId: preview.draftId, confirmed: true };
      await expect(call(client, 'imap_confirm_send', confirmation)).resolves.toEqual({
        status: 'sent', gmailMessage: { id: 'synthetic-message', threadId: 'synthetic-thread' },
      });
      await expect(call(client, 'imap_confirm_send', confirmation)).resolves.toEqual({ status: 'already_sent' });
      expect(request.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST']);
      expect(testConnection).not.toHaveBeenCalled();
      expect(sendSmtp).not.toHaveBeenCalled();
      expect(appendToSentFolder).not.toHaveBeenCalled();
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('keeps the read-only tool surface when Gmail HTTPS is enabled', async () => {
    const { client, server, request } = await connect(true);
    try {
      const tools = (await client.listTools()).tools.map(tool => tool.name);
      expect(tools).toHaveLength(21);
      expect(tools).toContain('gmail_api_search_messages');
      expect(tools).not.toContain('imap_confirm_send');
      expect(tools).not.toContain('gmail_api_preview_reply_to_message');
      expect(request).not.toHaveBeenCalled();
    } finally {
      await client.close();
      await server.close();
    }
  });
});
