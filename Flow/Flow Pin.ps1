#requires -Version 5.1
<#
  Flow Pin: the floating bubble for Flow.

  - Draws a small always-on-top pin on the edge of the screen (click: open/hide Flow, hover: peek at
    Today, right-click: menu, Ctrl+Alt+Space: quick add (or the first free fallback), drag: move).
  - Serves Flow.html on http://localhost:<Port>/ and keeps your tasks in tasks.json next to it.
  - Fires reminders and the daily wrap-up, and keeps a backup of tasks.json for each of the last 14 days.

  Things done on the pin (tick, quick add, "move to tomorrow") are queued as small "ops" in
  pending-ops.json. The Flow page applies them with its own logic (the same smart parsing and repeat
  rules) and saves tasks.json. So this script never edits your tasks itself; it only stores what the
  page sends.

  Start it with "Start Flow.cmd". Uses only what ships with Windows (PowerShell 5.1 + WPF).
#>
param(
  [int]$Port = 47821,
  [string]$DataDir = $PSScriptRoot,
  [switch]$NoBrowser,   # don't open Flow at start (used by "Start with Windows")
  [switch]$Headless,    # server, reminders and wrap-up logic without the pin (for testing)
  [string]$Snapshot     # render the pin and its cards to PNG files in this folder, then exit
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Windows.Forms, System.Web.Extensions

# ---------------------------------------------------------------- paths and basics
$AppHtml   = Join-Path $PSScriptRoot 'Flow.html'
$TasksFile = Join-Path $DataDir 'tasks.json'
$OpsFile   = Join-Path $DataDir 'pending-ops.json'
$StateFile = Join-Path $DataDir 'pin.json'
$BackupDir = Join-Path $DataDir 'backups'
$LocalDir  = Join-Path $env:LOCALAPPDATA 'FlowPin'
$ProfileDir = Join-Path $LocalDir 'browser'
$LogFile   = Join-Path $LocalDir 'pin.log'
$Url       = "http://localhost:$Port/"
$Utf8      = New-Object System.Text.UTF8Encoding($false)
$Epoch     = New-Object DateTime(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)
$EnGB      = [Globalization.CultureInfo]::GetCultureInfo('en-GB')
[void](New-Item -ItemType Directory -Force -Path $LocalDir)

$Json = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$Json.MaxJsonLength = [int]::MaxValue
$Json.RecursionLimit = 256

function Write-Log([string]$msg) {
  try {
    if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 512KB) { Move-Item $LogFile "$LogFile.old" -Force }
    Add-Content -Path $LogFile -Value ("{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $msg) -Encoding UTF8
  } catch {}
}
function Get-NowMs { [int64]([DateTime]::UtcNow - $Epoch).TotalMilliseconds }
function Get-Today { (Get-Date).ToString('yyyy-MM-dd') }
function Read-Text([string]$path) { [IO.File]::ReadAllText($path, [Text.Encoding]::UTF8) }
function Write-Text([string]$path, [string]$text) { [IO.File]::WriteAllText($path, $text, $Utf8) }
function Test-Rtl([string]$s) { $s -match '^[^A-Za-z֐-ࣿ]*[֐-ࣿ]' }

# ---------------------------------------------------------------- one pin at a time
if (-not $Snapshot) {
  $created = $false
  $Mutex = New-Object System.Threading.Mutex($true, "Local\FlowPin-$Port", [ref]$created)
  $ShowEvent = New-Object System.Threading.EventWaitHandle($false, [System.Threading.EventResetMode]::AutoReset, "Local\FlowPin-$Port-show")
  if (-not $created) {
    # Already running: ask that pin to bring Flow to the front, and leave.
    if (-not $NoBrowser) { [void]$ShowEvent.Set() }
    exit
  }
}

# ---------------------------------------------------------------- pin settings (pin.json)
$State = @{ token = ''; side = 'right'; y = 0.62; showBadge = $true; fired = @{}; snoozed = @{}; wrapDay = ''; backupDay = '' }
if (Test-Path $StateFile) {
  try {
    $saved = $Json.DeserializeObject((Read-Text $StateFile))
    foreach ($k in @($saved.Keys)) {
      $v = $saved[$k]
      if ($v -is [System.Collections.IDictionary]) { $h = @{}; foreach ($kk in @($v.Keys)) { $h[$kk] = $v[$kk] }; $v = $h }
      $State[$k] = $v
    }
  } catch { Write-Log "pin.json unreadable, starting fresh: $_" }
}
if (-not $State.token -or $State.token.Length -lt 32) {
  # The page must send this token with every API call, so other websites can't read or change your tasks.
  $bytes = New-Object byte[] 24
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $State.token = ([BitConverter]::ToString($bytes) -replace '-', '').ToLower()
}
$script:StateDirty = $true
function Save-State {
  try { Write-Text $StateFile ($Json.Serialize($State)); $script:StateDirty = $false } catch { Write-Log "save pin.json: $_" }
}

# ---------------------------------------------------------------- tasks.json and queued ops
$script:TasksRaw = $null      # tasks.json exactly as the page sent it
$script:Rev = [int64]0        # version of tasks.json (its write time in ms)
$script:RevBy = ''            # who wrote the current version: a page id, or "file" for an edit on disk
$script:FileTicks = [int64]0
$script:View = $null          # tasks.json parsed, for the pin's own display
$script:Ops = New-Object System.Collections.ArrayList
$script:NextSeq = [int64]1

function Get-FileRev { [int64]([IO.File]::GetLastWriteTimeUtc($TasksFile) - $Epoch).TotalMilliseconds }
function Import-Tasks([string]$by) {
  $raw = Read-Text $TasksFile
  $obj = $Json.DeserializeObject($raw)
  if (-not ($obj -is [System.Collections.IDictionary]) -or -not ($obj['tasks'] -is [array])) { throw 'tasks.json has no task list' }
  $script:TasksRaw = $raw
  $script:View = $obj
  $script:FileTicks = [IO.File]::GetLastWriteTimeUtc($TasksFile).Ticks
  $fileRev = Get-FileRev
  $script:Rev = [Math]::Max($fileRev, $script:Rev + 1)
  $script:RevBy = $by
  $seq = [int64]$obj['opSeq']
  if ($seq -ge $script:NextSeq) { $script:NextSeq = $seq + 1 }
}
function Save-Tasks([string]$raw, $obj, [string]$by) {
  $rev = [Math]::Max($script:Rev + 1, (Get-NowMs))
  $tmp = "$TasksFile.tmp"
  Write-Text $tmp $raw
  try {
    if (Test-Path $TasksFile) { [IO.File]::Replace($tmp, $TasksFile, "$TasksFile.bak") } else { [IO.File]::Move($tmp, $TasksFile) }
  } catch {
    # Replace can fail if something holds the file for a moment (sync tools, antivirus); write in place instead.
    Write-Log "replace failed, writing directly: $_"
    Write-Text $TasksFile $raw
    Remove-Item $tmp -ErrorAction SilentlyContinue
  }
  # The write time doubles as the version, so it survives restarts of the pin.
  [IO.File]::SetLastWriteTimeUtc($TasksFile, $Epoch.AddMilliseconds($rev))
  $script:FileTicks = [IO.File]::GetLastWriteTimeUtc($TasksFile).Ticks
  $script:TasksRaw = $raw
  $script:View = $obj
  $script:Rev = $rev
  $script:RevBy = $by
  $seq = [int64]$obj['opSeq']
  if ($seq -ge $script:NextSeq) { $script:NextSeq = $seq + 1 }
}
function Save-Ops {
  try { Write-Text $OpsFile ($Json.Serialize(@{ next = $script:NextSeq; ops = @($script:Ops) })) } catch { Write-Log "save ops: $_" }
}
function Add-Op([hashtable]$op) {
  $op.seq = $script:NextSeq
  $op.at = Get-NowMs
  $script:NextSeq++
  [void]$script:Ops.Add($op)
  Save-Ops
  Send-Waiters
  Update-Pin
}
# The page saved tasks.json with every op up to $upto applied: forget those.
function Remove-AppliedOps([int64]$upto) {
  $keep = Get-OpsAfter $upto
  if ($keep.Count -ne $script:Ops.Count) { $script:Ops = $keep; Save-Ops }
}
# Plain loops, not Where-Object: the JSON serializer can't handle the wrappers the pipeline adds.
function Get-OpsAfter([int64]$seq) {
  $list = New-Object System.Collections.ArrayList
  foreach ($o in $script:Ops) { if ([int64]$o['seq'] -gt $seq) { [void]$list.Add($o) } }
  , $list
}

if (Test-Path $TasksFile) { try { Import-Tasks 'file' } catch { Write-Log "tasks.json unreadable at start: $_" } }
if (Test-Path $OpsFile) {
  try {
    $o = $Json.DeserializeObject((Read-Text $OpsFile))
    foreach ($op in @($o['ops'])) { if ($op) { [void]$script:Ops.Add($op) } }
    if ([int64]$o['next'] -gt $script:NextSeq) { $script:NextSeq = [int64]$o['next'] }
    if ($script:View) { Remove-AppliedOps ([int64]$script:View['opSeq']) }
  } catch { Write-Log "pending-ops.json unreadable: $_" }
}

# ---------------------------------------------------------------- what the pin shows
function Get-PendingDone {
  $h = @{}
  foreach ($o in $script:Ops) { if ($o['op'] -eq 'complete') { $h[[string]$o['id']] = $true } }
  $h
}
function Get-Setting([string]$k, $default) {
  if ($script:View -and $script:View['settings'] -and $null -ne $script:View['settings'][$k]) { return $script:View['settings'][$k] }
  $default
}
function Format-Time([string]$hm) {
  if (-not $hm) { return '' }
  if ((Get-Setting 'timeFmt' '24') -eq '24') { return $hm }
  $p = $hm.Split(':'); $h = [int]$p[0]
  $ap = if ($h -ge 12) { 'PM' } else { 'AM' }
  $h = $h % 12; if ($h -eq 0) { $h = 12 }
  "{0}:{1} {2}" -f $h, $p[1], $ap
}
# Open tasks due today or earlier (not ones already ticked on the pin), overdue first, then by time.
function Get-TodayTasks {
  if (-not $script:View) { return @() }
  $td = Get-Today
  $pending = Get-PendingDone
  $i = 0
  $rows = foreach ($t in @($script:View['tasks'])) {
    $i++
    $due = [string]$t['due']
    if ($t['done'] -or $t['archived'] -or -not $due -or [string]::CompareOrdinal($due, $td) -gt 0 -or $pending.ContainsKey([string]$t['id'])) { continue }
    $time = [string]$t['time']
    [pscustomobject]@{
      id = [string]$t['id']; title = [string]$t['title']; due = $due; time = $time; prio = [int]$t['prio']
      overdue = [string]::CompareOrdinal($due, $td) -lt 0
      sort = '{0}|{1}|{2:D6}' -f ($(if ([string]::CompareOrdinal($due, $td) -lt 0) { '0' + $due } else { '1' })), ($(if ($time) { $time } else { '99:99' })), $i
    }
  }
  @($rows | Sort-Object sort)
}
function Get-PendingAdds { $a = @(); foreach ($o in $script:Ops) { if ($o['op'] -eq 'add') { $a += [string]$o['text'] } }; $a }
function Get-DoneTodayCount {
  if (-not $script:View) { return 0 }
  $td = Get-Today; $n = 0
  foreach ($t in @($script:View['tasks'])) {
    if ($t['done'] -and $t['doneAt']) {
      $d = [DateTimeOffset]::FromUnixTimeMilliseconds([int64]$t['doneAt']).LocalDateTime.ToString('yyyy-MM-dd')
      if ($d -eq $td) { $n++ }
    }
  }
  $n + (Get-PendingDone).Count
}
function Test-AppConnected { $script:Waiters.Count -gt 0 -or ((Get-NowMs) - $script:LastSeen) -lt 30000 }

# ---------------------------------------------------------------- local web server
$script:Waiters = New-Object System.Collections.ArrayList
$script:LastSeen = [int64]0
$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Url)

