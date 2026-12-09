import { app } from 'electron'
import { execFile, spawn, type ChildProcess } from 'child_process'
import { EventEmitter } from 'events'
import { unlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { promisify } from 'util'
import {
  createRepoContext,
  extractGitHubContextFromUrl,
  parseGitHubRepoFromWindowTitle,
  type GitHubPageContext
} from '../shared/types'

const execFileAsync = promisify(execFile)

export type BrowserWatcherEvent =
  | {
      type: 'github_repo'
      url: string
      owner: string
      repo: string
      browser: string
      context: GitHubPageContext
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
const WINDOWS_BROWSER_RECHECK_MS = 1500
const MAC_POLL_MS = 800

export function buildWindowsWatcherScript(selfPid: number): string {
  const browserSetItems = WINDOWS_SUPPORTED_BROWSERS.map((b) => `"${b}"`).join(', ')
  return `$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase

$cs = @'
using System;
using System.Collections.Generic;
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

    private static string NormalizeGitHubCandidate(string raw) {
        if (string.IsNullOrWhiteSpace(raw)) return "";
        string trimmed = raw.Trim();
        if (trimmed.IndexOf("github.com/", StringComparison.OrdinalIgnoreCase) < 0) return "";
        if (!trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
            !trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) {
            return "https://" + trimmed;
        }
        return trimmed;
    }

    private static string ReadElementValue(AutomationElement el) {
        if (el == null) return "";
        try {
            object valProp = el.GetCurrentPropertyValue(ValuePattern.ValueProperty, true);
            if (valProp != null && valProp != AutomationElement.NotSupported) {
                string str = valProp as string;
                if (!string.IsNullOrWhiteSpace(str)) return str;
            }
        } catch {
            // Fall back to pattern lookup
        }
        try {
            object patternObj;
            if (el.TryGetCurrentPattern(ValuePattern.Pattern, out patternObj)) {
                ValuePattern vp = patternObj as ValuePattern;
                if (vp != null) return vp.Current.Value ?? "";
            }
        } catch {
            // Ignore stale or unsupported element
        }
        return "";
    }

    public static string FindGitHubAddressBarUrl(IntPtr hwnd) {
        AutomationElement root = null;
        try {
            root = AutomationElement.FromHandle(hwnd);
        } catch {
            return "";
        }
        if (root == null) return "";

        // 1. Address bar lookup (ControlType.Edit with ValuePattern containing github.com/)
        try {
            Condition editCond = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit);
            AutomationElementCollection edits = root.FindAll(TreeScope.Descendants, editCond);
            if (edits != null) {
                int limit = Math.Min(edits.Count, 100);
                for (int i = 0; i < limit; i++) {
                    string val = ReadElementValue(edits[i]);
                    string normalized = NormalizeGitHubCandidate(val);
                    if (!string.IsNullOrEmpty(normalized)) {
                        return normalized;
                    }
                }
            }
        } catch {
            // Ignore transient UIA Edit scan failure
        }

        // 2. Chromium Document root fallback (ControlType.Document ValuePattern)
        try {
            Condition docCond = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document);
            AutomationElementCollection docs = root.FindAll(TreeScope.Descendants, docCond);
            if (docs != null) {
                int docLimit = Math.Min(docs.Count, 10);
                for (int i = 0; i < docLimit; i++) {
                    string docVal = ReadElementValue(docs[i]);
                    string normalized = NormalizeGitHubCandidate(docVal);
                    if (!string.IsNullOrEmpty(normalized)) {
                        return normalized;
                    }
                }
            }
        } catch {
            // Ignore transient UIA Document scan failure
        }

        return "";
    }
}
'@

Add-Type -TypeDefinition $cs -ReferencedAssemblies @('UIAutomationClient', 'UIAutomationTypes', 'WindowsBase')

$selfPid = ${selfPid}
$lastHwnd = [IntPtr]::Zero
$lastTitle = $null
$lastCheckUtc = [DateTime]::MinValue
$lastIsBrowser = $false
$lastEmittedJson = $null

while ($true) {
    try {
        $hwnd = [RepoLensNativeWatcher]::GetForegroundWindow()
        if ($hwnd -ne [IntPtr]::Zero) {
            $title = [RepoLensNativeWatcher]::GetTitle($hwnd)
            $nowUtc = [DateTime]::UtcNow
            $elapsedMs = ($nowUtc - $lastCheckUtc).TotalMilliseconds

            $changedWindowOrTitle = ($hwnd -ne $lastHwnd) -or ($title -ne $lastTitle)
            $periodicBrowserRecheck = $lastIsBrowser -and ($elapsedMs -ge ${WINDOWS_BROWSER_RECHECK_MS})

            if ($changedWindowOrTitle -or $periodicBrowserRecheck) {
                $lastHwnd = $hwnd
                $lastTitle = $title
                $lastCheckUtc = $nowUtc

                [uint32]$fgPid = 0
                [void][RepoLensNativeWatcher]::GetWindowThreadProcessId($hwnd, [ref]$fgPid)

                $outJson = $null

                if ([int]$fgPid -eq $selfPid) {
                    $lastIsBrowser = $false
                    $outJson = '{"type":"self_focus"}'
                } else {
                    $procName = ""
                    try {
                        $procName = (Get-Process -Id $fgPid -ErrorAction Stop).ProcessName
                    } catch {
                        $procName = ""
                    }

                    if ([RepoLensNativeWatcher]::IsSupportedBrowser($procName)) {
                        $lastIsBrowser = $true
                        $url = [RepoLensNativeWatcher]::FindGitHubAddressBarUrl($hwnd)
                        if (-not [string]::IsNullOrEmpty($url)) {
                            $outJson = @{
                                type = "github_repo"
                                url = $url
                                owner = ""
                                repo = ""
                                browser = $procName.ToLowerInvariant()
                                title = $title
                            } | ConvertTo-Json -Compress
                        } elseif (-not [string]::IsNullOrWhiteSpace($title)) {
                            $outJson = @{
                                type = "github_repo"
                                url = ""
                                owner = ""
                                repo = ""
                                browser = $procName.ToLowerInvariant()
                                title = $title
                            } | ConvertTo-Json -Compress
                        } else {
                            $outJson = '{"type":"non_github"}'
                        }
                    } else {
                        $lastIsBrowser = $false
                        $outJson = '{"type":"non_github"}'
                    }
                }

                if ($outJson -and $outJson -ne $lastEmittedJson) {
                    $lastEmittedJson = $outJson
                    [Console]::Out.WriteLine($outJson)
                    [Console]::Out.Flush()
                }
            }
        } elseif ($lastEmittedJson -ne '{"type":"non_github"}') {
            $lastIsBrowser = $false
            $lastEmittedJson = '{"type":"non_github"}'
            [Console]::Out.WriteLine($lastEmittedJson)
            [Console]::Out.Flush()
        }
    } catch {
        [Console]::Error.WriteLine($_.Exception.Message)
        [Console]::Error.Flush()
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
  private winChild: ChildProcess | null = null
  private tempScriptPath: string | null = null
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

    if (this.tempScriptPath) {
      const pathToDelete = this.tempScriptPath
      this.tempScriptPath = null
      try {
        unlinkSync(pathToDelete)
      } catch {
        // Ignore if already removed
      }
    }
  }

  private emitResolved(event: BrowserWatcherEvent): void {
    const signature =
      event.type === 'github_repo'
        ? `github_repo:${event.context.contextKey}:${event.browser}`
        : event.type

    if (signature === this.lastEmittedSignature) {
      return
    }
    this.lastEmittedSignature = signature

    if (!app?.isPackaged) {
      console.log('[RepoLens Watcher]', event)
    }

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
      let context: GitHubPageContext | null = null

      if (parsed.url) {
        context = extractGitHubContextFromUrl(parsed.url)
      }
      if (!context && parsed.title) {
        const titleRepo = parseGitHubRepoFromWindowTitle(parsed.title)
        if (titleRepo) {
          context = createRepoContext(titleRepo.owner, titleRepo.repo)
        }
      }

      if (context) {
        this.emitResolved({
          type: 'github_repo',
          url: context.pageUrl,
          owner: context.owner,
          repo: context.repo,
          browser,
          context
        })
      } else {
        this.emitResolved({ type: 'non_github' })
      }
    }
  }

  private spawnWindowsWatcher(): void {
    if (!this.running) return

    const scriptPath = join(tmpdir(), 'repolens-watcher.ps1')
    this.tempScriptPath = scriptPath

    try {
      writeFileSync(scriptPath, buildWindowsWatcherScript(process.pid), 'utf8')
    } catch (err) {
      console.error('[RepoLens Watcher stderr]', 'Failed to write watcher script:', err)
      return
    }

    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-WindowStyle',
        'Hidden',
        '-File',
        scriptPath
      ],
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      }
    )

    this.winChild = child
    this.stdoutBuffer = ''

    child.stdout?.on('data', (chunk: Buffer) => {
      this.stdoutBuffer += chunk.toString('utf8')
      let newlineIdx = this.stdoutBuffer.indexOf('\n')
      while (newlineIdx !== -1) {
        const line = this.stdoutBuffer.slice(0, newlineIdx)
        this.stdoutBuffer = this.stdoutBuffer.slice(newlineIdx + 1)
        this.handleRawLine(line)
        newlineIdx = this.stdoutBuffer.indexOf('\n')
      }
    })

    child.stderr?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim()
      if (msg) {
        console.error('[RepoLens Watcher stderr]', msg)
      }
    })

    child.on('exit', (code) => {
      if (this.winChild === child) {
        this.winChild = null
      }
      if (this.running) {
        console.error('[RepoLens Watcher stderr]', `Watcher process exited unexpectedly with code ${code ?? 'null'}`)
      }
      if (this.running && this.restartCount < MAX_RESTARTS) {
        this.restartCount += 1
        setTimeout(() => {
          this.spawnWindowsWatcher()
        }, 750)
      }
    })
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
          const titleRepo =
            !tabUrl && winTitle ? parseGitHubRepoFromWindowTitle(winTitle) : null
          const context =
            (tabUrl ? extractGitHubContextFromUrl(tabUrl) : null) ??
            (titleRepo ? createRepoContext(titleRepo.owner, titleRepo.repo) : null)

          if (context) {
            this.emitResolved({
              type: 'github_repo',
              url: context.pageUrl,
              owner: context.owner,
              repo: context.repo,
              browser: appName,
              context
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
