<#
.SYNOPSIS
  Sets every PRODUCTION variable of the linked Vercel project. Run it yourself from the repo root:
      powershell -ExecutionPolicy Bypass -File .\scripts\set-vercel-env.ps1            (Windows PowerShell 5.1)
      pwsh -File .\scripts\set-vercel-env.ps1                                           (PowerShell 7)
  Add -DryRun to validate everything and print variable NAMES only, changing nothing.

.DESCRIPTION
  - Asks NOTHING. APP_URL (https://tidewire-pay.vercel.app) and EMAIL_FROM (Tidewire <onboarding@resend.dev>) are
    defaults at the top of the script. DATABASE_URL and RESEND_API_KEY are read from .env.vercel-secrets (repo root, or
    docs/ as a fallback), which must be git-ignored and untracked; its contents are never printed.
  - Generates BETTER_AUTH_SECRET, DATA_ENCRYPTION_KEY and CRON_SECRET with a cryptographic random generator.
  - Hands each value to `vercel env add` through STANDARD INPUT as raw bytes (no trailing newline, never a command-line
    argument, so nothing lands in history, process lists or logs). Secrets are stored as Sensitive.
  - Never writes a secret to disk, never prints a value. The three generated secrets are shown ONCE at the very end.
  Written for Claude Code's rules: nobody but you ever sees a value.
#>
[CmdletBinding()]
param([switch]$DryRun)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

# Fixed values (no prompts) and where the two secrets that only you have are read from.
$DefaultAppUrl = 'https://tidewire-pay.vercel.app'
$DefaultEmailFrom = 'Tidewire <onboarding@resend.dev>'
$SecretsFileName = '.env.vercel-secrets'

$script:VercelPath = $null
$values = @{}     # name -> value (kept in memory only; cleared at the end)
$generated = @{}   # the three generated secrets (shown once at the end)
$setOk = New-Object System.Collections.Generic.List[string]
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Write-Step($text) { Write-Host ""; Write-Host "== $text" -ForegroundColor Cyan }
function Write-Ok($text) { Write-Host "  OK   $text" -ForegroundColor Green }
function Write-Bad($text) { Write-Host "  STOP $text" -ForegroundColor Red }

# Runs a program with a fixed argument string (names and flags only, never a value). `StdinBytes` goes to standard
# input as RAW bytes: no trailing newline, and NO byte-order mark. The BOM matters: on Windows PowerShell 5.1 the
# stdin writer of a child process prepends EF BB BF (a proven bug of this very script's first version, which stored a
# value that began with the character U+FEFF), unless Console.InputEncoding is a BOM-less UTF-8 while the process starts.
function Invoke-Process {
  param([string]$FileName, [string]$Arguments, [byte[]]$StdinBytes)
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $FileName
  $psi.Arguments = $Arguments
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $noBom = New-Object System.Text.UTF8Encoding($false)
  if ($psi.GetType().GetProperty('StandardInputEncoding')) { $psi.StandardInputEncoding = $noBom }  # PowerShell 7
  $previous = $null
  try { $previous = [Console]::InputEncoding; [Console]::InputEncoding = $noBom } catch { $previous = $null }
  try { $process = [System.Diagnostics.Process]::Start($psi) }
  finally { if ($previous) { try { [Console]::InputEncoding = $previous } catch { } } }
  $outTask = $process.StandardOutput.ReadToEndAsync()
  $errTask = $process.StandardError.ReadToEndAsync()
  if ($StdinBytes -and $StdinBytes.Length -gt 0) {
    $process.StandardInput.BaseStream.Write($StdinBytes, 0, $StdinBytes.Length)
    $process.StandardInput.BaseStream.Flush()
  }
  $process.StandardInput.Close()
  if (-not $process.WaitForExit(180000)) {
    try { $process.Kill() } catch { }
    throw "$FileName did not finish within 3 minutes."
  }
  $outTask.Wait(); $errTask.Wait()
  return [pscustomobject]@{ ExitCode = $process.ExitCode; Out = $outTask.Result; Err = $errTask.Result }
}

function Invoke-Vercel {
  param([string]$Arguments, [byte[]]$StdinBytes)
  return Invoke-Process -FileName $script:VercelPath -Arguments $Arguments -StdinBytes $StdinBytes
}

# Proves, before anything is sent to Vercel, that Invoke-Process delivers EXACTLY the bytes given (a throwaway test
# string and a local child that prints what it received): no BOM, no newline. Aborts the script otherwise.
function Test-StdinIsExact {
  $probe = 'abc123'
  $childCode = '$m=New-Object IO.MemoryStream;[Console]::OpenStandardInput().CopyTo($m);($m.ToArray()|ForEach-Object{$_.ToString(''X2'')}) -join '' '''
  $encoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($childCode))
  $self = (Get-Process -Id $PID).Path
  $bytes = (New-Object System.Text.UTF8Encoding($false)).GetBytes($probe)
  $r = Invoke-Process -FileName $self -Arguments "-NoProfile -NonInteractive -EncodedCommand $encoded" -StdinBytes $bytes
  $expected = (($bytes | ForEach-Object { $_.ToString('X2') }) -join ' ')
  return ($r.ExitCode -eq 0 -and $r.Out.Trim() -eq $expected)
}

