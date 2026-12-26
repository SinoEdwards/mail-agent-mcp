// Verify discovery against the built stdio process without using an enrolled profile.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const bundle = process.argv[2];
const entry = bundle ?? fileURLToPath(new URL('../dist/index.js', import.meta.url));
const dir = await mkdtemp(join(tmpdir(), 'mail-agent-discovery-'));
const minimal = ['imap_list_accounts', 'mail_inbox_digest'];
try {
  for (const [profile, args, env] of [
    ['counts', ['--counts'], { IMAP_MCP_ENABLED_TOOLS: 'mail_inbox_counts,imap_confirm_send' }],
    ['digest', ['--digest'], {}],
    ['read-only', ['--read-only'], {}],
    [bundle ? 'counts' : 'digest', [], bundle ? {} : { IMAP_MCP_ENABLED_TOOLS: minimal.join(',') }],
    ['full', [], {}],
  ]) {
    const client = new Client({ name: 'discovery-check', version: '1' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [entry, ...(bundle ? [] : args)],
      cwd: bundle ? process.cwd() : dir,
      env: {
        ...env, IMAP_MCP_CONFIG_DIR: dir, IMAP_DOWNLOAD_DIR: dir,
        ...(bundle && (args.length || profile === 'full') ? { MAIL_AGENT_ACCESS: profile } : {}),
      },
    });
    try {
      await client.connect(transport);
      const info = client.getServerVersion();
      assert.match(info.title, /QQ Mail.*Gmail/);
      assert.match(client.getInstructions(), profile === 'counts' ? /mail_inbox_counts/ : /mail_inbox_digest/);
      const { tools } = await client.listTools();
      const names = tools.map(t => t.name);
      if (profile === 'counts') {
        assert.deepEqual(names, ['mail_inbox_counts']);
        const counts = await client.callTool({ name: 'mail_inbox_counts', arguments: { provider: 'both' } });
        assert.deepEqual(counts.structuredContent.inboxes, [
          { provider: 'qq', error: 'not_configured' }, { provider: 'gmail', error: 'not_configured' },
        ]);
        assert.equal(counts.isError, true);
        const denied = await client.callTool({ name: 'imap_list_accounts', arguments: {} });
        assert.equal(denied.isError, true);
        console.log(profile, info.title, names.length, 'tool, isolated profile OK');
        continue;
      }
      if (profile === 'digest') assert.deepEqual([...names].sort(), minimal);
      if (profile === 'read-only' || profile === 'full') {
        assert.ok(names.includes('mail_doctor'));
        const diagnosis = await client.callTool({ name: 'mail_doctor', arguments: { accountId: 'synthetic-missing' } });
        assert.equal(diagnosis.isError, true);
        assert.deepEqual(diagnosis.structuredContent, { status: 'not_configured', next: 'open_setup' });
      }
      assert.equal(names.includes('imap_confirm_send'), profile === 'full');
      for (const tool of tools) {
        assert.doesNotMatch(JSON.stringify(tool), /\bimap_(send_email|reply_to_email|forward_email)\b/, tool.name);
      }
      assert.equal(client.getInstructions().includes('imap_confirm_send'), profile === 'full');
      assert.ok(tools.find(t => t.name === 'mail_inbox_digest')?.outputSchema);
      const accounts = await client.callTool({ name: 'imap_list_accounts', arguments: {} });
      assert.deepEqual(JSON.parse(accounts.content[0].text), { accounts: [] });
      const missing = await client.callTool({
        name: 'mail_inbox_digest', arguments: { accountIds: ['synthetic-missing'] },
      });
      assert.equal(missing.isError, true);
      assert.equal(missing.structuredContent.inboxes[0].error, 'account_not_found');
      console.log(profile, info.title, names.length, 'tools, isolated profile OK');
    } finally {
      await client.close();
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
