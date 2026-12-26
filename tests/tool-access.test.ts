import { describe, it, expect, afterEach } from 'vitest';
import {
  registerTools,
  resolveEnabledTools,
  READ_ONLY_TOOLS,
} from '../src/tools/index.js';

// Tool names that must NEVER appear in the read-only subset (they mutate
// mailboxes, send mail, or change stored config).
const DESTRUCTIVE_TOOLS = [
  'imap_delete_email',
  'imap_bulk_delete',
  'imap_bulk_delete_by_search',
  'imap_send_email',
  'imap_reply_to_email',
  'imap_forward_email',
  'imap_move_email',
  'imap_mark_as_read',
  'imap_mark_as_unread',
  'imap_flag_email',
  'imap_unflag_email',
  'imap_add_keyword',
  'imap_remove_keyword',
  'imap_remove_account',
  'imap_add_account',
  'imap_update_account',
  'imap_create_folder',
  'imap_delete_spam',
  'imap_delete_by_domain',
  'imap_add_spam_domain',
];

/** Collect the tool names that `registerTools` actually registers under the given env. */
function registeredToolsFor(env: Record<string, string | undefined>): string[] {
  const saved: Record<string, string | undefined> = {};
  for (const key of ['IMAP_MCP_ENABLED_TOOLS', 'IMAP_MCP_READ_ONLY']) {
    saved[key] = process.env[key];
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }

  const names: string[] = [];
  const fakeServer = { registerTool: (name: string) => names.push(name) };
  const stub: any = {};
  try {
    registerTools(fakeServer as any, stub, stub, stub, stub, stub);
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
  return names;
}

describe('resolveEnabledTools', () => {
  it('returns null (all tools) when nothing is configured', () => {
    expect(resolveEnabledTools({})).toBeNull();
  });

  it('returns the read-only subset when IMAP_MCP_READ_ONLY is truthy', () => {
    const set = resolveEnabledTools({ IMAP_MCP_READ_ONLY: 'true' });
    expect(set).toEqual(new Set(READ_ONLY_TOOLS));
  });

  it.each(['1', 'true', 'YES', 'On'])(
    'treats %s as enabling read-only mode',
    (value) => {
      expect(resolveEnabledTools({ IMAP_MCP_READ_ONLY: value })).not.toBeNull();
    }
  );

  it.each(['0', 'false', 'no', ''])(
    'treats %s as NOT enabling read-only mode',
    (value) => {
      expect(resolveEnabledTools({ IMAP_MCP_READ_ONLY: value })).toBeNull();
    }
  );

  it('returns the explicit allowlist from IMAP_MCP_ENABLED_TOOLS', () => {
    const set = resolveEnabledTools({
      IMAP_MCP_ENABLED_TOOLS: 'imap_search_emails, imap_get_email',
    });
    expect(set).toEqual(new Set(['imap_search_emails', 'imap_get_email']));
  });

  it('normalizes names without the imap_ prefix and mixed casing', () => {
    const set = resolveEnabledTools({
      IMAP_MCP_ENABLED_TOOLS: 'search_emails, IMAP_GET_EMAIL',
    });
    expect(set).toEqual(new Set(['imap_search_emails', 'imap_get_email']));
  });

  it('preserves explicit Gmail API tool names in an allowlist', () => {
    expect(resolveEnabledTools({ IMAP_MCP_ENABLED_TOOLS: 'GMAIL_API_GET_MESSAGE' }))
      .toEqual(new Set(['gmail_api_get_message']));
  });

  it('ignores empty entries and surrounding whitespace', () => {
    const set = resolveEnabledTools({
      IMAP_MCP_ENABLED_TOOLS: '  imap_list_folders ,, , imap_folder_status ',
    });
    expect(set).toEqual(new Set(['imap_list_folders', 'imap_folder_status']));
  });

  it('never widens read-only access when combined with an allowlist', () => {
    expect(registeredToolsFor({
      IMAP_MCP_ENABLED_TOOLS: 'mail_inbox_counts,imap_confirm_send,imap_delete_email,imap_add_account',
      IMAP_MCP_READ_ONLY: 'true',
    })).toEqual(['mail_inbox_counts']);
    expect(resolveEnabledTools({ IMAP_MCP_ENABLED_TOOLS: 'confirm_send', IMAP_MCP_READ_ONLY: '1' }))
      .toEqual(new Set());
    expect(() => resolveEnabledTools({ IMAP_MCP_READ_ONLY: 'ture' })).toThrow(/READ_ONLY/);
  });

  it('intersects CLI restrictions with environment settings and rejects unknown flags', () => {
    expect(resolveEnabledTools({}, ['--counts'])).toEqual(new Set(['mail_inbox_counts']));
    expect(resolveEnabledTools({ IMAP_MCP_ENABLED_TOOLS: 'imap_delete_email' }, ['--counts']))
      .toEqual(new Set());
    expect(resolveEnabledTools({}, ['--digest'])).toEqual(new Set(['imap_list_accounts', 'mail_inbox_digest']));
    expect(() => resolveEnabledTools({}, ['--count'])).toThrow(/Usage/);
    expect(() => resolveEnabledTools({}, ['--counts', '--digest'])).toThrow(/Usage/);
  });

  it('falls back to read-only when the explicit list is blank', () => {
    const set = resolveEnabledTools({
      IMAP_MCP_ENABLED_TOOLS: '  ,, ',
      IMAP_MCP_READ_ONLY: 'true',
    });
    expect(set).toEqual(new Set(READ_ONLY_TOOLS));
  });
});

describe('READ_ONLY_TOOLS subset', () => {
  it('includes core read tools', () => {
    expect(READ_ONLY_TOOLS).toContain('gmail_api_list_labels');
    expect(READ_ONLY_TOOLS).toContain('gmail_api_search_messages');
    expect(READ_ONLY_TOOLS).toContain('gmail_api_get_message');
    expect(READ_ONLY_TOOLS).toContain('gmail_api_list_attachments');
    expect(READ_ONLY_TOOLS).toContain('gmail_api_download_attachment');
    expect(READ_ONLY_TOOLS).not.toContain('gmail_api_preview_reply_to_message');
    expect(READ_ONLY_TOOLS).not.toContain('gmail_api_preview_forward_message');
    expect(READ_ONLY_TOOLS).toContain('imap_search_emails');
    expect(READ_ONLY_TOOLS).toContain('imap_get_email');
    expect(READ_ONLY_TOOLS).toContain('imap_list_folders');
  });

  it('excludes every destructive / mutating tool', () => {
    for (const tool of DESTRUCTIVE_TOOLS) {
      expect(READ_ONLY_TOOLS).not.toContain(tool);
    }
  });
});

describe('registerTools gating', () => {
  afterEach(() => {
    delete process.env.IMAP_MCP_ENABLED_TOOLS;
    delete process.env.IMAP_MCP_READ_ONLY;
  });

  it('keeps legacy direct-send tools hidden while exposing safe-send and save-draft when unrestricted', () => {
    const names = registeredToolsFor({});
    expect(names).toHaveLength(51);
    expect(names).toContain('mail_doctor');
    expect(names).toContain('imap_delete_email');
    expect(names).not.toContain('imap_send_email');
    expect(names).not.toContain('imap_reply_to_email');
    expect(names).not.toContain('imap_forward_email');
    expect(names).toContain('imap_preview_send_email');
    expect(names).toContain('imap_preview_reply_to_email');
    expect(names).toContain('imap_preview_forward_email');
    expect(names).toContain('gmail_api_preview_reply_to_message');
    expect(names).toContain('gmail_api_preview_forward_message');
    expect(names).toContain('imap_confirm_send');
    expect(names).toContain('imap_save_draft');
  });

  it('cannot restore legacy direct-send tools through an explicit allowlist', () => {
    const names = registeredToolsFor({
      IMAP_MCP_ENABLED_TOOLS: 'imap_send_email,imap_reply_to_email,imap_forward_email',
    });
    expect(names).toEqual([]);
  });

  it('applies the explicit allowlist to safe-send tools and does not add save-draft implicitly', () => {
    const names = registeredToolsFor({
      IMAP_MCP_ENABLED_TOOLS: 'imap_preview_send_email,imap_confirm_send',
    });
    expect(new Set(names)).toEqual(new Set(['imap_preview_send_email', 'imap_confirm_send']));
    expect(names).not.toContain('imap_preview_reply_to_email');
    expect(names).not.toContain('imap_preview_forward_email');
    expect(names).not.toContain('imap_save_draft');
  });

  it('registers only the read-only subset in read-only mode', () => {
    const names = registeredToolsFor({ IMAP_MCP_READ_ONLY: 'true' });
    expect(names).toHaveLength(24);
    expect(names).toContain('mail_doctor');
    expect(new Set(names)).toEqual(new Set(READ_ONLY_TOOLS));
    for (const tool of DESTRUCTIVE_TOOLS) {
      expect(names).not.toContain(tool);
    }
  });

  it('registers only the explicit allowlist', () => {
    const names = registeredToolsFor({
      IMAP_MCP_ENABLED_TOOLS: 'imap_search_emails,imap_get_email',
    });
    expect(new Set(names)).toEqual(
      new Set(['imap_search_emails', 'imap_get_email'])
    );
  });

  it('silently ignores unknown tool names in the allowlist', () => {
    const names = registeredToolsFor({
      IMAP_MCP_ENABLED_TOOLS: 'imap_search_emails,imap_does_not_exist',
    });
    expect(names).toEqual(['imap_search_emails']);
  });
});