# The variable names the production environment has right now (names only).
function Get-ProductionNames {
  $result = Invoke-Vercel -Arguments 'env ls production'
  if ($result.ExitCode -ne 0) { throw 'vercel env ls failed. Run `vercel whoami` and check the project is linked.' }
  $names = New-Object System.Collections.Generic.List[string]
  foreach ($line in ($result.Out + "`n" + $result.Err) -split "`r?`n") {
    # -cmatch: case-SENSITIVE, so help text such as "vercel env add" is not mistaken for a variable name.
    if ($line -cmatch '^\s*([A-Z][A-Z0-9_]{2,})\b') { [void]$names.Add($Matches[1]) }
  }
  return , $names.ToArray()
}

# Reads NAME=value lines (comments and blank lines ignored; one pair of surrounding quotes removed; a BOM at the start
# of the file ignored). Returns a hashtable. It never prints anything.
function Read-SecretsFile([string]$path) {
  $result = @{}
  $first = $true
  foreach ($raw in [System.IO.File]::ReadAllLines($path)) {
    $line = $raw
    if ($first) { $line = $line.TrimStart([char]0xFEFF); $first = $false }
    if ($line -match '^\s*(#|$)') { continue }
    if ($line -match '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
      $value = $Matches[2]
      if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
        $value = $value.Substring(1, $value.Length - 2)
      }
      $result[$Matches[1]] = $value
    }
  }
  return $result
}

function New-RandomBase64([int]$byteCount) {
  $bytes = New-Object byte[] $byteCount
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  $text = [Convert]::ToBase64String($bytes)
  [Array]::Clear($bytes, 0, $bytes.Length)
  return $text
}

