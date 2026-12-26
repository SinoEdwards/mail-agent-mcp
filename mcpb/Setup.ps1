param([switch]$SelfTest)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework
[xml]$layout = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Setup.xaml'))
$window = [Windows.Markup.XamlReader]::Load([Xml.XmlNodeReader]::new($layout))
$ui = @{}
foreach ($element in $layout.SelectNodes('//*[@Name]')) {
    $ui[$element.Name] = $window.FindName($element.Name)
}
$cn = [Globalization.CultureInfo]::CurrentUICulture.Name.StartsWith('zh')
$levels = @('counts','digest','read-only','full')
$busy = $false
$node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
$entry = Join-Path $PSScriptRoot 'enroll.js'
$launcher = Join-Path $PSScriptRoot 'start.mjs'

function LocalText($Chinese, $English) {
    if ($script:cn) { return $Chinese }
    return $English
}

function Show-SetupStatus($Code) {
    $messages = @{
        ready = @('添加邮箱，或选择已有账号检查连接。','Add a mailbox or select a saved account to test its connection.')
        busy = @('正在验证，请留意浏览器中的 Google 授权窗口。','Verifying. For Gmail, complete Google consent in your browser.')
        checking = @('正在检查连接，不读取邮件。','Checking sign-in without opening messages.')
        ok = @('连接正常。未读取邮件。','Connection verified. No messages opened.')
        saved = @('验证并保存成功。请重启 MCP 客户端。','Verified and saved. Restart your MCP client.')
        copied = @('已复制启动配置。它适用于本机全部已配置账号，不含凭据。','Copied launch settings for all local accounts. No credentials included.')
        duplicate = @('此邮箱已存在，请在左侧选中后更新。','Already enrolled. Select the existing account to update it.')
        invalid_input = @('请填写邮箱地址和必要凭据，检查所有输入。','Check the email address and required credentials.')
        invalid_client = @('请核对 Google 桌面客户端 ID 和密钥是否匹配。','Check that your Google Desktop client ID and secret match.')
        invalid_grant = @('授权已失效，请重新授权并检查 Google 测试用户设置。','Authorize again and check Google test user settings.')
        access_denied = @('请检查 Gmail API、测试用户名单及 Google 授权。','Check the Gmail API, Google test users and consent.')
        wrong_mailbox = @('浏览器选择了其他 Google 账号，请选择对应邮箱。','Choose the matching mailbox in the Google sign-in window.')
        scope = @('授权范围不一致。检查 Google 授权后重试。','Scope mismatch. Review Google permissions and try again.')
        unsafe_config = @('账号配置异常，请检查本地配置，勿发送凭据。','Check local account settings. Never share credentials.')
        credentials = @('请确认 IMAP 已启用、授权码有效，或重新授权 Gmail。','Check QQ IMAP and its authorization code, or reauthorize Gmail.')
        unavailable = @('检查网络、代理及账号配置后重试。','Check your network, proxy and account settings, then retry.')
        dns = @('域名解析失败，请检查网络及 DNS。','Name lookup failed. Check network and DNS.')
        tcp = @('无法建立连接，请检查网络或代理。','Connection failed. Check your network or proxy.')
        tls = @('安全连接失败，请检查系统时间及证书。不要禁用验证。','Check system time and certificates. Keep TLS checks enabled.')
        timeout = @('连接超时，请检查网络及浏览器授权。','Timed out. Check the network and browser consent.')
        not_configured = @('未找到账号，请重新打开向导。','Account missing. Reopen Setup.')
        repair_failed = @('未能恢复原凭据，请先重新验证账号。','Credential restore failed. Verify this account again before use.')
        runtime = @('需要 Windows x64 和 64 位 Node.js 22.12 或更新版本。','Install x64 Node.js 22.12+ on Windows x64.')
    }
    if (!$messages.ContainsKey($Code)) { $Code = 'unavailable' }
    $ui.Status.Foreground = if ($Code -in @('ok','saved','ready','copied','busy','checking')) { '#116A60' } else { '#A44323' }
    $ui.Status.Text = $messages[$Code][[int](!$script:cn)]
}

