# Mail Agent MCP · QQ Mail and Gmail

Windows x64 and x64 Node.js 22.12+ required. Install the .mcpb in a compatible client or extract it with Windows tar. From the extracted directory, enroll only the providers you use in a local PowerShell window.

    $env:IMAP_MCP_GMAIL_TRANSPORT = 'https'
    node server/enroll.js gmail
    node server/enroll.js qq

Use your own Google Desktop OAuth client or QQ authorization code. Keep credentials out of chat and client settings. An existing profile under the same Windows account can be reused. Restart the client after enrollment.

For a stdio host, launch node with the absolute path to server/start.mjs. The optional second argument selects access, just like the bundle's access setting.

- counts (default) exposes only mail_inbox_counts. Try {"provider":"both"}. not_configured means enrollment is missing.
- digest exposes account discovery and recent headers.
- read-only allows reading bodies and downloading attachments.
- full also allows changes and preview-confirmed sending. Only enable for a trusted client.

Gmail defaults to HTTPS. See https://github.com/SinoEdwards/mail-agent-mcp#install-the-windows-bundle for details.
