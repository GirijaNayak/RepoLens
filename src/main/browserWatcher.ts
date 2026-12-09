import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { EventEmitter } from 'events'
import { promisify } from 'util'
import {
  extractGitHubRepoFromBrowserUrl,
  parseGitHubRepoFromWindowTitle,
  type ParsedRepoRef
} from '../shared/types'

const execFileAsync = promisify(execFile)

export type BrowserWatcherEvent =
  | {
      type: 'github_repo'
      url: string
      owner: string
      repo: string
      browser: string
    }
  | { type: 'non_github' }
  | { type: 'self_focus' }

const WINDOWS_SUPPORTED_BROWSERS = [
  'chrome',
  'msedge',
  'brave',
  'firefox',
  'opera',
  'vivaldi',
  'arc'
]

const MAC_SUPPORTED_BROWSERS = new Set([
  'Google Chrome',
  'Microsoft Edge',
  'Brave Browser',
  'Arc',
  'Safari',
  'Firefox'
])

const MAX_RESTARTS = 3
const WINDOWS_POLL_MS = 400
const MAC_POLL_MS = 800

function buildWindowsWatcherScript(selfPid: number): string {
  const browserSetItems = WINDOWS_SUPPORTED_BROWSERS.map((b) => `"${b}"`).join(', ')
  return `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase

$cs = @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Automation;

public static class RepoLensNativeWatcher {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern int GetWindowTextLength(IntPtr hWnd);

    private static readonly HashSet<string> SupportedBrowsers = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
        ${browserSetItems}
    };

    public static string GetTitle(IntPtr hwnd) {
        int len = GetWindowTextLength(hwnd);
        if (len <= 0) return "";
        StringBuilder sb = new StringBuilder(len + 1);
        GetWindowText(hwnd, sb, sb.Capacity);
        return sb.ToString();
    }

    public static bool IsSupportedBrowser(string procName) {
        return !string.IsNullOrEmpty(procName) && SupportedBrowsers.Contains(procName);
    }

    public static string FindGitHubAddressBarUrl(IntPtr hwnd) {
        try {
            AutomationElement root = AutomationElement.FromHandle(hwnd);
            if (root == null) return "";

            Condition editCond = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit);
            AutomationElementCollection edits = root.FindAll(TreeScope.Descendants, editCond);
            if (edits == null) return "";

            int limit = Math.Min(edits.Count, 40);
            for (int i = 0; i < limit; i++) {
                AutomationElement el = edits[i];
                if (el == null) continue;
                object patternObj;
                if (el.TryGetCurrentPattern(ValuePattern.Pattern, out patternObj)) {
                    ValuePattern vp = patternObj as ValuePattern;
                    if (vp == null) continue;
                    string val = vp.Current.Value;
                    if (string.IsNullOrWhiteSpace(val)) continue;
                    string trimmed = val.Trim();
                    if (trimmed.IndexOf("github.com/", StringComparison.OrdinalIgnoreCase) >= 0) {
                        if (!trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
                            !trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) {
                            return "https://" + trimmed;
                        }
                        return trimmed;
                    }
                }
            }
        } catch {
            // Browser window closed or UIA tree temporarily unavailable
        }
        return "";
    }
}
"@

Add-Type -TypeDefinition $cs -ReferencedAssemblies @('UIAutomationClient', 'UIAutomationTypes', 'WindowsBase')

$selfPid = ${selfPid}
$lastHwnd = [IntPtr]::Zero
$lastTitle = $null

while ($true) {
    try {
        $hwnd = [RepoLensNativeWatcher]::GetForegroundWindow()
        if ($hwnd -ne [IntPtr]::Zero) {
            $title = [RepoLensNativeWatcher]::GetTitle($hwnd)

            if ($hwnd -ne $lastHwnd -or $title -ne $lastTitle) {
                $lastHwnd = $hwnd
                $lastTitle = $title

                [uint32]$fgPid = 0
                [void][RepoLensNativeWatcher]::GetWindowThreadProcessId($hwnd, [ref]$fgPid)

                if ([int]$fgPid -eq $selfPid) {
                    [Console]::Out.WriteLine('{"type":"self_focus"}')
                    [Console]::Out.Flush()
                } else {
                    $procName = ""
                    try {
                        $procName = (Get-Process -Id $fgPid -ErrorAction Stop).ProcessName
                    } catch {
                        $procName = ""
                    }

                    if ([RepoLensNativeWatcher]::IsSupportedBrowser($procName)) {
                        $url = [RepoLensNativeWatcher]::FindGitHubAddressBarUrl($hwnd)
                        if (-not [string]::IsNullOrEmpty($url)) {
                            $payload = @{
                                type = "github_repo"
                                url = $url
                                owner = ""
                                repo = ""
                                browser = $procName.ToLowerInvariant()
                                title = $title
                            } | ConvertTo-Json -Compress
                            [Console]::Out.WriteLine($payload)
                            [Console]::Out.Flush()
                        } elseif ($title -match 'GitHub' -or $title -match '·') {
                            $payload = @{
                                type = "github_repo"
                                url = ""
                                owner = ""
                                repo = ""
                                browser = $procName.ToLowerInvariant()
                                title = $title
                            } | ConvertTo-Json -Compress
                            [Console]::Out.WriteLine($payload)
                            [Console]::Out.Flush()
                        } else {
                            [Console]::Out.WriteLine('{"type":"non_github"}')
                            [Console]::Out.Flush()
                        }
                    } else {
                        [Console]::Out.WriteLine('{"type":"non_github"}')
                        [Console]::Out.Flush()
                    }
                }
            }
        }
    } catch {
        // Ignore transient foreground inspection exceptions
    }
    Start-Sleep -Milliseconds ${WINDOWS_POLL_MS}
}
`
}