function Update-SetupForm {
    $editing = $null -ne $ui.Accounts.SelectedItem
    $gmail = $ui.Provider.SelectedIndex -eq 1
    $ui.Check.IsEnabled = $editing
    $ui.Provider.IsEnabled = !$editing
    $ui.Identity.Visibility = if ($editing) { 'Collapsed' } else { 'Visible' }
    $ui.ClientPanel.Visibility = if ($gmail) { 'Visible' } else { 'Collapsed' }
    $ui.FormTitle.Text = if ($editing) { LocalText '更新授权' 'Update sign-in' } else { LocalText '添加邮箱' 'Add a mailbox' }
    $ui.Save.Content = if ($editing) { LocalText '重新验证并更新' 'Verify and update' } else { LocalText '验证并保存账号' 'Verify and save account' }
    $ui.SecretLabel.Text = if ($gmail) { LocalText '客户端密钥' 'Client secret' } else { LocalText 'QQ 邮箱授权码' 'QQ authorization code' }
    $ui.HelpText.Text = if (!$gmail) {
        LocalText '在 QQ 邮箱设置中开启 IMAP 并生成授权码。不要填写 QQ 登录密码。' 'Enable IMAP in QQ Mail settings. Use the generated code, never the QQ password.'
    } elseif ($editing) {
        LocalText '沿用原客户端时两栏都留空。若更换客户端，请填写两栏。保存将重新授权。' 'Leave both fields blank to reuse your client. To replace it, fill in both. Saving requires consent.'
    } else {
        LocalText '使用自己的 Google 桌面应用凭据。验证时会打开浏览器。' 'Use your Google Desktop app credentials. Consent opens in your browser.'
    }
    $ui.ProfileLabel.Text = if ($gmail) { LocalText 'Gmail 授权上限与启动配置' 'Gmail access limit and launch profile' } else { LocalText '启动配置（QQ 授权码本身不分级）' 'Launch profile only (QQ code is not scoped)' }
    $level = [Math]::Max(0,$ui.Profile.SelectedIndex)
    $ui.Hint.Text = @(
        (LocalText '只查未读数量。Gmail 申请元数据权限，本地禁止读取邮件头。' 'Unread totals only. Gmail grants metadata. This account blocks header reads locally.'),
        (LocalText '显示账号、近期发件人、主题和未读状态，不能读取正文。' 'Account list and recent headers. No bodies or downloads.'),
        (LocalText '允许读取正文和下载附件。只向可信客户端开放。' 'Includes bodies and attachment downloads. Use trusted clients only.'),
        (LocalText '允许发信和邮箱变更。Gmail 仅申请读取和发送。请核对每次发送预览。' 'Allows sending and mailbox changes. Gmail requests read and send. Review every send preview.')
    )[$level]
    if (!$gmail -and $level -eq 0) {
        $ui.Hint.Text = LocalText '仅允许查询未读数量。不会返回发件人、主题或正文。' 'Only unread counts. No senders, subjects or bodies are returned.'
    }
}

function Set-SetupLanguage {
    $ui.LanguageButton.Content = LocalText 'English' '中文'
    $ui.Subtitle.Text = LocalText 'QQ 邮箱与 Gmail   /   本机配置' 'QQ Mail and Gmail   /   Local setup'
    $ui.AccountsLabel.Text = LocalText '我的邮箱' 'My mailboxes'
    $ui.NewAccount.Content = LocalText '＋  添加账号' '+  Add account'
    $ui.Check.Content = LocalText '检查所选账号的连接' 'Test selected account'
    $ui.CopyConfig.Content = LocalText '复制 MCP 配置' 'Copy MCP config'
    $ui.Privacy.Text = LocalText '凭据保存在 Windows 凭据管理器。启动配置适用于所有已接入的账号。复制配置不会修改客户端。' 'Secrets stay in Windows Credential Manager. Launch settings apply to all enrolled accounts. Copying leaves client settings unchanged.'
    $ui.EmailLabel.Text = LocalText '邮箱地址' 'Email address'
    $ui.AliasLabel.Text = LocalText '备注（选填）' 'Name (optional)'
    $ui.ClientLabel.Text = LocalText 'Google 桌面客户端 ID' 'Google Desktop client ID'
    $level = [Math]::Max(0,$ui.Profile.SelectedIndex)
    $ui.Profile.ItemsSource = if ($script:cn) { @('仅计数   ·   counts','邮件摘要   ·   digest','只读   ·   read-only','完整功能   ·   full') } else { @('Unread counts','Header digest','Read only','Full access') }
    $ui.Profile.SelectedIndex = $level
    Update-SetupForm
}

