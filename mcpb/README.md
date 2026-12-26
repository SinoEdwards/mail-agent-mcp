# Mail Agent MCP · QQ Mail and Gmail

Windows x64 and x64 Node.js 22.12+ required. Install the .mcpb in a compatible client or extract it with Windows tar. For first use, extract the ZIP to a trusted folder and open Setup.cmd. Select a mailbox, verify sign-in and copy the launch configuration if your client accepts mcpServers JSON. Existing users can test a selected connection without opening messages. No settings are installed automatically.

首次使用请解压全部文件，再双击 Setup.cmd。可添加多个邮箱、检查连接、更新授权或复制启动配置。请勿将凭据交给 Agent。

If the Windows script policy prevents setup, keep the policy and use a local PowerShell terminal in the extracted directory.

    $env:IMAP_MCP_GMAIL_TRANSPORT = 'https'
    node server/enroll.js gmail
    node server/enroll.js qq

New Gmail accounts default to counts. For a different limit append --access=digest, --access=read-only or --access=full to the gmail command. Changing the launch profile alone cannot raise a Gmail account limit. Use Setup to reauthorize. Counts and digest use Google metadata access. Read-only requests read access. Full adds send permission. Old Gmail grants stay unchanged until reauthorization. QQ authorization codes have no equivalent scope switch.

Use your own Google Desktop OAuth client or QQ authorization code. Keep credentials out of chat and client settings. An existing profile under the same Windows account can be reused. Restart the client after enrollment.

For a stdio host, launch node with the absolute path to server/start.mjs. The optional second argument selects access, just like the bundle's access setting.

- counts (default) exposes only mail_inbox_counts. Try {"provider":"both"}. not_configured means enrollment is missing.
- digest exposes account discovery and recent headers.
- read-only allows reading bodies and downloading attachments.
- full also allows changes and preview-confirmed sending. Only enable for a trusted client.

Gmail defaults to HTTPS. See https://github.com/SinoEdwards/mail-agent-mcp#install-the-windows-bundle for details.