interface RawWatcherMessage {
  type?: string
  url?: string
  browser?: string
  title?: string
}

export class BrowserWatcher extends EventEmitter {
  private winChild: ChildProcessWithoutNullStreams | null = null
  private macTimer: NodeJS.Timeout | null = null
  private macBusy = false
  private running = false
  private restartCount = 0
  private stdoutBuffer = ''
  private lastEmittedSignature = ''

  start(): void {
    if (this.running) return
    this.running = true
    this.restartCount = 0

    if (process.platform === 'win32') {
      this.spawnWindowsWatcher()
    } else if (process.platform === 'darwin') {
      this.startMacWatcher()
    }
  }

  stop(): void {
    this.running = false
    this.stdoutBuffer = ''

    if (this.macTimer) {
      clearInterval(this.macTimer)
      this.macTimer = null
    }

    if (this.winChild) {
      const child = this.winChild
      this.winChild = null
      child.removeAllListeners()
      try {
        child.kill()
      } catch {
        // Ignore if already exited
      }
    }
  }

  private emitResolved(event: BrowserWatcherEvent): void {
    const signature =
      event.type === 'github_repo'
        ? `github_repo:${event.owner}/${event.repo}:${event.browser}`
        : event.type

    if (signature === this.lastEmittedSignature) {
      return
    }
    this.lastEmittedSignature = signature
    this.emit('change', event)
  }

  private handleRawLine(line: string): void {
    const trimmed = line.trim()
    if (!trimmed) return

    let parsed: RawWatcherMessage
    try {
      parsed = JSON.parse(trimmed) as RawWatcherMessage
    } catch {
      return
    }

    if (parsed.type === 'self_focus') {
      this.emitResolved({ type: 'self_focus' })
      return
    }

    if (parsed.type === 'non_github') {
      this.emitResolved({ type: 'non_github' })
      return
    }

    if (parsed.type === 'github_repo') {
      const browser = parsed.browser || 'browser'
      let repoRef: ParsedRepoRef | null = null

      if (parsed.url) {
        repoRef = extractGitHubRepoFromBrowserUrl(parsed.url)
      }
      if (!repoRef && parsed.title) {
        repoRef = parseGitHubRepoFromWindowTitle(parsed.title)
      }

      if (repoRef) {
        this.emitResolved({
          type: 'github_repo',
          url: repoRef.normalizedUrl,
          owner: repoRef.owner,
          repo: repoRef.repo,
          browser
        })
      } else {
        this.emitResolved({ type: 'non_github' })
      }
    }
  }

