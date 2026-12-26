export const gmailAccessLevels = ['counts', 'digest', 'read-only', 'full'] as const;
export type GmailAccess = typeof gmailAccessLevels[number];

export function requireGmailAccess(granted: GmailAccess, needed: GmailAccess): void {
  const level = gmailAccessLevels.indexOf(granted);
  if (level < 0 || level < gmailAccessLevels.indexOf(needed)) {
    throw new Error('Gmail access restricted. Check the account profile in Setup.');
  }
}

const prefix = 'https://www.googleapis.com/auth/gmail.';
export function gmailScope(access: GmailAccess): string {
  requireGmailAccess(access, 'counts');
  // Profile verification and INBOX status both support metadata. labels would allow label changes.
  if (access === 'counts' || access === 'digest') return prefix + 'metadata';
  return prefix + 'readonly' + (access === 'full' ? ' ' + prefix + 'send' : '');
}

export function verifyScope(access: GmailAccess, actual: unknown): void {
  const expected = gmailScope(access).split(' ').sort().join(' ');
  if (typeof actual !== 'string' || actual.trim().split(/\s+/).sort().join(' ') !== expected) {
    throw new Error('Gmail OAuth scope mismatch. Review the Google consent and authorize again.');
  }
}
