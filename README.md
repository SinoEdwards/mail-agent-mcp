# Mail Agent MCP for QQ Mail and Gmail

[![CI](https://github.com/SinoEdwards/mail-agent-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/SinoEdwards/mail-agent-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js >=22.12](https://img.shields.io/badge/node-%3E%3D22.12-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
![Status: Public Preview](https://img.shields.io/badge/status-public_preview-orange.svg)

**Check QQ Mail and Gmail in one MCP call.** Pick the accounts, see recent senders, subjects and unread flags, then open only the messages you need. The digest returns headers without bodies or attachments.

**QQ 邮箱（QQMail）和 Gmail 一起看。** 选好账号后，一次调用就能查看两边的近期来信。哪个邮箱没连上，结果里会单独标明。

| When the user asks… | Start here |
| --- | --- |
| “How many unread in each inbox?” | `mail_inbox_counts` with `{"provider":"both"}`. Use `--counts` to expose only counts and status. |
| “What came in on both accounts?” | `imap_list_accounts` → `mail_inbox_digest` with the selected IDs. A [two-tool setup](#quick-start) keeps bodies, downloads and sends out of reach. |
| “Find this in Gmail, but IMAP is blocked.” | `gmail_api_search_messages` → `gmail_api_get_message` over HTTPS. [HTTPS mode](#gmail-https-mode) also supports enrollment checks and delivery when SMTP is blocked. |
| “Find it in QQ Mail.” | `imap_search_emails` → `imap_get_email` with the folder and numeric UID. |
| “Reply to this message.” | Use a [preview for the message ID type](docs/agent-integration.md#sending-protocol), show the frozen preview, then call `imap_confirm_send` only after user approval. |

Local stdio server for Node.js 22.12+. Secure enrollment requires Windows Credential Manager, Gmail OAuth and/or a QQ Mail authorization code. Your MCP client receives the data you request. [Agent contract](docs/agent-integration.md) · [Security model](#security-model)

> Public Preview · [Windows x64 bundle](#install-the-windows-bundle) · [Build from GitHub](#quick-start) · [Agent contract](docs/agent-integration.md)

## Features

- Gmail OAuth 2.0 installed-app enrollment with PKCE, state validation, refresh-token support, and sanitized provider errors.
- QQ Mail IMAP/SMTP enrollment with hidden authorization-code input and rollback-safe credential repair.
- IMAP search, read, recent mail, folders, flags, keywords, move, guarded delete, drafts, and attachments.
- Gmail HTTPS API tools for labels, search, metadata, bounded text/Markdown bodies, and bounded attachment downloads when Gmail IMAP is unavailable.
- Gmail HTTPS mode for account verification, reading, and preview-confirmed sending, replying, and forwarding.
- Read-only mode and explicit MCP tool allowlists.
- Attachment path confinement with a configurable local root.
- Local stdio transport; no hosted service and no telemetry in project code.

## Supported providers

| Provider | Authentication | Receive | Send | Enrollment |
| --- | --- | --- | --- | --- |
| Gmail / Google Workspace | OAuth 2.0 desktop client, PKCE, refresh token | Scoped Gmail HTTPS or legacy IMAP | Gmail HTTPS with send access or legacy SMTP | Windows wizard or CLI |
| QQ Mail | QQ authorization code | IMAP | SMTP | Windows wizard or CLI |
| Other IMAP/SMTP providers | Legacy password/app-password account path | IMAP | SMTP | Legacy tools/web setup |

The hardened Credential Manager enrollment path is currently Windows-only. Generic-provider compatibility remains available, but its legacy password store is not equivalent to Windows Credential Manager; see Security model.

## MCP tools

The server exposes 51 tools in full mode. The `gmail_api_` tools read and preview by Gmail API ID. Safe-send confirmation uses `imap_confirm_send` for both transports.

- Private counts: `mail_inbox_counts` queries IMAP STATUS for QQ Mail and the Gmail INBOX label over HTTPS. Select `qq`, `gmail` or `both`. For two or more accounts on one provider, explicitly request a total with `allAccounts: true` (up to ten accounts per provider). An incomplete sum is never returned as the total.
- Connection check: `mail_doctor` accepts a selected `accountId` in read-only or full mode. Reports a status and next step without opening messages.
- Cross-account headers: `mail_inbox_digest` accepts 1–5 explicit account IDs, up to 5 recent messages each. Gmail uses HTTPS regardless of delivery mode. QQ Mail uses IMAP.
- Accounts: imap_add_account, imap_update_account, imap_list_accounts, imap_remove_account, imap_connect, imap_disconnect, imap_test_account.
- Read/search: imap_search_emails, imap_get_email, imap_get_latest_emails, imap_find_thread_messages, imap_find_email_by_message_id.
- Gmail HTTPS read: gmail_api_list_labels, gmail_api_search_messages, gmail_api_get_message, gmail_api_list_attachments, gmail_api_download_attachment. Gmail API string IDs must never be passed as IMAP UIDs. Message bodies are bounded text or Markdown; attachment downloads are limited to 5 MiB per file and saved only inside the configured root.
- Folders and state: imap_list_folders, imap_folder_status, imap_create_folder, imap_get_unread_count, mark/read, flags, keywords, move and guarded delete tools.
- Attachments and drafts: imap_upload_file, imap_download_attachment, imap_save_draft.
- Safe sending: imap_preview_send_email, imap_preview_reply_to_email, imap_preview_forward_email, gmail_api_preview_reply_to_message, gmail_api_preview_forward_message, imap_confirm_send. The Gmail API previews read by opaque API ID; they do not send and are hidden in read-only mode.
- Spam helpers: inspection, domain lists, and explicitly enabled mutation tools.

imap_send_email, imap_reply_to_email, and imap_forward_email are legacy handlers and are never registered. Sending requires a server-side frozen preview and a separate imap_confirm_send call with confirmed: true. See docs/agent-integration.md for a machine-readable contract and read/write boundaries.

## Install the Windows bundle

**Windows 免编译安装** · [下载 ZIP 配置向导](https://github.com/SinoEdwards/mail-agent-mcp/releases/download/v0.3.0/mail-agent-mcp-0.3.0-win32-x64.zip) · [官方 MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.SinoEdwards%2Fqqmail-gmail-agent-mcp/versions/latest)

在 Windows x64 上安装 64 位 Node.js 22.12+。校验后将 ZIP 全部解压到固定目录，双击 `Setup.cmd`。添加邮箱或检查已有连接，然后复制启动配置。Gmail 需要自己的 Google 桌面应用凭据。默认只查未读数，若需查看邮件头请选择 digest。更新授权不会自动重启客户端。

[Download mail-agent-mcp-0.3.0-win32-x64.mcpb](https://github.com/SinoEdwards/mail-agent-mcp/releases/download/v0.3.0/mail-agent-mcp-0.3.0-win32-x64.mcpb) · [Registry metadata](server.json) · [Release notes](https://github.com/SinoEdwards/mail-agent-mcp/releases/tag/v0.3.0)

Windows x64 with x64 Node.js 22.12+ required. Production dependencies are included. For first-time setup choose the ZIP above. It has identical bytes and the same checksum as the MCPB. For ZIP verification substitute the .zip extension below. Verify the download in PowerShell from its folder before opening the unsigned bundle.

```powershell
$file = 'mail-agent-mcp-0.3.0-win32-x64.mcpb'
if ((Get-FileHash $file -Algorithm SHA256).Hash -ne '1e70db13b6a626e0263a9c6891c426098e005f520fa12a7848cae2fb62b4edfe') { throw 'Checksum mismatch' }
```

Extract the verified ZIP and run **Setup.cmd**. Select English or Chinese. Add or select an account, verify it and copy the settings for a client that accepts mcpServers JSON. If PowerShell policy blocks the wizard, leave that policy in place and use the CLI below. You can also open the verified .mcpb in an MCPB client. Keep **access** set to **counts**. Ask “How many unread messages are in QQ Mail and Gmail?” The only tool is `mail_inbox_counts` with `{"provider":"both"}`. A new profile returns `not_configured` for each missing account. Never interpret this as zero.

**首次使用** 请在本机终端配置邮箱。已有账号可以复用。默认仅允许查询未读数，查看发件人和主题可将 access 改为 digest。请勿把授权码或密钥发给 Agent。

**First enrollment or a client without MCPB import** — extract the verified file once. Run the enrollment command only for the provider you use. Existing accounts under the same Windows user can be reused.

```powershell
$dir = Join-Path $env:LOCALAPPDATA 'MailAgentMCP\0.3.0'
New-Item -ItemType Directory -Path $dir -ErrorAction Stop | Out-Null
tar.exe -xf $file -C $dir
if ($LASTEXITCODE) { throw 'Extraction failed' }
$env:IMAP_MCP_GMAIL_TRANSPORT = 'https'
node "$dir\server\enroll.js" gmail
node "$dir\server\enroll.js" qq
```

See [Gmail](#gmail-setup) and [QQ Mail](#qq-mail-setup) for provider prerequisites. Restart your client after enrollment. Use the following only for a stdio client such as Codex.

```powershell
codex mcp add mail-counts -- node "$dir\server\start.mjs"
```

The optional argument after `start.mjs` matches the MCPB **access** setting. Choose `counts` (default), `digest` (accounts and recent headers), `read-only` (includes bodies and attachment downloads) or `full` (also permits mailbox changes and preview-confirmed sending). Gmail defaults to HTTPS in the bundle. The source entry point below uses different launch flags.

**Windows paste tip.** Hidden prompts do not echo characters. If Enter returns `A value is required`, the prompt received no text. Copy the full value again using the provider's copy button, focus the terminal and use its Paste command (right-click or Shift+Insert where supported). Clipboard screenshots can replace copied text. Keep secrets out of command arguments and chat.

## Quick start

Requirements: Windows 10/11 and Node.js 22.12 or newer for hardened Gmail/QQ enrollment.

1. Clone the repository and enter it:

   ```powershell
   git clone https://github.com/SinoEdwards/mail-agent-mcp.git
   Set-Location mail-agent-mcp
   ```

2. Install locked dependencies and build:

   ```powershell
   npm ci
   npm run build
   ```

3. Verify the built server with a fresh MCP client. This uses an empty temporary profile and needs no mailbox or credentials.

   ```powershell
   npm run check:agent
   ```

4. Enroll [Gmail](#gmail-setup), [QQ Mail](#qq-mail-setup), or both in an interactive terminal. Run only the commands for your providers. Gmail uses HTTPS with the counts limit by default. Add `--access=digest` to the Gmail enrollment command for the digest example below.

   ```powershell
   node dist/enroll.js gmail
   node dist/enroll.js qq
   ```

5. Choose **one** Codex configuration. For unread totals without names, addresses or message content, use counts only.

   ```powershell
   codex mcp add mail-counts -- node "$PWD\dist\index.js" --counts
   ```

   For senders and subjects, choose the two-tool digest instead.

   ```powershell
   codex mcp add mail-digest -- node "$PWD\dist\index.js" --digest
   codex mcp list
   ```

   Try “Show the last three subjects from my QQ Mail and Gmail inboxes. Tell me if either check failed.” If multiple accounts match, select the intended IDs first.

   For search, bodies and attachment downloads, use mailbox-read-only mode instead. Downloads can write files under the attachment root.

   ```powershell
   codex mcp add mail-agent-readonly -- node "$PWD\dist\index.js" --read-only
   ```

   For mailbox changes and preview-confirmed sending, use the full server.

   ```powershell
   codex mcp add mail-agent -- node "$PWD\dist\index.js"
   ```

For other MCP clients, use stdio with command `node`, the absolute path to `dist/index.js` as its first argument, followed by one optional flag. Choose `--counts`, `--digest` or `--read-only`. Without flags or environment restrictions the full server includes mailbox writes. `--digest` is equivalent to the allowlist `imap_list_accounts,mail_inbox_digest`.

## Gmail setup

**Choose the account limit during enrollment.** Both the launch profile and the account must permit the operation. The bundle uses HTTPS by default. In a source checkout enable [HTTPS mode](#gmail-https-mode) for delivery.

| Account limit | Google scopes | Available Gmail HTTPS actions |
| --- | --- | --- |
| counts (default) | gmail.metadata | Identity check and unread count only |
| digest | gmail.metadata | Adds lists and message headers, no free-text query |
| read-only | gmail.readonly | Adds queries, bodies and attachments |
| full | gmail.readonly + gmail.send | Adds preview-confirmed sending |

Use Setup or append `--access=digest`, `--access=read-only` or `--access=full` to the Gmail command. Switch an existing account with `node dist/enroll.js gmail-repair ACCOUNT_ID_OR_NAME --access=counts`. Existing broad OAuth grants are not automatically revoked. Review them in Google account settings. Only use `gmail --legacy-imap` if you explicitly need the broad mail scope for IMAP/SMTP. Scoped accounts refuse those protocols. See [Google scope definitions](https://developers.google.com/workspace/gmail/api/auth/scopes).


1. In Google Cloud Console, create or select a project and enable the Gmail API.
2. Configure the OAuth consent screen. In Testing mode, add the Gmail address as a test user; Google may reject users who are not listed.
3. Create an OAuth client of type Desktop app. Copy its client ID and client secret.
4. Run node dist/enroll.js gmail in an interactive Windows terminal.
5. Enter the Gmail address, local account name, client ID, and client secret when prompted. The secret prompt is hidden.
6. Complete the browser consent flow. The callback binds to a random 127.0.0.1 port and the same redirect URI and PKCE verifier are used for token exchange.

The refresh token and client secret are stored under provider/account-bound Windows Credential Manager targets. accounts.json stores only non-secret metadata and target references. Gmail never falls back to password authentication.

Google issues refresh tokens that expire after seven days when an external OAuth app remains in Testing mode and requests Gmail access. Plan to reauthorize with `node dist/enroll.js gmail-repair ACCOUNT_ID_OR_NAME` during testing. Each installation uses its own Google Cloud OAuth client; making this repository public does not publish or verify that OAuth app. Broader production use of restricted Gmail scopes may require Google's verification process. See [Google's refresh-token rules](https://developers.google.com/identity/protocols/oauth2/#expiration) and [restricted-scope verification guidance](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification).

Reauthorization: run node dist/enroll.js gmail-repair ACCOUNT_ID_OR_NAME. It obtains a fresh refresh token through browser OAuth, verifies authentication without reading mail, and restores the previous credential if verification fails.

Common failures:

- OAuth test user rejected: add the account under OAuth consent-screen test users or publish the app according to Google's rules.
- `invalid_client`: Google rejected the OAuth client. Check the Desktop app and matching secret in Google Cloud. To replace the pair on the existing account, run `node dist/enroll.js gmail-repair --replace-client` in an interactive Windows terminal. With multiple accounts, insert the account selector before the flag. The CLI uses hidden prompts, browser consent and an HTTPS mailbox identity check before replacing saved credentials. Restart the MCP server afterwards. Never paste credentials into chat.
- client_secret_required: use the client secret belonging to the same Desktop client ID.
- invalid_grant: restart enrollment; authorization codes are single-use and expire.
- no refresh token: revoke the app grant if necessary, then rerun consent with offline access.
- token refresh fails: verify proxy connectivity, client configuration, and that the grant was not revoked.
- Credential Manager failure: run in the same Windows user session and do not paste secrets into command arguments.

### Gmail HTTPS mode

Set `IMAP_MCP_GMAIL_TRANSPORT=https` in the MCP server's environment and restart the server. A previously enrolled Gmail account can use the existing OAuth grant. Use the Gmail address shown by the Google account for enrollment. To verify a new enrollment or reauthorize over HTTPS, set the same variable in the terminal before running `gmail` or `gmail-repair`.

    $env:IMAP_MCP_GMAIL_TRANSPORT = "https"
    node dist/enroll.js gmail

For a separate Codex MCP entry, start from a built clone:

    codex mcp add --env IMAP_MCP_GMAIL_TRANSPORT=https mail-agent-gmail -- node "$PWD\dist\index.js"

`imap_test_account` verifies the mailbox identity over HTTPS. Use the Gmail API tools to search and read. For a new message, call `imap_preview_send_email`. For replies and forwards by Gmail API ID, use the corresponding `gmail_api_preview_*` tool. Present the frozen preview and obtain approval before calling `imap_confirm_send` with `confirmed: true`.

An HTTPS preview shows `summary.transport: "gmail-api"`. A successful confirmation returns `gmailMessage.id` and `gmailMessage.threadId`. Gmail saves the Sent copy. The `saveToSent` and `sentFolder` settings control IMAP appends for SMTP delivery. See the [Gmail API sending reference](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send).

## QQ Mail setup

1. Enable IMAP and SMTP in QQ Mail settings.
2. Generate a QQ Mail authorization code. Do not use the normal QQ password.
3. Run node dist/enroll.js qq in an interactive Windows terminal.
4. Enter the address, account name, and hidden authorization code.

Repair an existing credential-backed QQ account:

    node dist/enroll.js qq-repair

With multiple QQ accounts, select one by account ID, exact name, or email:

    node dist/enroll.js qq-repair ACCOUNT_ID_OR_NAME

Reauthorize Gmail through the browser without recreating account metadata:

    node dist/enroll.js gmail-repair ACCOUNT_ID_OR_NAME

Repair uses the account's exact Credential Manager targets, performs authentication-only verification, and restores the previous credential if verification fails. It does not read mail or test SMTP. Never pipe or pass a QQ authorization code, OAuth code, refresh token, or client secret on the command line.

## Generic IMAP/SMTP setup (legacy)

Providers other than Gmail and QQ Mail use the inherited generic account path. From a built clone, start the local setup UI without changing an MCP client configuration:

    node dist/setup.js --skip-claude --no-open

Open the localhost URL printed by the command, enter the provider's IMAP/SMTP hosts, ports, TLS settings, username, and provider-issued password or app password, then stop the setup process. The UI binds only to 127.0.0.1: do not expose it through LAN binding, port forwarding, tunnels, or a reverse proxy. It is a local setup aid, not a remote administration panel. The `imap_add_account` and `imap_update_account` tools can also configure this path, but doing so sends credentials through the MCP client/model; the local setup UI or startup environment overrides are safer.

This compatibility path does not use Windows Credential Manager. Its password may be AES-encrypted in `~/.imap-mcp/accounts.json` with a key stored under the same directory, so an attacker who can read both files can recover it. Gmail and QQ Mail users should use `dist/enroll.js` instead.

## Proxy setup

Gmail authorization opens in the browser; the token endpoint request is made by Node. Configure standard variables before starting enrollment or the MCP server:

    $env:HTTPS_PROXY = "http://proxy-host:proxy-port"
    $env:HTTP_PROXY = "http://proxy-host:proxy-port"
    $env:NO_PROXY = "127.0.0.1,localhost"
    $env:IMAP_MCP_MAIL_PROXY = "http://proxy-host:proxy-port"

`HTTP_PROXY` and `HTTPS_PROXY` apply to Gmail OAuth and API requests. IMAP and SMTP also use them by default, with `IMAP_MCP_MAIL_PROXY` available as an override for those transports. Include the loopback OAuth callback in `NO_PROXY`. Keep TLS validation enabled and credential-bearing proxy URLs out of the repository.

## Configuration reference

Existing process environment values take precedence over values loaded from `.env`. Provider-bound Gmail/QQ authentication uses Windows Credential Manager; generic password overrides below apply only to legacy accounts. Profile flags, `IMAP_MCP_ENABLED_TOOLS` and `IMAP_MCP_READ_ONLY` intersect. An allowlist can only narrow a restricted profile. Invalid read-only values stop startup.

| Variable | Purpose |
| --- | --- |
| `IMAP_MCP_ENABLED_TOOLS` | Comma-separated MCP tool allowlist; names may omit the `imap_` prefix. |
| `IMAP_MCP_READ_ONLY` | Truthy values (`1`, `true`, `yes`, `on`) expose the 24-tool mailbox-read-only subset, including five Gmail API read tools. |
| `IMAP_MCP_GMAIL_TRANSPORT` | `smtp` by default. Set `https` to verify Gmail accounts and deliver confirmed Gmail drafts over the API. |
| `IMAP_DOWNLOAD_DIR` | Root for uploaded and downloaded attachment files. |
| `IMAP_MCP_CONFIG_DIR` | Optional account-metadata directory override for isolated profiles and clean-room testing; defaults to `~/.imap-mcp`. |
| `IMAP_MAX_UPLOAD_SIZE` | Maximum decoded attachment upload size in bytes; default 25 MiB. |
| `IMAP_UPLOAD_TTL_MS` | Lifetime of uploaded temporary attachment files; default 24 hours. |
| `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` | Gmail OAuth/token/API HTTP proxy settings; lowercase variants are also accepted. |
| `IMAP_MCP_MAIL_PROXY` | Optional explicit HTTP CONNECT, HTTPS, or SOCKS proxy override shared by IMAP and SMTP transports. |
| `IMAP_SEARCH_FOLDER_TIMEOUT_MS` | Per-folder cross-folder-search deadline; defaults to 10000 ms. |
| `IMAP_SEARCH_ALL_TIMEOUT_MS` | Overall cross-folder-search deadline, including folder discovery; defaults to 30000 ms. |
| `IMAP_MCP_ACCOUNT_<NAME>_IMAP_USERNAME` / `_IMAP_PASSWORD` | Startup-only generic IMAP credential overrides. `<NAME>` is the account name uppercased with non-alphanumeric characters replaced by `_`. |
| `IMAP_MCP_ACCOUNT_<NAME>_SMTP_USERNAME` / `_SMTP_PASSWORD` | Startup-only generic SMTP credential overrides using the same normalized name. |
| `IMAP_SPAM_DOMAINS`, `IMAP_WHITELIST_DOMAINS` | Comma-separated local spam and allowlist domain additions. |
| `PORT` | Port for the legacy local setup UI only; default 3000. |

`IPQUALITYSCORE_API_KEY` is referenced by a legacy internal reputation helper, but no currently registered MCP tool calls that helper. Setting it does not enable an advertised capability.

## Security model

- Gmail refresh tokens, Gmail client secrets, and QQ authorization codes use Windows Credential Manager on the hardened provider path.
- New entries use the MailAgentMCP namespace. Exact legacy CodexLab targets remain readable for compatibility; arbitrary target references are rejected.
- Removing a provider-bound account deletes its bound Credential Manager entries transactionally; a persistence failure restores both account metadata and credentials when possible.
- accounts.json contains provider/account metadata and credential target references, not those provider secrets.
- The connected MCP client and model can receive email bodies returned by read tools. Review that client's data policy.
- Sending is preview-confirmed. A frozen draft permits at most one send attempt in the running server. An ambiguous outcome blocks retries and transport changes for that draft. Draft IDs and state live in memory for the life of the process. Delete, move, flag, folder, account, spam-mutation, and draft tools modify state.
- Set IMAP_MCP_READ_ONLY=true for a 24-tool mailbox-read-only surface, or narrow access with IMAP_MCP_ENABLED_TOOLS. This mode is not filesystem-read-only: attachment download tools may save files inside the attachment root.
- Attachment paths are confined to IMAP_DOWNLOAD_DIR or, by default, the current user's Downloads/imap-attachments directory.
- The legacy generic-provider account path may store an AES-encrypted password in ~/.imap-mcp/accounts.json with a colocated local key. This protects against casual plaintext disclosure, not an attacker who can read both files. Use hardened provider enrollment for Gmail and QQ Mail.
- The server does not intentionally write mail bodies to persistent storage, but pending safe-send content remains in process memory and your MCP client may retain tool results.
- No claim of complete security is made. A malicious process running as the same OS user can access many of the same local resources.

See SECURITY.md for threat boundaries and responsible disclosure.

## Architecture

    MCP client
        |
        | stdio JSON-RPC
        v
    MCP tool registry
        |-- AccountManager + credential resolver
        |-- GmailApiService (HTTPS reads and optional confirmed delivery)
        |-- ImapService / SmtpService
        |-- SafeSendService
        |-- attachment-root boundary
        v
    Gmail API or Gmail/QQ Mail IMAP/SMTP

Configuration metadata lives under ~/.imap-mcp. Provider secrets are resolved into memory only when needed.

## Troubleshooting

- node or npm fails: confirm node --version is at least 22.12 and use npm ci.
- mail-agent-enroll prompts instead of showing help: rebuild with npm run build.
- Gmail token endpoint cannot connect: set HTTP_PROXY/HTTPS_PROXY before launching, keep 127.0.0.1 in NO_PROXY, and verify the proxy accepts HTTPS CONNECT.
- Gmail or QQ IMAP/SMTP cannot connect while OAuth works: set `IMAP_MCP_MAIL_PROXY` to a trusted HTTP CONNECT or SOCKS proxy.
- When Gmail IMAP or SMTP is unavailable, use Gmail API read tools and enable [Gmail HTTPS mode](#gmail-https-mode) for account verification and confirmed sends. Use Gmail API reply and forward previews with opaque Gmail IDs. IMAP folder and message-state operations still require an IMAP connection.
- IMAP From/To/Subject search returns no match even though a recent message exists: the server checks message headers locally for metadata-only searches when the folder has at most 500 messages. Larger folders and body searches still depend on the provider's SEARCH behavior; use a recent-mail listing to cross-check an unexpected empty result.
- QQ authentication fails: generate a new authorization code and run qq-repair, adding an account selector when more than one QQ account exists.
- Gmail authorization or refresh fails: run gmail-repair for the affected account; the command obtains a fresh refresh token through browser OAuth.
- Credential target mismatch: do not edit accounts.json or reuse another account's target. Re-enroll locally.
- Attachment path rejected: use a path inside IMAP_DOWNLOAD_DIR.
- MCP client sees no tools: run npm run build, use the absolute dist/index.js path, and inspect IMAP_MCP_READ_ONLY or IMAP_MCP_ENABLED_TOOLS.

## FAQ

### Does this upload my mailbox to a hosted service?

No hosted mail service is part of this repository. The local MCP process connects to the configured provider. Tool results are still sent to your chosen MCP client/model.

### Can I use Gmail app passwords?

Not on the hardened Gmail path. It requires OAuth 2.0 and intentionally disables password fallback.

### Can an agent send without confirmation?

The server requires a frozen preview and a separate `imap_confirm_send` call with `confirmed: true`. The client must obtain human approval. The server cannot verify who set that flag. To prevent sends entirely, choose `--counts`, `--digest` or `--read-only`.

### Does it support macOS or Linux?

The MCP server and generic IMAP features may run there, but hardened Gmail/QQ enrollment currently requires Windows Credential Manager.

### Which package should I install?

Use the [Windows x64 bundle](#install-the-windows-bundle) or [build from source](#quick-start). The MCP Registry identifier is `io.github.SinoEdwards/qqmail-gmail-agent-mcp`.

## Roadmap

- Cross-platform secure credential backends.
- Migrate the legacy generic IMAP/SMTP password store to system credential backends.
- Signed releases and provider smoke workflows that never expose real credentials to public CI.
- Additional provider adapters only when they add real security or usability value.

## Contributing

Read AGENTS.md and CONTRIBUTING.md when present. Keep tool schemas, descriptions, docs, and tests synchronized. Use mocks and localhost fixtures; never put real mailbox credentials in tests or issues.

## License

MIT. See LICENSE.