  private spawnWindowsWatcher(): void {
    if (!this.running) return

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', '-'],
      {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe']
      }
    )

    this.winChild = child
    this.stdoutBuffer = ''

    child.stdout.on('data', (chunk: Buffer) => {
      this.stdoutBuffer += chunk.toString('utf8')
      let newlineIdx = this.stdoutBuffer.indexOf('\n')
      while (newlineIdx !== -1) {
        const line = this.stdoutBuffer.slice(0, newlineIdx)
        this.stdoutBuffer = this.stdoutBuffer.slice(newlineIdx + 1)
        this.handleRawLine(line)
        newlineIdx = this.stdoutBuffer.indexOf('\n')
      }
    })

    child.stderr.on('data', () => {
      // Suppress transient PowerShell stderr noise; exit handler manages restarts
    })

    child.on('exit', () => {
      if (this.winChild === child) {
        this.winChild = null
      }
      if (this.running && this.restartCount < MAX_RESTARTS) {
        this.restartCount += 1
        setTimeout(() => {
          this.spawnWindowsWatcher()
        }, 750)
      }
    })

    const script = buildWindowsWatcherScript(process.pid)
    child.stdin.write(script)
    child.stdin.end()
  }

  private startMacWatcher(): void {
    const script = `
tell application "System Events"
  set frontApp to first application process whose frontmost is true
  set appName to name of frontApp
  set winTitle to ""
  try
    set winTitle to name of front window of frontApp
  end try
end tell
set tabUrl to ""
if appName is "Google Chrome" then
  tell application "Google Chrome" to if (count of windows) > 0 then set tabUrl to URL of active tab of front window
else if appName is "Microsoft Edge" then
  tell application "Microsoft Edge" to if (count of windows) > 0 then set tabUrl to URL of active tab of front window
else if appName is "Brave Browser" then
  tell application "Brave Browser" to if (count of windows) > 0 then set tabUrl to URL of active tab of front window
else if appName is "Arc" then
  tell application "Arc" to if (count of windows) > 0 then set tabUrl to URL of active tab of front window
else if appName is "Safari" then
  tell application "Safari" to if (count of windows) > 0 then set tabUrl to URL of current tab of front window
end if
return appName & "\t" & tabUrl & "\t" & winTitle
`

    this.macTimer = setInterval(() => {
      if (!this.running || this.macBusy) return
      this.macBusy = true
      void execFileAsync('osascript', ['-e', script])
        .then(({ stdout }) => {
          const [appName = '', tabUrl = '', winTitle = ''] = stdout.trim().split('\t')
          if (appName === 'RepoLens' || appName === 'Electron') {
            this.emitResolved({ type: 'self_focus' })
            return
          }
          if (!MAC_SUPPORTED_BROWSERS.has(appName)) {
            this.emitResolved({ type: 'non_github' })
            return
          }
          const repoRef =
            (tabUrl ? extractGitHubRepoFromBrowserUrl(tabUrl) : null) ??
            (winTitle ? parseGitHubRepoFromWindowTitle(winTitle) : null)

          if (repoRef) {
            this.emitResolved({
              type: 'github_repo',
              url: repoRef.normalizedUrl,
              owner: repoRef.owner,
              repo: repoRef.repo,
              browser: appName
            })
          } else {
            this.emitResolved({ type: 'non_github' })
          }
        })
        .catch(() => {
          // Ignore transient AppleScript permission/focus errors
        })
        .finally(() => {
          this.macBusy = false
        })
    }, MAC_POLL_MS)
  }
}