function Send-Response($ctx, [int]$code, [string]$body, [string]$type = 'application/json; charset=utf-8') {
  $res = $ctx.Response
  try {
    $res.StatusCode = $code
    $res.ContentType = $type
    $res.AddHeader('Cache-Control', 'no-store')
    $res.AddHeader('X-Content-Type-Options', 'nosniff')
    $res.AddHeader('Referrer-Policy', 'no-referrer')
    $bytes = $Utf8.GetBytes($body)
    $res.ContentLength64 = $bytes.Length
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
  } catch {
  } finally { try { $res.Close() } catch {} }
}
function Get-SyncJson([bool]$withDb, $ops) {
  $db = if ($withDb -and $script:TasksRaw) { $script:TasksRaw } else { 'null' }
  '{"rev":' + $script:Rev + ',"by":' + $Json.Serialize([string]$script:RevBy) + ',"db":' + $db + ',"ops":' + $Json.Serialize($ops.ToArray()) + '}'
}
function Test-WaiterReady($w) { $script:Rev -ne $w.rev -or (Get-OpsAfter $w.seq).Count -gt 0 }
function Send-Waiter($w) {
  $changed = $script:Rev -ne $w.rev
  Send-Response $w.ctx 200 (Get-SyncJson ($changed -and $script:RevBy -ne $w.cid) (Get-OpsAfter $w.seq))
}
# Answer every page that is waiting for news, if there is news for it.
function Send-Waiters {
  foreach ($w in @($script:Waiters)) {
    if (Test-WaiterReady $w) { $script:Waiters.Remove($w); Send-Waiter $w }
  }
}
function Read-Body($req) {
  $sr = New-Object IO.StreamReader($req.InputStream, [Text.Encoding]::UTF8)
  try { $sr.ReadToEnd() } finally { $sr.Close() }
}