try {
  # ---------------------------------------------------------------- 1. the project and the login
  Write-Step '1. Checking the Vercel login and the linked project'
  if (-not (Test-Path -LiteralPath '.vercel/project.json')) {
    throw 'No .vercel/project.json here. Run this from the repo root, after `vercel link` (folder: the one that contains .vercel).'
  }
  $cmd = Get-Command 'vercel.cmd' -ErrorAction SilentlyContinue
  if (-not $cmd) { $cmd = Get-Command 'vercel' -ErrorAction SilentlyContinue }
  if (-not $cmd) { throw 'The vercel CLI was not found. Install it with: npm install -g vercel' }
  $script:VercelPath = $cmd.Source
  if ($script:VercelPath -like '*.ps1') {
    $sibling = [System.IO.Path]::ChangeExtension($script:VercelPath, '.cmd')
    if (Test-Path -LiteralPath $sibling) { $script:VercelPath = $sibling }
    else { throw 'Could not find vercel.cmd next to vercel.ps1.' }
  }
  $who = Invoke-Vercel -Arguments 'whoami'
  $account = ($who.Out -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 1)
  if ($who.ExitCode -ne 0 -or -not $account) { throw 'You are not logged in. Run `vercel login` first.' }
  Write-Ok "logged in as $($account.Trim())"
  Write-Ok 'project is linked (.vercel/project.json found)'
  if (-not (Test-StdinIsExact)) { throw 'Self-test failed: values would not reach vercel byte for byte (BOM or newline). Nothing was sent.' }
  Write-Ok 'self-test: values reach vercel byte for byte (no newline, no byte-order mark)'
  if ($DryRun) { Write-Host '  DRY RUN: nothing will be changed.' -ForegroundColor Yellow }

  $existing = Get-ProductionNames
  if ($existing.Count -gt 0) { Write-Host "  already in production: $($existing -join ', ')" }
  else { Write-Host '  no production variables yet.' }

  # ---------------------------------------------------------------- 2. the answers: defaults, plus the secrets file (no prompts)
  Write-Step '2. Values: defaults, and the secrets file (nothing is asked)'
  $appUrl = $DefaultAppUrl
  $emailFrom = $DefaultEmailFrom
  if ($appUrl -notmatch '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:\d+)?$') { throw 'APP_URL must be an https:// address with no path.' }
  if ($appUrl -match '(?i)localhost|127\.0\.0\.1|0\.0\.0\.0|\.local(:|$)') { throw 'APP_URL must be the public address, not localhost.' }
  Write-Ok "APP_URL = $appUrl (default)"
  if ($emailFrom.Length -lt 3 -or $emailFrom -notmatch '@') { throw 'EMAIL_FROM must contain an email address.' }
  Write-Ok "EMAIL_FROM = $emailFrom (default)"
  if ($emailFrom -match '(?i)@resend\.dev') {
    Write-Host '  NOTE  Resend''s test sender only delivers to the email address of YOUR OWN Resend account. Verification emails to other people will not arrive until you verify a domain.' -ForegroundColor Yellow
  }

  # The secrets file: repo root first, then docs/. It must be git-ignored and untracked. Its contents are never printed.
  $secretsPath = $null
  foreach ($candidate in @($SecretsFileName, (Join-Path 'docs' $SecretsFileName))) {
    if (Test-Path -LiteralPath $candidate) { $secretsPath = $candidate; break }
  }
  if (-not $secretsPath) { throw "$SecretsFileName was not found in the repo root (or docs/). Create it with the lines DATABASE_URL=... and RESEND_API_KEY=..." }
  if ($secretsPath -ne $SecretsFileName) {
    Write-Host "  NOTE  Found it in $secretsPath, not in the repo root. It works, but the root is the safer place for a secrets file." -ForegroundColor Yellow
  }
  $git = Get-Command git -ErrorAction SilentlyContinue
  if ($git) {
    # git writes "not tracked" to stderr, which Windows PowerShell 5.1 turns into a fatal error under
    # $ErrorActionPreference = 'Stop': run it through cmd with stderr discarded and judge by the exit code only.
    $gitPath = $secretsPath.Replace('\', '/')
    cmd /d /c "git check-ignore -q -- ""$gitPath"" >nul 2>&1"
    if ($LASTEXITCODE -ne 0) { throw "$secretsPath is NOT git-ignored. Add it to .gitignore first; nothing was read." }
    cmd /d /c "git ls-files --error-unmatch -- ""$gitPath"" >nul 2>&1"
    if ($LASTEXITCODE -eq 0) { throw "$secretsPath is tracked by git. Run: git rm --cached $secretsPath (and rotate its secrets); nothing was read." }
  }
  else { Write-Host '  NOTE  git was not found, so the ignored/untracked check was skipped.' -ForegroundColor Yellow }
  Write-Ok "$secretsPath is git-ignored and not tracked"

  $fromFile = Read-SecretsFile $secretsPath
  Write-Host "  names found in the file: $((@($fromFile.Keys) | Sort-Object) -join ', ')"
  $db = if ($fromFile.ContainsKey('DATABASE_URL')) { $fromFile['DATABASE_URL'] } else { '' }
  $resend = if ($fromFile.ContainsKey('RESEND_API_KEY')) { $fromFile['RESEND_API_KEY'] } else { '' }
  $fromFile.Clear()

  # Validate WITHOUT printing it: scheme, pooled host, database name, sslmode.
  if (-not $db) { throw "DATABASE_URL is missing from $secretsPath." }
  $dbMatch = [regex]::Match($db, '^postgres(?:ql)?://[^@/\s]+@(?<host>[^/:\s]+)(?::\d+)?/(?<name>[^?\s]+)(?:\?(?<query>\S*))?$')
  if (-not $dbMatch.Success) {
    if ($db.StartsWith('<') -or $db.EndsWith('>')) {
      throw 'DATABASE_URL starts or ends with an angle bracket (< or >). Remove the < > so the line reads DATABASE_URL=postgresql://... exactly as Neon shows it (value not shown).'
    }
    # Yes/no facts about the SHAPE only (never a character of the value), to say what to fix.
    $facts = @(
      "starts with postgres:// or postgresql:// = $($db -match '^postgres(ql)?://')",
      "contains spaces or line breaks = $($db -match '\s')",
      "contains a quote character = $($db -match '[''""`]')",
      "number of '@' signs = $(([regex]::Matches($db, '@')).Count) (expected 1)",
      "has a /database part after the host = $($db -match '^[^@]*@[^/]+/[^/?\s]+')",
      "length = $($db.Length)",
      # What comes BEFORE "://" (the scheme or a stray prefix) is not a secret; the user, password and host come after it.
      "text before '://' = $(if ($db.Contains('://')) { $s = $db.Substring(0, $db.IndexOf('://')); if ($s.Length -le 24 -and $s -match '^[A-Za-z0-9+_=.\-]*$') { "'$s'" } else { "(not plain letters, $($s.Length) characters)" } } else { '(no :// found)' })",
      "character codes of the first 2 characters = $((($db.ToCharArray() | Select-Object -First 2 | ForEach-Object { [int]$_ }) -join ' '))"
    )
    throw ("DATABASE_URL must look like postgresql://USER:PASSWORD@HOST/tidewire_prod?sslmode=require (value not shown). Shape check: " + ($facts -join '; '))
  }
  if ($dbMatch.Groups['host'].Value -notlike '*-pooler*') { throw 'DATABASE_URL must use the POOLED Neon host (it contains "-pooler"). Copy the string with Connection pooling ON.' }
  if ($dbMatch.Groups['name'].Value -ne 'tidewire_prod') {
    # The database NAME is not a secret (the user, password and host are); showing it says what to fix.
    $foundName = $dbMatch.Groups['name'].Value
    if ($foundName.Length -gt 40 -or $foundName -notmatch '^[A-Za-z0-9_.-]+$') { $foundName = '(unusual characters, hidden)' }
    throw "DATABASE_URL must point at the database tidewire_prod, but the string names the database '$foundName'."
  }
  if (($dbMatch.Groups['query'].Value -split '&') -notcontains 'sslmode=require') { throw 'DATABASE_URL must include sslmode=require.' }
  Write-Ok 'DATABASE_URL: postgres, pooled host, database tidewire_prod, sslmode=require (value not shown)'

  if (-not $resend -or $resend -match '\s') { throw "RESEND_API_KEY is missing from $secretsPath, or has spaces in it." }
  Write-Ok 'RESEND_API_KEY present (value not shown)'

  # ---------------------------------------------------------------- 3. the generated secrets
  Write-Step '3. Generating secrets (cryptographic random generator)'
  $generated['BETTER_AUTH_SECRET'] = New-RandomBase64 48
  $generated['DATA_ENCRYPTION_KEY'] = New-RandomBase64 32
  $generated['CRON_SECRET'] = New-RandomBase64 48
  Write-Ok 'BETTER_AUTH_SECRET (48 bytes), DATA_ENCRYPTION_KEY (32 bytes), CRON_SECRET (48 bytes) generated'

  # ---------------------------------------------------------------- 4. the plan, in order
  $plan = @(
    @{ Name = 'APP_URL'; Sensitive = $false; Value = $appUrl },
    @{ Name = 'NEXT_PUBLIC_APP_URL'; Sensitive = $false; Value = $appUrl },
    @{ Name = 'CHAIN_ID'; Sensitive = $false; Value = '1990' },
    @{ Name = 'NEXT_PUBLIC_CHAIN_ID'; Sensitive = $false; Value = '1990' },
    @{ Name = 'DATABASE_URL'; Sensitive = $true; Value = $db },
    @{ Name = 'BETTER_AUTH_SECRET'; Sensitive = $true; Value = $generated['BETTER_AUTH_SECRET'] },
    @{ Name = 'DATA_ENCRYPTION_KEY'; Sensitive = $true; Value = $generated['DATA_ENCRYPTION_KEY'] },
    @{ Name = 'CRON_SECRET'; Sensitive = $true; Value = $generated['CRON_SECRET'] },
    @{ Name = 'EMAIL_TRANSPORT'; Sensitive = $false; Value = 'resend' },
    @{ Name = 'RESEND_API_KEY'; Sensitive = $true; Value = $resend },
    @{ Name = 'EMAIL_FROM'; Sensitive = $false; Value = $emailFrom }
  )
  foreach ($item in $plan) {
    if ($item.Value -match "[\r\n]") { throw "The value for $($item.Name) contains a line break." }
    $values[$item.Name] = $item.Value
  }
  $db = $null; $resend = $null

  Write-Step '4. Setting production variables'
  foreach ($item in $plan) {
    $name = $item.Name
    $kind = if ($item.Sensitive) { 'sensitive' } else { 'plain' }
    if ($DryRun) {
      $note = if ($existing -contains $name) { 'exists (would ask before overwriting)' } else { 'would be set' }
      Write-Host "  DRY  $name [$kind] $note"
      continue
    }
    $flags = ''
    if ($existing -contains $name) {
      $answer = Read-Host "$name already exists in production. Overwrite it? (y/N)"
      if ($answer -notmatch '^(y|yes)$') { Write-Host "  SKIP $name (kept the existing value)"; continue }
      $flags = ' --force'
    }
    $sensitiveFlag = if ($item.Sensitive) { '--sensitive' } else { '--no-sensitive' }
    $bytes = $utf8.GetBytes($values[$name])
    try {
      $result = Invoke-Vercel -Arguments "env add $name --environment production $sensitiveFlag --yes$flags" -StdinBytes $bytes
    } finally { [Array]::Clear($bytes, 0, $bytes.Length) }
    if ($result.ExitCode -ne 0) {
      # The CLI does not print values, but redact anyway before showing its message.
      $message = ($result.Err + ' ' + $result.Out)
      foreach ($v in $values.Values) { if ($v) { $message = $message.Replace($v, '***') } }
      Write-Bad "$name was NOT set: $($message.Trim() -replace '\s+', ' ')"
      throw "Stopped at $name. The variables set before it stay set; run the script again and answer y to overwrite, or n to keep them."
    }
    [void]$setOk.Add($name)
    Write-Ok "$name set ($kind)"
  }

  # ---------------------------------------------------------------- 5. the list, and the checklist
  Write-Step '5. What Vercel now has (names only)'
  $after = Get-ProductionNames
  $required = @($plan | ForEach-Object { $_.Name })
  foreach ($name in $required) {
    if ($after -contains $name) { Write-Host "  [x] $name" -ForegroundColor Green }
    elseif ($DryRun) { Write-Host "  [ ] $name   (not set yet: dry run)" -ForegroundColor Yellow }
    else { Write-Host "  [ ] $name   MISSING" -ForegroundColor Red }
  }
  Write-Host '  Not set on purpose: UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN (optional).'
  $unexpected = @($after | Where-Object { $required -notcontains $_ -and $_ -notmatch '^UPSTASH_' })
  if ($unexpected.Count -gt 0) { Write-Host "  Other variables present: $($unexpected -join ', ')" }
  $banned = @($after | Where-Object { $_ -in @('LOCAL_PRODUCTION_CHECK', 'DEV_TEST_WALLET_ENABLED', 'GAS_DRIP_PRIVATE_KEY', 'TEST_DATABASE_URL', 'QIEDEX_API_URL', 'QIEDEX_ROUTER') })
  if ($banned.Count -gt 0) { Write-Host "  WARNING: these must NOT be in production: $($banned -join ', ')" -ForegroundColor Red }
}
catch {
  Write-Host ''
  Write-Bad $_.Exception.Message
  $script:failed = $true
}
finally {
  # ---------------------------------------------------------------- 6. show the generated secrets ONCE
  if (-not $DryRun -and $generated.Count -gt 0 -and $setOk.Count -gt 0) {
    Write-Host ''
    Write-Host '########################################################################' -ForegroundColor Yellow
    Write-Host '  COPY THESE THREE SECRETS INTO YOUR PASSWORD MANAGER NOW.' -ForegroundColor Yellow
    Write-Host '  They are shown ONCE. Vercel stores them as Sensitive and cannot show' -ForegroundColor Yellow
    Write-Host '  them again, and losing DATA_ENCRYPTION_KEY makes stored data unreadable.' -ForegroundColor Yellow
    Write-Host '  CRON_SECRET is also needed later as a GitHub repository secret.' -ForegroundColor Yellow
    Write-Host '########################################################################' -ForegroundColor Yellow
    foreach ($name in 'BETTER_AUTH_SECRET', 'DATA_ENCRYPTION_KEY', 'CRON_SECRET') {
      $state = if ($setOk.Contains($name)) { '' } else { '   (NOT set in Vercel)' }
      Write-Host ''
      Write-Host "  $name$state"
      Write-Host "  $($generated[$name])" -ForegroundColor White
    }
    Write-Host ''
    [void](Read-Host 'Press Enter when you have saved them (the screen is cleared next)')
    Clear-Host
  }
  # Clear everything from memory (a .NET string cannot be wiped, so drop every reference and collect).
  $values.Clear(); $generated.Clear()
  foreach ($n in 'db', 'resend', 'appUrl', 'emailFrom', 'dbSecure', 'resendSecure', 'plan', 'values', 'generated') {
    Remove-Variable -Name $n -ErrorAction SilentlyContinue
  }
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
  [GC]::Collect()
}
if ((Get-Variable -Name failed -Scope Script -ErrorAction SilentlyContinue) -and $script:failed) { exit 1 }