$timer = [Windows.Threading.DispatcherTimer]::new()
$timer.Interval = [TimeSpan]::FromMilliseconds(150)

function Start-SetupRequest($Request) {
    if ($script:busy -or $SelfTest) { return }
    if (!$node) { Show-SetupStatus 'runtime'; return }
    $script:busy = $true
    $window.Content.IsEnabled = $false
    $script:action = $Request.action
    if ($Request.action -ne 'list') {
        if ($Request.action -eq 'check') { Show-SetupStatus 'checking' } else { Show-SetupStatus 'busy' }
    }
    try {
        $start = [Diagnostics.ProcessStartInfo]::new()
        $start.FileName = $node.Source
        $start.Arguments = '"' + $entry + '" --desktop'
        $start.UseShellExecute = $false
        $start.CreateNoWindow = $true
        $start.RedirectStandardInput = $true
        $start.RedirectStandardOutput = $true
        $start.RedirectStandardError = $true
        $start.StandardOutputEncoding = [Text.Encoding]::UTF8
        $script:worker = [Diagnostics.Process]::Start($start)
        $script:reply = $script:worker.StandardOutput.ReadToEndAsync()
        $null = $script:worker.StandardError.ReadToEndAsync()
        $bytes = [Text.Encoding]::UTF8.GetBytes(($Request | ConvertTo-Json -Compress))
        try {
            $script:worker.StandardInput.BaseStream.Write($bytes,0,$bytes.Length)
        } finally {
            [Array]::Clear($bytes,0,$bytes.Length)
            $script:worker.StandardInput.Close()
        }
        $timer.Start()
    } catch {
        $script:busy = $false
        $window.Content.IsEnabled = $true
        Show-SetupStatus 'runtime'
    }
}

$timer.Add_Tick({
    if (!$script:worker.HasExited -or !$script:reply.IsCompleted) { return }
    $timer.Stop()
    $window.Content.IsEnabled = $true
    $script:busy = $false
    try {
        if ($script:worker.ExitCode -ne 0) { Show-SetupStatus 'runtime'; return }
        $result = $script:reply.Result | ConvertFrom-Json
        if ($script:action -eq 'list' -and $result.status -eq 'ok') {
            $ui.Accounts.ItemsSource = @($result.accounts)
            Update-SetupForm
        } else {
            Show-SetupStatus $result.status
            if ($result.status -eq 'saved') {
                $ui.ClientId.Clear()
                $ui.Email.Clear()
                $ui.Alias.Clear()
                Start-SetupRequest @{ action='list' }
            }
        }
    } catch {
        Show-SetupStatus 'unavailable'
    }
})

function Select-SetupAccount {
    $ui.Secret.Clear()
    $ui.ClientId.Clear()
    $item = $ui.Accounts.SelectedItem
    if ($null -ne $item) {
        $ui.Provider.SelectedIndex = [int]($item.provider -eq 'gmail')
        $ui.Profile.SelectedIndex = [Math]::Max(0,[Array]::IndexOf($levels,$item.access))
    }
    Update-SetupForm
}

function Get-LaunchSettings {
    $selected = $levels[$ui.Profile.SelectedIndex]
    return @{ mcpServers = @{ 'mail-agent' = @{ command='node'; args=@($launcher,$selected) } } } | ConvertTo-Json -Depth 5
}