function Invoke-Request($ctx) {
  $req = $ctx.Request
  # Only answer requests addressed to localhost (stops DNS-rebinding pages from reading the token).
  $hostHeader = [string]$req.Headers['Host']
  if ($hostHeader -ne "localhost:$Port" -and $hostHeader -ne "127.0.0.1:$Port") { return Send-Response $ctx 403 '{"error":"host"}' }
  $path = $req.Url.AbsolutePath
  $method = $req.HttpMethod

  if ($method -eq 'GET' -and ($path -eq '/' -or $path -eq '/Flow.html' -or $path -eq '/index.html')) {
    $html = Read-Text $AppHtml
    $inject = '<script>window.FLOW_PIN={token:"' + $State.token + '"};</script>'
    $i = $html.IndexOf('<head>')
    $html = if ($i -ge 0) { $html.Insert($i + 6, $inject) } else { $inject + $html }
    return Send-Response $ctx 200 $html 'text/html; charset=utf-8'
  }
  if (-not $path.StartsWith('/api/')) { return Send-Response $ctx 404 '{"error":"not found"}' }

  $origin = [string]$req.Headers['Origin']
  if ($origin -and $origin -ne "http://localhost:$Port" -and $origin -ne "http://127.0.0.1:$Port") { return Send-Response $ctx 403 '{"error":"origin"}' }
  if ([string]$req.Headers['X-Flow-Token'] -ne $State.token) { return Send-Response $ctx 403 '{"error":"token"}' }
  $script:LastSeen = Get-NowMs
  $q = $req.QueryString
  $cid = [string]$req.Headers['X-Flow-Client']

  switch ("$method $path") {
    'GET /api/state' { return Send-Response $ctx 200 (Get-SyncJson $true $script:Ops) }
    'GET /api/wait' {
      $w = @{ ctx = $ctx; rev = [int64]$q['rev']; seq = [int64]$q['seq']; cid = $cid; until = (Get-NowMs) + 25000 }
      if (Test-WaiterReady $w) { return Send-Waiter $w }
      [void]$script:Waiters.Add($w)
      return
    }
    'PUT /api/state' {
      if ($req.ContentLength64 -gt 64MB) { return Send-Response $ctx 413 '{"error":"too large"}' }
      $raw = Read-Body $req
      try { $obj = $Json.DeserializeObject($raw) } catch { return Send-Response $ctx 400 '{"error":"not json"}' }
      if (-not ($obj -is [System.Collections.IDictionary]) -or -not ($obj['tasks'] -is [array])) { return Send-Response $ctx 400 '{"error":"no tasks"}' }
      # Someone else saved since this page last loaded: send it the latest instead of overwriting.
      if ($q['force'] -ne '1' -and [int64]$q['base'] -ne $script:Rev) { return Send-Response $ctx 409 (Get-SyncJson $true (New-Object System.Collections.ArrayList)) }
      Save-Tasks $raw $obj $cid
      Remove-AppliedOps ([int64]$q['seq'])
      Send-Response $ctx 200 ('{"rev":' + $script:Rev + '}')
      Send-Waiters
      Update-Pin
      return
    }
    'POST /api/open-backups' {
      [void](New-Item -ItemType Directory -Force -Path $BackupDir)
      Start-Process explorer.exe -ArgumentList "`"$BackupDir`""
      return Send-Response $ctx 200 '{}'
    }
    'GET /api/debug' {
      # Test hook, only in -Headless runs.
      if (-not $Headless) { return Send-Response $ctx 404 '{}' }
      return Send-Response $ctx 200 ($Json.Serialize(@{
        today = @(Get-TodayTasks | ForEach-Object { $_.title }); adds = @(Get-PendingAdds); done = (Get-DoneTodayCount)
        reminders = @($script:ReminderQueue | ForEach-Object { $_.title }); wrapShown = $script:WrapShown; ops = $script:Ops.ToArray()
        backups = @(Get-ChildItem $BackupDir -Filter 'tasks-*.json' -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
      }))
    }
    'POST /api/debug-op' {
      # Test hook: queue an op as if it came from the pin.
      if (-not $Headless) { return Send-Response $ctx 404 '{}' }
      $o = $Json.DeserializeObject((Read-Body $req))
      $h = @{}; foreach ($k in @($o.Keys)) { $h[$k] = $o[$k] }
      Add-Op $h
      return Send-Response $ctx 200 '{}'
    }
  }
  Send-Response $ctx 404 '{"error":"not found"}'
}

function Invoke-HttpPoll {
  while ($script:PendingCtx -and $script:PendingCtx.IsCompleted) {
    $ctx = $null
    try { $ctx = $script:PendingCtx.Result } catch {}
    $script:PendingCtx = $Listener.GetContextAsync()
    if ($ctx) {
      try { Invoke-Request $ctx } catch { Write-Log "request $($ctx.Request.Url.AbsolutePath): $_"; Send-Response $ctx 500 '{"error":"server"}' }
    }
  }
}

# ---------------------------------------------------------------- reminders, wrap-up, backups
$script:ReminderQueue = New-Object System.Collections.ArrayList
$script:WrapShown = $false

function Find-DueReminders {
  if (-not $script:View) { return }
  $now = Get-Date; $nowMs = Get-NowMs; $td = Get-Today
  $pending = Get-PendingDone
  foreach ($t in @($script:View['tasks'])) {
    $due = [string]$t['due']; $time = [string]$t['time']
    if ($t['done'] -or $t['archived'] -or -not $due -or -not $time -or [string]::CompareOrdinal($due, $td) -gt 0 -or $pending.ContainsKey([string]$t['id'])) { continue }
    $key = "$($t['id'])|$due|$time"
    if ($State.fired.ContainsKey($key)) { continue }
    $snooze = $State.snoozed[$key]
    if ($snooze -and $nowMs -lt [int64]$snooze) { continue }
    try { $at = [DateTime]::ParseExact("$due $time", 'yyyy-MM-dd HH:mm', $null) } catch { continue }
    if ($at -gt $now) { continue }
    $State.fired[$key] = $nowMs; $script:StateDirty = $true
    $State.snoozed.Remove($key)
    # Missed by more than an hour (pin wasn't running): don't pop up; the red badge shows it's overdue.
    if (-not $snooze -and ($now - $at).TotalMinutes -gt 60) { continue }
    if (-not ($script:ReminderQueue | Where-Object { $_.key -eq $key })) {
      [void]$script:ReminderQueue.Add([pscustomobject]@{ key = $key; id = [string]$t['id']; due = $due; time = $time; title = [string]$t['title'] })
    }
  }
}
function Test-WrapUpDue {
  $td = Get-Today
  if ($State.wrapDay -eq $td -or -not $script:View) { return $false }
  try { $at = [DateTime]::ParseExact("$td $(Get-Setting 'wrapUp' '17:30')", 'yyyy-MM-dd HH:mm', $null) } catch { return $false }
  $now = Get-Date
  if ($now -lt $at) { return $false }
  $State.wrapDay = $td; $script:StateDirty = $true
  # Started long after the wrap-up time: skip today's.
  ($now - $at).TotalHours -lt 3
}
function Save-DailyBackup {
  $td = Get-Today
  if ($State.backupDay -eq $td -or -not (Test-Path $TasksFile)) { return }
  try {
    [void](New-Item -ItemType Directory -Force -Path $BackupDir)
    $dest = Join-Path $BackupDir "tasks-$td.json"
    if (-not (Test-Path $dest)) { Copy-Item $TasksFile $dest }
    Get-ChildItem $BackupDir -Filter 'tasks-*.json' | Sort-Object Name -Descending | Select-Object -Skip 14 | Remove-Item -Force
    $State.backupDay = $td; $script:StateDirty = $true
  } catch { Write-Log "backup: $_" }
}
function Clear-OldReminderMarks {
  $cut = (Get-NowMs) - 3 * 86400000
  foreach ($k in @($State.fired.Keys)) { if ([int64]$State.fired[$k] -lt $cut) { $State.fired.Remove($k) } }
  foreach ($k in @($State.snoozed.Keys)) { if ([int64]$State.snoozed[$k] -lt $cut) { $State.snoozed.Remove($k) } }
}
# tasks.json changed on disk (restored from a backup, edited by hand, synced in): reload and tell the page.
function Test-FileChanged {
  if (-not (Test-Path $TasksFile)) { return }
  $ticks = [IO.File]::GetLastWriteTimeUtc($TasksFile).Ticks
  if ($ticks -eq $script:FileTicks) { return }
  try { Import-Tasks 'file'; Send-Waiters; Update-Pin } catch { $script:FileTicks = $ticks; Write-Log "tasks.json changed but unreadable: $_" }
}

# ---------------------------------------------------------------- the Flow window (Edge/Chrome app window)
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class FlowNative {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
  [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr h, int id);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h, int i, int v);

  // The browser's visible top-level window (the app window) for a process.
  public static IntPtr FindWindowOf(int pid) {
    IntPtr found = IntPtr.Zero;
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      uint p; GetWindowThreadProcessId(h, out p);
      if (p != (uint)pid || !IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true;
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (c.ToString() != "Chrome_WidgetWin_1") return true;
      var t = new StringBuilder(256); if (GetWindowText(h, t, 256) == 0) return true;
      found = h; return false;
    }, IntPtr.Zero);
    return found;
  }
  public static void Bring(IntPtr h) {
    ShowWindow(h, IsIconic(h) ? 9 : 5);
    if (!SetForegroundWindow(h)) {
      // Windows only lets the active app change focus; a tap of Alt counts as input and lifts that.
      keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
      SetForegroundWindow(h);
    }
  }
  // Clicking the pin or its cards doesn't take focus away from what you're doing, and they stay out of Alt+Tab.
  public static void NoActivate(IntPtr h) { SetWindowLong(h, -20, GetWindowLong(h, -20) | 0x08000000 | 0x00000080); }
  public static volatile bool HotkeyHit;
}
public class FlowHotkeyWindow : System.Windows.Forms.NativeWindow {
  public FlowHotkeyWindow() { var cp = new System.Windows.Forms.CreateParams(); cp.Parent = new IntPtr(-3); CreateHandle(cp); }
  protected override void WndProc(ref System.Windows.Forms.Message m) {
    if (m.Msg == 0x0312) FlowNative.HotkeyHit = true;
    base.WndProc(ref m);
  }
}
'@

$script:BrowserPid = 0
function Find-Browser {
  $paths = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe")
  foreach ($p in $paths) { if ($p -and (Test-Path $p)) { return $p } }
  $null
}
function Get-AppWindow {
  if ($script:BrowserPid) {
    if (Get-Process -Id $script:BrowserPid -ErrorAction SilentlyContinue) {
      $h = [FlowNative]::FindWindowOf($script:BrowserPid)
      if ($h -ne [IntPtr]::Zero) { return $h }
    } else { $script:BrowserPid = 0 }
  }
  # Flow runs in its own browser profile, so its main process is easy to find (also after a pin restart).
  try {
    $procs = Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" |
      Where-Object { $_.CommandLine -and $_.CommandLine.Contains($ProfileDir) -and -not $_.CommandLine.Contains('--type=') }
    foreach ($p in $procs) {
      $h = [FlowNative]::FindWindowOf([int]$p.ProcessId)
      $script:BrowserPid = [int]$p.ProcessId
      if ($h -ne [IntPtr]::Zero) { return $h }
    }
  } catch { Write-Log "process lookup: $_" }
  [IntPtr]::Zero
}
# Show Flow (or hide it if it's already in front and $toggle is set).
function Open-Flow([bool]$toggle = $false, [IntPtr]$foreground = [IntPtr]::Zero) {
  $h = Get-AppWindow
  if ($h -ne [IntPtr]::Zero) {
    if ($toggle -and $foreground -eq $h -and -not [FlowNative]::IsIconic($h)) { [void][FlowNative]::ShowWindow($h, 6) }
    else { [FlowNative]::Bring($h) }
    return
  }
  $exe = Find-Browser
  if (-not $exe) { Start-Process $Url; return }
  $p = Start-Process -FilePath $exe -PassThru -ArgumentList @(
    "--app=$Url", "--user-data-dir=`"$ProfileDir`"", '--window-size=1280,820',
    '--no-first-run', '--no-default-browser-check', '--disable-features=msEdgeSidebarV2')
  $script:BrowserPid = $p.Id
}

# ---------------------------------------------------------------- headless (tests): server + logic, no pin
function Update-Pin {}   # replaced below when the pin is drawn
function Start-Server {
  $Listener.Start()
  $script:PendingCtx = $Listener.GetContextAsync()
}
function Invoke-SlowTick {
  $now = Get-NowMs
  foreach ($w in @($script:Waiters)) {
    if ($now -gt $w.until) { $script:Waiters.Remove($w); Send-Waiter $w }
  }
  Test-FileChanged
  Find-DueReminders
  if (Test-WrapUpDue) { $script:WrapShown = $true; Show-WrapUp }
  Save-DailyBackup
  if ($script:ReminderQueue.Count) { Show-NextReminder }
  if ($script:StateDirty) { Clear-OldReminderMarks; Save-State }
}
function Show-WrapUp {}
function Show-NextReminder {}

if ($Headless) {
  Start-Server
  Write-Log "headless on $Url"
  $dispatcher = [System.Windows.Threading.Dispatcher]::CurrentDispatcher
  $dispatcher.Add_UnhandledException({ Write-Log "unhandled: $($_.Exception)"; $_.Handled = $true })
  $fast = New-Object System.Windows.Threading.DispatcherTimer
  $fast.Interval = [TimeSpan]::FromMilliseconds(25)
  $fast.Add_Tick({ Invoke-HttpPoll })
  $fast.Start()
  $slow = New-Object System.Windows.Threading.DispatcherTimer
  $slow.Interval = [TimeSpan]::FromSeconds(1)
  $slow.Add_Tick({ try { Invoke-SlowTick } catch { Write-Log "tick: $_" } })
  $slow.Start()
  [System.Windows.Threading.Dispatcher]::Run()
  exit
}

# ---------------------------------------------------------------- the pin's look
function New-Brush([string]$hex) { (New-Object System.Windows.Media.BrushConverter).ConvertFromString($hex) }
$Res = [System.Windows.Markup.XamlReader]::Parse(@'
<ResourceDictionary xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">
  <LinearGradientBrush x:Key="Accent" StartPoint="0,0" EndPoint="1,1"><GradientStop Color="#8B7BFF" Offset="0"/><GradientStop Color="#38BDF8" Offset="1"/></LinearGradientBrush>
  <LinearGradientBrush x:Key="Amber" StartPoint="0,0" EndPoint="1,1"><GradientStop Color="#FFC04D" Offset="0"/><GradientStop Color="#FF7A45" Offset="1"/></LinearGradientBrush>
  <Style x:Key="Btn" TargetType="Button">
    <Setter Property="Foreground" Value="#ECEDF7"/><Setter Property="Background" Value="#1FFFFFFF"/>
    <Setter Property="FontSize" Value="12.5"/><Setter Property="FontWeight" Value="SemiBold"/>
    <Setter Property="Padding" Value="12,7"/><Setter Property="Margin" Value="0,0,6,0"/><Setter Property="Cursor" Value="Hand"/>
    <Setter Property="FocusVisualStyle" Value="{x:Null}"/>
    <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button">
      <Border x:Name="B" Background="{TemplateBinding Background}" CornerRadius="9" Padding="{TemplateBinding Padding}">
        <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/></Border>
      <ControlTemplate.Triggers>
        <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="B" Property="Opacity" Value="0.85"/></Trigger>
        <Trigger Property="IsPressed" Value="True"><Setter TargetName="B" Property="Opacity" Value="0.7"/></Trigger>
      </ControlTemplate.Triggers>
    </ControlTemplate></Setter.Value></Setter>
  </Style>
  <Style x:Key="Primary" TargetType="Button" BasedOn="{StaticResource Btn}">
    <Setter Property="Background" Value="{StaticResource Accent}"/><Setter Property="Foreground" Value="White"/>
  </Style>
  <Style x:Key="Ghost" TargetType="Button" BasedOn="{StaticResource Btn}">
    <Setter Property="Background" Value="Transparent"/><Setter Property="Foreground" Value="#9195B4"/><Setter Property="Padding" Value="8,7"/>
  </Style>
  <Style x:Key="Check" TargetType="Button">
    <Setter Property="Cursor" Value="Hand"/><Setter Property="FocusVisualStyle" Value="{x:Null}"/><Setter Property="Width" Value="18"/><Setter Property="Height" Value="18"/>
    <Setter Property="BorderBrush" Value="#5E6283"/>
    <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button">
      <Grid Background="Transparent">
        <Ellipse x:Name="E" Stroke="{TemplateBinding BorderBrush}" StrokeThickness="1.8"/>
        <Path x:Name="P" Data="M5,9.2 L7.8,12 L13,6.4" Stroke="#34D399" StrokeThickness="2" StrokeStartLineCap="Round" StrokeEndLineCap="Round" StrokeLineJoin="Round" Opacity="0"/>
      </Grid>
      <ControlTemplate.Triggers>
        <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="P" Property="Opacity" Value="1"/><Setter TargetName="E" Property="Stroke" Value="#34D399"/></Trigger>
      </ControlTemplate.Triggers>
    </ControlTemplate></Setter.Value></Setter>
  </Style>
</ResourceDictionary>
'@)
$Font = New-Object System.Windows.Media.FontFamily('Segoe UI Variable Text, Segoe UI')
$PrioColors = @{ 1 = '#FF5D7D'; 2 = '#FFB340'; 3 = '#38BDF8' }

function New-Text([string]$text, [double]$size = 13, [string]$color = '#ECEDF7', [string]$weight = 'Normal', [switch]$Wrap) {
  $tb = New-Object System.Windows.Controls.TextBlock
  $tb.Text = $text; $tb.FontSize = $size; $tb.Foreground = New-Brush $color; $tb.FontFamily = $Font
  $tb.FontWeight = [System.Windows.FontWeights]::$weight
  if ($Wrap) { $tb.TextWrapping = 'Wrap' } else { $tb.TextTrimming = 'CharacterEllipsis' }
  if (Test-Rtl $text) { $tb.FlowDirection = 'RightToLeft'; $tb.TextAlignment = 'Left' }
  $tb
}
function New-Button([string]$label, [string]$style, [scriptblock]$onClick, $tag) {
  $b = New-Object System.Windows.Controls.Button
  $b.Content = $label; $b.Style = $Res[$style]; $b.FontFamily = $Font; $b.Tag = $tag
  if ($onClick) { $b.Add_Click($onClick) }
  $b
}
function New-Card([double]$width = 300) {
  $border = New-Object System.Windows.Controls.Border
  $border.Width = $width; $border.Margin = '14'; $border.Padding = '16,14,16,14'; $border.CornerRadius = '16'
  $border.Background = New-Brush '#F5161826'; $border.BorderBrush = New-Brush '#2EFFFFFF'; $border.BorderThickness = '1'
  $shadow = New-Object System.Windows.Media.Effects.DropShadowEffect
  $shadow.BlurRadius = 24; $shadow.ShadowDepth = 6; $shadow.Opacity = 0.55; $shadow.Color = [System.Windows.Media.Colors]::Black; $shadow.Direction = 270
  $border.Effect = $shadow
  $stack = New-Object System.Windows.Controls.StackPanel
  $border.Child = $stack
  $border
}
function Add-Child($card, $el) { [void]$card.Child.Children.Add($el); $el }
function New-Row {
  $g = New-Object System.Windows.Controls.Grid
  foreach ($w in @('Auto', '*', 'Auto')) {
    $c = New-Object System.Windows.Controls.ColumnDefinition
    $c.Width = (New-Object System.Windows.GridLengthConverter).ConvertFromString($w)
    [void]$g.ColumnDefinitions.Add($c)
  }
  $g
}
function Set-Col($el, [int]$col) { [System.Windows.Controls.Grid]::SetColumn($el, $col); $el }
function New-ButtonRow {
  $p = New-Object System.Windows.Controls.WrapPanel
  $p.Margin = '0,12,0,0'
  $p
}

# Hover card: what's left today, tick them off, add, open.
function New-PeekCard {
  $card = New-Card 300
  $tasks = @(Get-TodayTasks)
  $adds = @(Get-PendingAdds)
  $head = New-Row
  $title = New-Text 'Today' 15 '#ECEDF7' 'SemiBold'
  $date = New-Text ('  ' + (Get-Date).ToString('ddd d MMM', $EnGB)) 12.5 '#9195B4'
  $date.VerticalAlignment = 'Bottom'; $date.Margin = '0,0,0,1'
  [void]$head.Children.Add((Set-Col $title 0)); [void]$head.Children.Add((Set-Col $date 1))
  $left = if ($tasks.Count) { "$($tasks.Count) left" } else { 'All clear' }
  $count = New-Text $left 12.5 ($(if (@($tasks | Where-Object overdue).Count) { '#FF5D7D' } else { '#9195B4' })) 'SemiBold'
  $count.VerticalAlignment = 'Bottom'; $count.Margin = '0,0,0,1'
  [void]$head.Children.Add((Set-Col $count 2))
  $head.Margin = '0,0,0,10'
  [void](Add-Child $card $head)

  if (-not $tasks.Count -and -not $adds.Count) {
    [void](Add-Child $card (New-Text 'Nothing left for today. Enjoy it.' 13 '#9195B4' -Wrap))
  }
  foreach ($t in ($tasks | Select-Object -First 4)) {
    $row = New-Row; $row.Margin = '0,4,0,4'
    $check = New-Button '' 'Check' { Complete-FromPin $this.Tag } $t
    if ($PrioColors.ContainsKey($t.prio)) { $check.BorderBrush = New-Brush $PrioColors[$t.prio] }
    $check.ToolTip = 'Mark done'
    $name = New-Text $t.title 13.5; $name.Margin = '10,0,8,0'; $name.VerticalAlignment = 'Center'
    $meta = if ($t.overdue) { $t.due.Substring(5).Replace('-', '/') } else { Format-Time $t.time }
    $when = New-Text $meta 12 ($(if ($t.overdue) { '#FF5D7D' } else { '#9195B4' }))
    $when.VerticalAlignment = 'Center'
    [void]$row.Children.Add((Set-Col $check 0)); [void]$row.Children.Add((Set-Col $name 1)); [void]$row.Children.Add((Set-Col $when 2))
    [void](Add-Child $card $row)
  }
  foreach ($a in ($adds | Select-Object -First 2)) {
    $row = New-Row; $row.Margin = '0,4,0,4'; $row.Opacity = 0.6
    $dot = New-Text '•' 14 '#8B7BFF'; $dot.Width = 18; $dot.TextAlignment = 'Center'
    $name = New-Text $a 13; $name.Margin = '10,0,8,0'
    $hint = New-Text 'waiting for Flow' 11.5 '#5E6283'
    $row.ToolTip = 'Added on the pin. Flow files it (dates, #project) the next time it’’s open.'
    [void]$row.Children.Add((Set-Col $dot 0)); [void]$row.Children.Add((Set-Col $name 1)); [void]$row.Children.Add((Set-Col $hint 2))
    [void](Add-Child $card $row)
  }
  if ($tasks.Count -gt 4) {
    $more = New-Text "+ $($tasks.Count - 4) more in Flow" 12 '#9195B4'; $more.Margin = '28,4,0,0'
    [void](Add-Child $card $more)
  }
  $btns = New-ButtonRow
  [void]$btns.Children.Add((New-Button '+  Add task' 'Btn' { Show-QuickAdd }))
  [void]$btns.Children.Add((New-Button 'Open Flow' 'Primary' { Hide-Card; Open-Flow }))
  [void](Add-Child $card $btns)
  $card
}
function New-ReminderCard($r) {
  $card = New-Card 300
  $top = New-Object System.Windows.Controls.StackPanel; $top.Orientation = 'Horizontal'
  $dot = New-Object System.Windows.Shapes.Ellipse; $dot.Width = 8; $dot.Height = 8; $dot.Fill = $Res['Amber']; $dot.Margin = '0,0,8,0'
  [void]$top.Children.Add($dot)
  [void]$top.Children.Add((New-Text "Reminder · $(Format-Time $r.time)" 12 '#FFB340' 'SemiBold'))
  [void](Add-Child $card $top)
  $title = New-Text $r.title 16 '#ECEDF7' 'SemiBold' -Wrap; $title.Margin = '0,8,0,0'
  [void](Add-Child $card $title)
  $more = $script:ReminderQueue.Count - 1
  if ($more -gt 0) { $m = New-Text "+ $more more" 12 '#9195B4'; $m.Margin = '0,4,0,0'; [void](Add-Child $card $m) }
  $btns = New-ButtonRow
  [void]$btns.Children.Add((New-Button 'Done' 'Primary' { Close-Reminder 'done' }))
  [void]$btns.Children.Add((New-Button 'Snooze 10 min' 'Btn' { Close-Reminder 'snooze' }))
  [void]$btns.Children.Add((New-Button 'Open' 'Ghost' { Close-Reminder 'open' }))
  [void](Add-Child $card $btns)
  $card
}
function New-WrapUpCard {
  $card = New-Card 348
  $tasks = @(Get-TodayTasks); $done = Get-DoneTodayCount
  [void](Add-Child $card (New-Text "Wrap-up · $((Get-Date).ToString('dddd', $EnGB))" 12 '#8B7BFF' 'SemiBold'))
  $line = if ($done -eq 1) { '1 task done today' } else { "$done tasks done today" }
  $big = New-Text $line 17 '#ECEDF7' 'SemiBold'; $big.Margin = '0,6,0,0'
  [void](Add-Child $card $big)
  if ($tasks.Count) {
    $names = ($tasks | Select-Object -First 3 | ForEach-Object { $_.title }) -join ', '
    if ($tasks.Count -gt 3) { $names += '…' }
    $sub = New-Text "$($tasks.Count) left: $names" 13 '#9195B4' -Wrap; $sub.Margin = '0,4,0,0'
    [void](Add-Child $card $sub)
    $btns = New-ButtonRow
    $n = $tasks.Count
    [void]$btns.Children.Add((New-Button ("Move {0} to tomorrow" -f $n) 'Primary' { Add-Op @{ op = 'rollover' }; Hide-Card; Show-Toast 'Moved to tomorrow' }))
    [void]$btns.Children.Add((New-Button 'Open Flow' 'Btn' { Hide-Card; Open-Flow }))
    [void]$btns.Children.Add((New-Button 'Later' 'Ghost' { Hide-Card }))
  } else {
    $sub = New-Text 'Nothing left for today. Nice work.' 13 '#9195B4' -Wrap; $sub.Margin = '0,4,0,0'
    [void](Add-Child $card $sub)
    $btns = New-ButtonRow
    [void]$btns.Children.Add((New-Button 'Close' 'Btn' { Hide-Card }))
  }
  [void](Add-Child $card $btns)
  $card
}
function New-ToastCard([string]$msg) {
  $card = New-Card 260
  $card.Padding = '14,10,14,10'
  [void](Add-Child $card (New-Text $msg 13 '#ECEDF7' 'SemiBold' -Wrap))
  $card
}

# The bubble itself.
$PinXaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ShowInTaskbar="False"
        ShowActivated="False" ResizeMode="NoResize" Width="84" Height="80" Title="Flow Pin">
  <Grid>
    <Grid x:Name="Bubble" Width="54" Height="54" RenderTransformOrigin="0.5,0.5" Cursor="Hand" Background="Transparent">
      <Grid.RenderTransform><TransformGroup><ScaleTransform x:Name="Scale"/><TranslateTransform x:Name="Slide"/></TransformGroup></Grid.RenderTransform>
      <Ellipse x:Name="Glow" Margin="-3" Opacity="0.55">
        <Ellipse.Effect><BlurEffect Radius="12"/></Ellipse.Effect>
      </Ellipse>
      <Ellipse x:Name="Disc"/>
      <Ellipse Stroke="#40FFFFFF" StrokeThickness="1"/>
      <Path Data="M17.5,27.5 L24.2,34 L37,20.5" Stroke="White" StrokeThickness="3.4" StrokeStartLineCap="Round" StrokeEndLineCap="Round" StrokeLineJoin="Round"/>
      <Border x:Name="Badge" HorizontalAlignment="Left" VerticalAlignment="Top" Margin="-5,-5,0,0" MinWidth="21" Height="21"
              CornerRadius="10.5" Background="#2A2D45" BorderBrush="#0B0C14" BorderThickness="2" Padding="5,0">
        <TextBlock x:Name="BadgeText" Foreground="White" FontSize="11" FontWeight="Bold" VerticalAlignment="Center" HorizontalAlignment="Center"/>
      </Border>
    </Grid>
  </Grid>
</Window>
'@

function Update-Bubble($pinWin, [bool]$alert) {
  $disc = $pinWin.FindName('Disc'); $glow = $pinWin.FindName('Glow')
  $fill = if ($alert) { $Res['Amber'] } else { $Res['Accent'] }
  $disc.Fill = $fill; $glow.Fill = $fill
  $tasks = @(Get-TodayTasks)
  $badge = $pinWin.FindName('Badge')
  $badge.Visibility = if ($State.showBadge -and $tasks.Count) { 'Visible' } else { 'Collapsed' }
  $pinWin.FindName('BadgeText').Text = [string]$tasks.Count
  $badge.Background = New-Brush ($(if (@($tasks | Where-Object overdue).Count) { '#FF5D7D' } else { '#2A2D45' }))
  # Badge sits on the side of the bubble that faces the screen.
  if ($State.side -eq 'left') { $badge.HorizontalAlignment = 'Right'; $badge.Margin = '0,-5,-5,0' } else { $badge.HorizontalAlignment = 'Left'; $badge.Margin = '-5,-5,0,0' }
}

# ---------------------------------------------------------------- snapshot mode (check the look)
function Save-Png($el, [string]$path, [double]$width) {
  $bg = New-Object System.Windows.Controls.Border
  $bg.Background = New-Brush '#0B0C14'; $bg.Padding = '6'; $bg.Child = $el
  $bg.Measure((New-Object System.Windows.Size($width, [double]::PositiveInfinity)))
  $sz = $bg.DesiredSize
  $bg.Arrange((New-Object System.Windows.Rect(0, 0, $width, $sz.Height)))
  $bg.UpdateLayout()
  $rtb = New-Object System.Windows.Media.Imaging.RenderTargetBitmap([int]($width * 2), [int]($sz.Height * 2), 192, 192, [System.Windows.Media.PixelFormats]::Pbgra32)
  $rtb.Render($bg)
  $enc = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
  $enc.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($rtb))
  $fs = [IO.File]::Create($path); try { $enc.Save($fs) } finally { $fs.Close() }
}
if ($Snapshot) {
  [void](New-Item -ItemType Directory -Force -Path $Snapshot)
  $pinWin = [System.Windows.Markup.XamlReader]::Parse($PinXaml)
  Update-Bubble $pinWin $false
  $bubble = $pinWin.Content; $pinWin.Content = $null
  Save-Png $bubble (Join-Path $Snapshot 'pin.png') 96
  $pinWin2 = [System.Windows.Markup.XamlReader]::Parse($PinXaml)
  Update-Bubble $pinWin2 $true
  $b2 = $pinWin2.Content; $pinWin2.Content = $null
  Save-Png $b2 (Join-Path $Snapshot 'pin-alert.png') 96
  Save-Png (New-PeekCard) (Join-Path $Snapshot 'peek.png') 340
  $t = @(Get-TodayTasks) | Select-Object -First 1
  $r = [pscustomobject]@{ key = 'x'; id = 'x'; due = (Get-Today); time = '17:00'; title = $(if ($t) { $t.title } else { 'Call Sara about the launch' }) }
  [void]$script:ReminderQueue.Add($r); [void]$script:ReminderQueue.Add($r)
  Save-Png (New-ReminderCard $r) (Join-Path $Snapshot 'reminder.png') 340
  Save-Png (New-WrapUpCard) (Join-Path $Snapshot 'wrapup.png') 390
  exit
}

# ---------------------------------------------------------------- windows and behaviour
$App = New-Object System.Windows.Application
$App.ShutdownMode = 'OnExplicitShutdown'
$App.Add_DispatcherUnhandledException({ Write-Log "unhandled: $($_.Exception)"; $_.Handled = $true })

$Pin = [System.Windows.Markup.XamlReader]::Parse($PinXaml)
$Bubble = $Pin.FindName('Bubble'); $Slide = $Pin.FindName('Slide'); $Scale = $Pin.FindName('Scale')

$CardXaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ShowInTaskbar="False"
        ShowActivated="False" ResizeMode="NoResize" SizeToContent="WidthAndHeight" Title="Flow"/>
'@
$Card = [System.Windows.Markup.XamlReader]::Parse($CardXaml)
$script:CardMode = ''   # '', 'peek', 'reminder', 'wrap', 'toast'

$QaWin = [System.Windows.Markup.XamlReader]::Parse(@'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ShowInTaskbar="False"
        ResizeMode="NoResize" SizeToContent="Height" Width="420" Title="Flow quick add">
  <Border Margin="14" Padding="14,12" CornerRadius="16" Background="#F5161826" BorderBrush="#3D8B7BFF" BorderThickness="1">
    <Border.Effect><DropShadowEffect BlurRadius="26" ShadowDepth="6" Opacity="0.6" Direction="270"/></Border.Effect>
    <StackPanel>
      <Grid>
        <TextBlock x:Name="Ph" Text="Add a task… try “Call Sara tomorrow 5pm #work”" Foreground="#5E6283" FontSize="15" Margin="2,0,0,0" IsHitTestVisible="False" VerticalAlignment="Center"/>
        <TextBox x:Name="Box" Background="Transparent" BorderThickness="0" Foreground="#ECEDF7" CaretBrush="#8B7BFF" FontSize="15" Padding="0" SelectionBrush="#8B7BFF"/>
      </Grid>
      <TextBlock x:Name="Hint" Margin="2,9,0,0" FontSize="11.5" Foreground="#9195B4" Text="Enter to add  ·  Esc to close  ·  dates, times, #projects and !1 work here too"/>
    </StackPanel>
  </Border>
</Window>
'@)
$QaBox = $QaWin.FindName('Box'); $QaHint = $QaWin.FindName('Hint'); $QaPh = $QaWin.FindName('Ph')
foreach ($el in @($QaBox, $QaHint, $QaPh)) { $el.FontFamily = $Font }

# ---- geometry
function Get-Scale { $src = [System.Windows.PresentationSource]::FromVisual($Pin); if ($src) { $src.CompositionTarget.TransformToDevice.M11 } else { 1.0 } }
function Get-WorkArea {
  $s = Get-Scale
  $cx = [int](($Pin.Left + 42) * $s); $cy = [int](($Pin.Top + 40) * $s)
  $wa = [System.Windows.Forms.Screen]::FromPoint((New-Object System.Drawing.Point($cx, $cy))).WorkingArea
  New-Object System.Windows.Rect(($wa.Left / $s), ($wa.Top / $s), ($wa.Width / $s), ($wa.Height / $s))
}
function Get-PrimaryWorkArea { [System.Windows.SystemParameters]::WorkArea }
$TuckBy = 37
function Set-PinPosition([System.Windows.Rect]$wa, [bool]$animate) {
  $left = if ($State.side -eq 'left') { $wa.Left - 5 } else { $wa.Right - 79 }
  $y = [Math]::Max(0.0, [Math]::Min(1.0, [double]$State.y))
  $Pin.Top = $wa.Top + 8 + $y * ($wa.Height - 96)
  if ($animate) {
    $a = New-Object System.Windows.Media.Animation.DoubleAnimation($left, [TimeSpan]::FromMilliseconds(220))
    $a.EasingFunction = New-Object System.Windows.Media.Animation.CubicEase
    $a.FillBehavior = 'Stop'
    $a.Add_Completed({ $Pin.Left = $script:PinTargetLeft })
    $script:PinTargetLeft = $left
    $Pin.BeginAnimation([System.Windows.Window]::LeftProperty, $a)
  } else { $Pin.Left = $left }
}
function Set-Tucked([bool]$tucked) {
  $x = 0
  if ($tucked) { $x = if ($State.side -eq 'left') { -$TuckBy } else { $TuckBy } }
  $a = New-Object System.Windows.Media.Animation.DoubleAnimation($x, [TimeSpan]::FromMilliseconds(200))
  $a.EasingFunction = New-Object System.Windows.Media.Animation.CubicEase
  $Slide.BeginAnimation([System.Windows.Media.TranslateTransform]::XProperty, $a)
  $o = New-Object System.Windows.Media.Animation.DoubleAnimation($(if ($tucked) { 0.78 } else { 1.0 }), [TimeSpan]::FromMilliseconds(200))
  $Bubble.BeginAnimation([System.Windows.UIElement]::OpacityProperty, $o)
}
function Set-Pulse([bool]$on) {
  if ($on) {
    $a = New-Object System.Windows.Media.Animation.DoubleAnimation(1.0, 1.12, [TimeSpan]::FromMilliseconds(650))
    $a.AutoReverse = $true; $a.RepeatBehavior = [System.Windows.Media.Animation.RepeatBehavior]::Forever
    $a.EasingFunction = New-Object System.Windows.Media.Animation.SineEase
    $Scale.BeginAnimation([System.Windows.Media.ScaleTransform]::ScaleXProperty, $a)
    $Scale.BeginAnimation([System.Windows.Media.ScaleTransform]::ScaleYProperty, $a)
  } else {
    $Scale.BeginAnimation([System.Windows.Media.ScaleTransform]::ScaleXProperty, $null)
    $Scale.BeginAnimation([System.Windows.Media.ScaleTransform]::ScaleYProperty, $null)
  }
}
# Put a card beside the pin, on the screen side.
function Set-NextToPin($win, [double]$width, [double]$height) {
  $wa = Get-WorkArea
  $center = $Pin.Top + 40
  $top = [Math]::Max($wa.Top + 4, [Math]::Min($wa.Bottom - $height - 4, $center - $height / 2))
  $left = if ($State.side -eq 'left') { $Pin.Left + 42 + 27 - 4 } else { $Pin.Left + 42 - 27 + 4 - $width }
  $win.Left = $left; $win.Top = $top
}
function Show-Card([string]$mode, $content) {
  $script:CardMode = $mode
  $Card.Content = $content
  $content.Measure((New-Object System.Windows.Size([double]::PositiveInfinity, [double]::PositiveInfinity)))
  $sz = $content.DesiredSize
  Set-NextToPin $Card $sz.Width $sz.Height
  if (-not $Card.IsVisible) {
    $Card.Opacity = 0
    $Card.Show()
    [FlowNative]::NoActivate((New-Object System.Windows.Interop.WindowInteropHelper($Card)).Handle)
  }
  $Card.BeginAnimation([System.Windows.Window]::OpacityProperty, (New-Object System.Windows.Media.Animation.DoubleAnimation(1.0, [TimeSpan]::FromMilliseconds(140))))
  Set-Tucked $false
}
function Hide-Card {
  $script:CardMode = ''
  $Card.BeginAnimation([System.Windows.Window]::OpacityProperty, $null)
  $Card.Hide()
  Set-Pulse $false
  Update-Bubble $Pin $false
  if (-not $Bubble.IsMouseOver) { Set-Tucked $true }
  if ($script:ReminderQueue.Count) { Show-NextReminder }
}
$script:ToastTimer = New-Object System.Windows.Threading.DispatcherTimer
$script:ToastTimer.Interval = [TimeSpan]::FromSeconds(2.2)
$script:ToastTimer.Add_Tick({ $script:ToastTimer.Stop(); if ($script:CardMode -eq 'toast') { Hide-Card } })
function Show-Toast([string]$msg) {
  if ($script:CardMode -eq 'reminder' -or $script:CardMode -eq 'wrap') { return }
  Show-Card 'toast' (New-ToastCard $msg)
  $script:ToastTimer.Stop(); $script:ToastTimer.Start()
}

# ---- actions
function Complete-FromPin($t) {
  Add-Op @{ op = 'complete'; id = $t.id; due = $t.due }
  if ($script:CardMode -eq 'peek') { Show-Card 'peek' (New-PeekCard) }
}
function Update-Pin {
  Update-Bubble $Pin ($script:CardMode -eq 'reminder')
  if ($script:CardMode -eq 'peek') { Show-Card 'peek' (New-PeekCard) }
}
function Show-NextReminder {
  if (-not $script:ReminderQueue.Count -or $script:CardMode -eq 'reminder' -or $script:CardMode -eq 'wrap') { return }
  if ($Pin.Visibility -ne 'Visible') { $Pin.Show() }
  Show-Card 'reminder' (New-ReminderCard $script:ReminderQueue[0])
  Update-Bubble $Pin $true
  Set-Pulse $true
  [System.Media.SystemSounds]::Asterisk.Play()
}
function Close-Reminder([string]$how) {
  if (-not $script:ReminderQueue.Count) { return Hide-Card }
  $r = $script:ReminderQueue[0]
  $script:ReminderQueue.RemoveAt(0)
  switch ($how) {
    'done' { Add-Op @{ op = 'complete'; id = $r.id; due = $r.due } }
    'snooze' { $State.fired.Remove($r.key); $State.snoozed[$r.key] = (Get-NowMs) + 10 * 60000; $script:StateDirty = $true }
    'open' { Add-Op @{ op = 'show'; id = $r.id }; Open-Flow }
  }
  $script:CardMode = ''
  Hide-Card
}
function Show-WrapUp {
  if ($script:CardMode -eq 'reminder') { return }
  if ($Pin.Visibility -ne 'Visible') { $Pin.Show() }
  Show-Card 'wrap' (New-WrapUpCard)
}
function Show-QuickAdd {
  if ($script:CardMode -eq 'peek') { Hide-Card }
  $QaBox.Text = ''; $QaPh.Visibility = 'Visible'
  $QaHint.Text = 'Enter to add  ·  Esc to close  ·  dates, times, #projects and !1 work here too'
  $QaHint.Foreground = New-Brush '#9195B4'
  $QaWin.Measure((New-Object System.Windows.Size(420, [double]::PositiveInfinity)))
  if ($Pin.Visibility -eq 'Visible') { Set-NextToPin $QaWin 420 $QaWin.DesiredSize.Height }
  else { $wa = Get-PrimaryWorkArea; $QaWin.Left = $wa.Left + ($wa.Width - 420) / 2; $QaWin.Top = $wa.Top + $wa.Height * 0.28 }
  $script:QaClosing = $false
  $QaWin.Show()
  [void]$QaWin.Activate()
  [void]$QaBox.Focus()
}
function Close-QuickAdd { $script:QaClosing = $true; $QaWin.Hide(); if (-not $Bubble.IsMouseOver -and -not $script:CardMode) { Set-Tucked $true } }
$QaCloseTimer = New-Object System.Windows.Threading.DispatcherTimer
$QaCloseTimer.Add_Tick({ $QaCloseTimer.Stop(); Close-QuickAdd })
$QaBox.Add_TextChanged({
  $QaPh.Visibility = if ($QaBox.Text) { 'Collapsed' } else { 'Visible' }
  $QaBox.FlowDirection = if (Test-Rtl $QaBox.Text) { 'RightToLeft' } else { 'LeftToRight' }
})
$QaBox.Add_PreviewKeyDown({
  if ($_.Key -eq 'Escape') { $_.Handled = $true; Close-QuickAdd }
  elseif ($_.Key -eq 'Return') {
    $_.Handled = $true
    $text = $QaBox.Text.Trim()
    if (-not $text) { return }
    Add-Op @{ op = 'add'; text = $text }
    $QaBox.Text = ''
    $QaHint.Foreground = New-Brush '#34D399'
    if (Test-AppConnected) { $QaHint.Text = 'Added to Flow'; $QaCloseTimer.Interval = [TimeSpan]::FromMilliseconds(700) }
    else { $QaHint.Text = 'Saved. Flow files it (date, #project) the next time it’’s open.'; $QaCloseTimer.Interval = [TimeSpan]::FromMilliseconds(2000) }
    $QaCloseTimer.Start()
  }
})
$QaWin.Add_Deactivated({ if (-not $script:QaClosing) { Close-QuickAdd } })

# ---- hover, click, drag
$script:Hover = $false
$PeekTimer = New-Object System.Windows.Threading.DispatcherTimer
$PeekTimer.Interval = [TimeSpan]::FromMilliseconds(400)
$PeekTimer.Add_Tick({ $PeekTimer.Stop(); if ($script:Hover -and -not $script:Dragging -and -not $script:CardMode -and -not $QaWin.IsVisible) { Show-Card 'peek' (New-PeekCard) } })
$LeaveTimer = New-Object System.Windows.Threading.DispatcherTimer
$LeaveTimer.Interval = [TimeSpan]::FromMilliseconds(320)
$LeaveTimer.Add_Tick({
  $LeaveTimer.Stop()
  if ($Bubble.IsMouseOver -or $Card.IsMouseOver) { return }
  $script:Hover = $false
  if ($script:CardMode -eq 'peek') { Hide-Card }
  elseif (-not $script:CardMode -and -not $QaWin.IsVisible) { Set-Tucked $true }
})
$Bubble.Add_MouseEnter({
  $script:Hover = $true
  $script:FgAtHover = [FlowNative]::GetForegroundWindow()
  $LeaveTimer.Stop()
  Set-Tucked $false
  $PeekTimer.Stop(); $PeekTimer.Start()
})
$Bubble.Add_MouseLeave({ $PeekTimer.Stop(); $LeaveTimer.Stop(); $LeaveTimer.Start() })
$Card.Add_MouseEnter({ $LeaveTimer.Stop() })
$Card.Add_MouseLeave({ if ($script:CardMode -eq 'peek') { $LeaveTimer.Stop(); $LeaveTimer.Start() } })

$script:Dragging = $false
$Bubble.Add_MouseLeftButtonDown({
  $script:Down = [System.Windows.Forms.Cursor]::Position
  $script:DownLeft = $Pin.Left; $script:DownTop = $Pin.Top
  $script:Dragging = $false
  [void]$Bubble.CaptureMouse()
  $_.Handled = $true
})
$Bubble.Add_MouseMove({
  if (-not $Bubble.IsMouseCaptured) { return }
  $p = [System.Windows.Forms.Cursor]::Position; $s = Get-Scale
  $dx = ($p.X - $script:Down.X) / $s; $dy = ($p.Y - $script:Down.Y) / $s
  if (-not $script:Dragging -and [Math]::Sqrt($dx * $dx + $dy * $dy) -gt 5) {
    $script:Dragging = $true
    if ($script:CardMode -eq 'peek' -or $script:CardMode -eq 'toast') { Hide-Card }
    $Pin.BeginAnimation([System.Windows.Window]::LeftProperty, $null)
  }
  if ($script:Dragging) { $Pin.Left = $script:DownLeft + $dx; $Pin.Top = $script:DownTop + $dy }
})
$Bubble.Add_MouseLeftButtonUp({
  if (-not $Bubble.IsMouseCaptured) { return }
  $Bubble.ReleaseMouseCapture()
  if ($script:Dragging) {
    $script:Dragging = $false
    # Snap to the nearest side and remember the spot.
    $wa = Get-WorkArea
    $State.side = if (($Pin.Left + 42) -lt ($wa.Left + $wa.Width / 2)) { 'left' } else { 'right' }
    $State.y = [Math]::Max(0.0, [Math]::Min(1.0, ($Pin.Top - $wa.Top - 8) / [Math]::Max(1.0, $wa.Height - 96)))
    $script:StateDirty = $true
    Set-PinPosition $wa $true
    Update-Bubble $Pin ($script:CardMode -eq 'reminder')
    return
  }
  # A click: show Flow, or hide it if it was already in front.
  if ($script:CardMode -eq 'peek') { Hide-Card }
  $fg = [FlowNative]::GetForegroundWindow()
  if ($fg -eq [IntPtr]::Zero) { $fg = $script:FgAtHover }
  Open-Flow $true $fg
})

# ---- right-click menu
$StartupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Flow Pin.lnk'
function Set-StartWithWindows([bool]$on) {
  if ($on) {
    $sh = New-Object -ComObject WScript.Shell
    $lnk = $sh.CreateShortcut($StartupLnk)
    $lnk.TargetPath = Join-Path $PSHOME 'powershell.exe'
    $lnk.Arguments = "-NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`" -NoBrowser"
    $lnk.WorkingDirectory = $PSScriptRoot
    $lnk.WindowStyle = 7
    $lnk.Description = 'Flow Pin'
    $lnk.Save()
  } elseif (Test-Path $StartupLnk) { Remove-Item $StartupLnk -Force }
}
$HideTimer = New-Object System.Windows.Threading.DispatcherTimer
$HideTimer.Interval = [TimeSpan]::FromHours(1)
$HideTimer.Add_Tick({ $HideTimer.Stop(); $Pin.Show() })
function Stop-Pin {
  try { Save-State } catch {}
  try { [void][FlowNative]::UnregisterHotKey($script:HotkeyWin.Handle, 1) } catch {}
  try { $Listener.Stop() } catch {}
  $App.Shutdown()
}

$Menu = New-Object System.Windows.Controls.ContextMenu
function Add-MenuItem([string]$header, [scriptblock]$onClick, [string]$gesture = '', [switch]$Checkable) {
  $mi = New-Object System.Windows.Controls.MenuItem
  $mi.Header = $header; $mi.InputGestureText = $gesture; $mi.IsCheckable = [bool]$Checkable
  $mi.Add_Click($onClick)
  [void]$Menu.Items.Add($mi)
  $mi
}
[void](Add-MenuItem 'Open Flow' { Open-Flow })
$MiQuick = Add-MenuItem 'Quick add' { Show-QuickAdd }
[void]$Menu.Items.Add((New-Object System.Windows.Controls.Separator))
[void](Add-MenuItem 'Hide for 1 hour' { Hide-Card; $Pin.Hide(); $HideTimer.Stop(); $HideTimer.Start() })
$MiBadge = Add-MenuItem 'Show badge' { $State.showBadge = $MiBadge.IsChecked; $script:StateDirty = $true; Update-Bubble $Pin $false } -Checkable
$MiStartup = Add-MenuItem 'Start with Windows' {
  try { Set-StartWithWindows $MiStartup.IsChecked } catch { Write-Log "startup shortcut: $_"; $MiStartup.IsChecked = (Test-Path $StartupLnk) }
} -Checkable
[void]$Menu.Items.Add((New-Object System.Windows.Controls.Separator))
[void](Add-MenuItem 'Quit Flow Pin' { Stop-Pin })
$Menu.Add_Opened({ $MiBadge.IsChecked = [bool]$State.showBadge; $MiStartup.IsChecked = (Test-Path $StartupLnk); Hide-Card })
$Bubble.ContextMenu = $Menu

# ---- start
try { Start-Server } catch {
  [void][System.Windows.MessageBox]::Show("Flow Pin couldn't start its local server on port $Port.`n`n$($_.Exception.Message)", 'Flow Pin')
  exit 1
}
Write-Log "pin on $Url"

$Pin.Add_SourceInitialized({ [FlowNative]::NoActivate((New-Object System.Windows.Interop.WindowInteropHelper($Pin)).Handle) })
$Pin.Left = -200; $Pin.Top = -200
$Pin.Show()
Set-PinPosition (Get-PrimaryWorkArea) $false
$wa = Get-WorkArea; Set-PinPosition $wa $false
$Slide.X = if ($State.side -eq 'left') { -$TuckBy } else { $TuckBy }
$Bubble.Opacity = 0.78
Update-Bubble $Pin $false

$script:HotkeyWin = New-Object FlowHotkeyWindow
# Quick-add shortcut: Ctrl+Alt+Space, or the first of these that no other app has taken (no auto-repeat).
$Hotkeys = @(
  @{ name = 'Ctrl+Alt+Space'; mods = 0x3; vk = 0x20 },
  @{ name = 'Ctrl+Alt+N'; mods = 0x3; vk = 0x4E },
  @{ name = 'Ctrl+Shift+Space'; mods = 0x6; vk = 0x20 })
$script:HotkeyName = ''
foreach ($hk in $Hotkeys) {
  if ([FlowNative]::RegisterHotKey($script:HotkeyWin.Handle, 1, ($hk.mods -bor 0x4000), $hk.vk)) { $script:HotkeyName = $hk.name; break }
}
if ($script:HotkeyName) { $MiQuick.InputGestureText = $script:HotkeyName; Write-Log "quick add shortcut: $($script:HotkeyName)" }
else { Write-Log 'all quick-add shortcuts are taken by other apps; use the pin menu for quick add.' }

$Fast = New-Object System.Windows.Threading.DispatcherTimer
$Fast.Interval = [TimeSpan]::FromMilliseconds(25)
$Fast.Add_Tick({
  Invoke-HttpPoll
  if ([FlowNative]::HotkeyHit) { [FlowNative]::HotkeyHit = $false; if ($QaWin.IsVisible) { Close-QuickAdd } else { Show-QuickAdd } }
  if ($ShowEvent.WaitOne(0)) { Open-Flow }
})
$Fast.Start()
$Slow = New-Object System.Windows.Threading.DispatcherTimer
$Slow.Interval = [TimeSpan]::FromSeconds(1)
$script:TickN = 0
$Slow.Add_Tick({
  try {
    Invoke-SlowTick
    $script:TickN++
    if ($script:TickN % 30 -eq 0) { Update-Bubble $Pin ($script:CardMode -eq 'reminder') }   # day change, overdue colour
  } catch { Write-Log "tick: $_" }
})
$Slow.Start()

if (-not $NoBrowser) { Open-Flow }
[void]$App.Run()
