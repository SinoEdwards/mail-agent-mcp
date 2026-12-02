export function gmailHttpsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const transport = env.IMAP_MCP_GMAIL_TRANSPORT?.trim().toLowerCase();
  if (!transport || transport === 'smtp') return false;
  if (transport === 'https') return true;
  throw new Error('IMAP_MCP_GMAIL_TRANSPORT must be smtp or https');
}