$ui.NewAccount.Add_Click({
    $ui.Accounts.SelectedIndex = -1
    $ui.Profile.SelectedIndex = 0
    $ui.Email.Clear()
    $ui.Alias.Clear()
    Select-SetupAccount
    Show-SetupStatus 'ready'
})
$ui.Accounts.Add_SelectionChanged({ Select-SetupAccount })
$ui.Provider.Add_SelectionChanged({
    $ui.Secret.Clear()
    $ui.ClientId.Clear()
    $ui.Profile.SelectedIndex = 0
    Update-SetupForm
})
$ui.Profile.Add_SelectionChanged({ Update-SetupForm })
$ui.LanguageButton.Add_Click({ $script:cn = !$script:cn; Set-SetupLanguage; Show-SetupStatus 'ready' })
$ui.CopyConfig.Add_Click({
    try { [Windows.Clipboard]::SetText((Get-LaunchSettings)); Show-SetupStatus 'copied' }
    catch { Show-SetupStatus 'unavailable' }
})
$ui.Check.Add_Click({ Start-SetupRequest @{action='check'; id=$ui.Accounts.SelectedItem.id} })
$ui.Save.Add_Click({
    $item = $ui.Accounts.SelectedItem
    $provider = @('qq','gmail')[$ui.Provider.SelectedIndex]
    $request = if ($null -ne $item) {
        @{ action='repair'; id=$item.id }
    } else {
        @{ action='add'; provider=$provider; email=$ui.Email.Text.Trim() }
    }
    if (!$item -and $ui.Alias.Text.Trim()) { $request.name = $ui.Alias.Text.Trim() }
    if ($provider -eq 'gmail') {
        $request.access = $levels[$ui.Profile.SelectedIndex]
        if ($ui.ClientId.Text.Trim()) { $request.clientId = $ui.ClientId.Text.Trim() }
    }
    if ($item -and $provider -eq 'gmail' -and $request.access -ne $item.access) {
        $note = LocalText '这将更改所选 Gmail 账号的权限，其他使用此账号的客户端也可能受影响。继续吗？' 'Change access for this Gmail account? Other clients using the same account may be affected.'
        if ([Windows.MessageBox]::Show($window,$note,'Mail Agent MCP','YesNo','Warning','No') -ne 'Yes') { return }
    }
    if ($ui.Secret.Password.Length) { $request.secret = $ui.Secret.Password }
    $ui.Secret.Clear()
    Start-SetupRequest $request
})
$window.Add_Closing({ param($sender,$evt) if ($script:busy) { $evt.Cancel = $true } })
Set-SetupLanguage
Show-SetupStatus 'ready'
if ($SelfTest) {
    $script:cn = $true
    Set-SetupLanguage
    $ui.Provider.SelectedIndex = 1
    if ($ui.ClientPanel.Visibility -ne 'Visible' -or $ui.Profile.SelectedIndex -ne 0) { throw 'Gmail form failed' }
    $ui.Accounts.ItemsSource = @([pscustomobject]@{name='Demo';email='demo@example.test';provider='qq';access='provider'})
    $ui.Accounts.SelectedIndex = 0
    if (!$ui.Check.IsEnabled -or $ui.Provider.SelectedIndex -ne 0) { throw 'Account selection failed' }
    $ui.Accounts.SelectedIndex = -1
    $ui.Accounts.ItemsSource = $null
    $script:cn = $false
    Set-SetupLanguage
    $config = Get-LaunchSettings | ConvertFrom-Json
    if ($config.mcpServers.'mail-agent'.args[1] -ne 'counts') { throw 'Unsafe default' }
    Write-Output 'Local setup UI OK'
    return
}
if (!$node -or $node.Version -lt [Version]'22.12.0') {
    Show-SetupStatus 'runtime'
    $ui.Save.IsEnabled = $false
} else {
    Start-SetupRequest @{ action='list' }
}
$null = $window.ShowDialog()
