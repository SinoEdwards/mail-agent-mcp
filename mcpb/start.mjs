// Keep bundle startup independent of the client's working directory.
if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('This bundle requires Windows x64 and x64 Node.js 22.12+.');
}
const profile = process.argv[2] ?? process.env.MAIL_AGENT_ACCESS ?? 'counts';
if (process.argv.length > 3 || !['counts', 'digest', 'read-only', 'full'].includes(profile)) {
  throw new Error('Choose one mail access profile: counts, digest, read-only or full.');
}
process.argv.splice(2, Infinity, ...(profile === 'full' ? [] : ['--' + profile]));
process.env.IMAP_MCP_SKIP_DOTENV = '1';
process.env.IMAP_MCP_GMAIL_TRANSPORT ??= 'https';
await import('./index.js');
