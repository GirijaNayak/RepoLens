<div align="center">

<h1>RepoLens</h1>

<p>
  <strong>A context-aware floating desktop assistant that explains GitHub repositories, pull requests, issues, and code files in plain English.</strong>
</p>

<p>
  <img src="https://img.shields.io/badge/version-1.1.0-111111?style=flat-square&labelColor=000000" alt="Version 1.1.0" />
  <img src="https://img.shields.io/badge/platform-Windows-111111?style=flat-square&labelColor=000000" alt="Platform Windows" />
  <img src="https://img.shields.io/badge/electron-45.x-111111?style=flat-square&labelColor=000000" alt="Electron" />
  <img src="https://img.shields.io/badge/react-19-111111?style=flat-square&labelColor=000000" alt="React 19" />
  <img src="https://img.shields.io/badge/typescript-5.8-111111?style=flat-square&labelColor=000000" alt="TypeScript" />
  <img src="https://img.shields.io/badge/license-Private%20%2F%20No%20LICENSE-111111?style=flat-square&labelColor=000000" alt="License" />
</p>

<p>
  <a href="#features--sub-page-context-modes">Features</a> ·
  <a href="#quick-start-end-users">Quick Start</a> ·
  <a href="#supported-ai-providers-bring-your-own-key">AI Providers</a> ·
  <a href="#architecture--how-it-works">Architecture</a> ·
  <a href="#development--building-from-source">Development</a> ·
  <a href="#roadmap">Roadmap</a>
</p>

<br />

<!-- Drop your hero screenshot at docs/screenshots/hero.png (recommended width: 880px) -->
<img src="docs/screenshots/hero.png" alt="RepoLens floating over GitHub" width="840" />

<details>
  <summary>More screenshots (Pull Request Mode &amp; Diagram Viewer)</summary>
  <br />
  <table>
    <tr>
      <td align="center" width="50%">
        <!-- Drop screenshot at docs/screenshots/pr-mode.png -->
        <img src="docs/screenshots/pr-mode.png" alt="RepoLens Pull Request Mode" width="360" /><br />
        <sub><strong>Pull Request Mode</strong> — Plain-English diff summary &amp; risk flags</sub>
      </td>
      <td align="center" width="50%">
        <!-- Drop screenshot at docs/screenshots/diagram-viewer.png -->
        <img src="docs/screenshots/diagram-viewer.png" alt="RepoLens Diagram Viewer" width="420" /><br />
        <sub><strong>Diagram Viewer</strong> — Click-to-expand 560×640px Mermaid canvas</sub>
      </td>
    </tr>
  </table>
</details>

</div>

---

## Why RepoLens?

Most repository explainers force you to leave GitHub for heavy, developer-only wikis or paste links into separate browser tabs. **RepoLens** stays completely hidden until you open a public GitHub page, floats unobtrusively over your browser, adapts live as you navigate between repositories, pull requests, issues, and individual files, and translates what you are looking at into crisp, zero-jargon English.

---

## Features & Sub-Page Context Modes

RepoLens inspects your active browser URL and automatically switches its analysis mode, UI, and follow-up prompts to match the exact GitHub page you are viewing:

| GitHub Page | Detected URL Pattern | What RepoLens Delivers |
| :--- | :--- | :--- |
| **Repository Root** | `github.com/{owner}/{repo}` (and `/tree/...`) | Plain-English one-liner, everyday analogy, target personas, key capabilities, step-by-step walkthrough with clickable source files, and a zoomable Mermaid architecture flowchart. |
| **Pull Requests** | `github.com/{owner}/{repo}/pull/{id}` | Plain-English summary, why it matters, grouped changed-file pills, and severity-tagged risk flags (`Low` / `Medium` / `High`) with lockfile and minified-asset noise filtering. |
| **Issue Threads** | `github.com/{owner}/{repo}/issues/{id}` | Core problem summary, confirmed workarounds and solutions, key discussion perspectives, and current status. |
| **Single Code Files** | `github.com/{owner}/{repo}/blob/{ref}/{path}` | Jargon-free breakdown, everyday analogy, how the file fits into the wider project, key parts, and dependencies (fetched via `raw.githubusercontent.com` using zero GitHub REST API quota). |

### Core UX Highlights

- **Non-Intrusive Floating Panel:** Compact `56×56px` pill expands to a `360×520px` Vercel/Geist-styled panel (`#0A0A0A` / `#000000`) with full system tray integration.
- **Smart Pin / Unpin Tab-Following:** When **Pinned**, the panel stays visible across all tabs and apps. When **Unpinned**, it auto-hides when you switch away from GitHub and restores immediately when you return.
- **Click-to-Expand Diagram Viewer:** Opens a crisp `560×640px` vector Mermaid viewer with click-and-drag panning and `75%–200%` zoom.
- **Context-Aware Follow-Up Q&A:** Docked chat bar with adaptive starter prompts tailored to the active repository, PR, issue, or file.
- **Local History & Caching:** Caches analyses locally by commit SHA, PR/issue `updated_at`, or file ref, with `REPO`, `PR`, `ISSUE`, and `FILE` badges for instant offline reload.

---

## Supported AI Providers (Bring Your Own Key)

Paste any supported API key into **Settings** and RepoLens automatically detects the provider, selects its default model, and scales the code context budget to fit the provider's limits.

| Provider | Key Prefix Auto-Detection | Default Model | Notes |
| :--- | :--- | :--- | :--- |
| **Google Gemini** | `AIza...` | `gemini-3.5-flash-lite` | Uses native structured JSON outputs; `120,000` char context budget. |
| **OpenAI** | `sk-...` | `gpt-4o-mini` | `100,000` char context budget. |
| **Anthropic Claude** | `sk-ant-...` | `claude-haiku-4-5` | `100,000` char context budget. |
| **Groq (Fast)** | `gsk_...` | `llama-3.3-70b-versatile` | `28,000` char context budget tuned for free-tier TPM limits. |
| **OpenRouter** | `sk-or-...` | `google/gemini-2.5-flash` | `90,000` char context budget. |
| **Custom (OpenAI-Compatible)** | Manual selection | `deepseek-chat` | `60,000` char budget; supports custom Base URLs including local Ollama (`localhost` / `127.0.0.1`) without an API key. |

---

## Quick Start (End Users)

1. **Download:** Grab the latest Windows build from the **GitHub Releases** page:
   - **`RepoLens 1.1.0.exe` (Portable — Recommended):** Single executable that runs immediately with no installation.
   - **`RepoLens Setup 1.1.0.exe` (Installer):** Standard NSIS Windows installer with Start Menu shortcut.
2. **Launch:** Run RepoLens. It starts quietly in your system tray (or press `Ctrl+Shift+G` to open it anytime).
3. **Add Your API Key:** Click **Open Settings** from the system tray (or press `Ctrl+Shift+G` on first launch) and paste your AI API key. No GitHub token is required.
4. **Browse GitHub:** Open any public repository, pull request, issue, or code file in **Google Chrome**, **Microsoft Edge**, **Brave**, **Firefox**, **Opera**, **Vivaldi**, or **Arc**. The floating RepoLens pill appears automatically.

> [!NOTE]
> **Windows SmartScreen:** Because open-source builds are unsigned, Windows Defender SmartScreen may show *"Windows protected your PC"* on first launch. Click **More info** → **Run anyway** to start RepoLens.

### Keyboard Shortcuts & Controls

| Control | Action |
| :--- | :--- |
| `Ctrl+Shift+G` | Toggle RepoLens visibility (opens Settings if no API key is configured) |
| **Pin / Unpin** button | Toggle between staying visible across all apps vs. auto-hiding off GitHub |
| **Drag pill** (`> 5px`) | Reposition the floating pill anywhere on screen (persisted locally) |
| `Esc` *(in Diagram Viewer)* | Close the `560×640px` diagram viewer and return to `360×520px` |
| **Click & drag** *(in Diagram Viewer)* | Pan around large Mermaid architecture diagrams |

---

## Architecture & How It Works

```mermaid
flowchart LR
    Browser["Active Browser Tab<br/>(Chrome / Edge / Brave / Firefox / Arc)"] --> Watcher["Persistent UIAutomation Watcher<br/>(src/main/browserWatcher.ts)"]
    Watcher --> Main["Electron Main Process<br/>(src/main/index.ts & window.ts)"]
    Main --> Classifier["Context Classifier<br/>(repo / pull_request / issue / file)"]
    Classifier --> Cache["Local Cache<br/>(src/main/store.ts)"]
    Classifier --> Fetcher["GitHub REST & Raw Fetcher<br/>(src/main/github.ts)"]
    Fetcher --> AI["Multi-Provider AI Engine + Zod<br/>(src/main/ai.ts)"]
    Cache --> UI["React 19 + Tailwind Geist UI<br/>(src/renderer/)"]
    AI --> UI
```

### Project Structure

```text
repolens/
├── src/
│   ├── main/
│   │   ├── index.ts           # App lifecycle, globalShortcut, IPC handlers
│   │   ├── window.ts          # Frameless window, resize/clamp, Pin/Unpin state machine
│   │   ├── tray.ts            # System tray icon & menu
│   │   ├── browserWatcher.ts  # Persistent Windows UIAutomation & macOS watcher
│   │   ├── github.ts          # Repo, PR, Issue, and zero-quota Raw File fetchers
│   │   ├── ai.ts              # Multi-provider AI client, Zod validation, grounding, Q&A
│   │   └── store.ts           # Local settings & commit-SHA/timestamp cache
│   ├── preload/
│   │   └── index.ts           # Safe contextBridge API (window.repoLens)
│   ├── renderer/
│   │   ├── App.tsx            # Pill vs. Expanded Panel switcher
│   │   └── components/        # ExpandedPanel, PullRequestView, IssueView, FileView, MermaidDiagram, RepoChatBar, SettingsModal
│   └── shared/
│       └── types.ts           # Shared TypeScript interfaces, Zod schemas & URL classifiers
├── tests/
│   └── core.test.ts           # Vitest unit tests (URL classification, filters, AI helpers, watcher)
├── electron-builder.yml       # Windows (NSIS + Portable) & macOS (DMG) packaging config
└── package.json
```

---

## Privacy & Security

- **Local-First Keys:** Your API keys and analysis cache are stored strictly on your local machine via `electron-store`—never sent to any RepoLens server.
- **Direct Provider Requests:** All requests go directly from your machine to GitHub (`api.github.com` / `raw.githubusercontent.com`) and your chosen AI provider.
- **Zero Telemetry:** No analytics, tracking pixels, or background data collection.
- **Public Repositories Only:** Designed to work cleanly without requiring a GitHub personal access token.

---

## Development & Building from Source

### Prerequisites

- **Node.js 20+** (Node.js 22+ recommended)
- **Windows 10/11** (for the persistent Windows `UIAutomationClient` browser watcher)

### Commands

```bash
# 1. Install dependencies
npm install

# 2. Run in development mode (hot-reloading Electron + Vite)
npm run dev

# 3. Type-check main, preload, and renderer TypeScript configs
npm run typecheck

# 4. Run unit tests (Vitest)
npm test

# 5. Build production bundles
npm run build

# 6. Package Windows NSIS installer & Portable executable into release/
npm run dist:win
```

---

## Roadmap

- [x] **v1.0** — Floating pill, persistent browser URL watcher, Pin/Unpin tab-following, multi-provider AI, Mermaid diagram viewer, and follow-up Q&A
- [x] **v1.1** — Sub-page context modes for Pull Requests, Issue Threads, and Single Code Files
- [ ] **v1.2** — Repository Health & License Card (activity, maintenance signals, and license plain-English summary)
- [ ] **v1.3** — Audience Perspective Toggle (e.g., *Non-Technical*, *Product Manager*, *Developer*)
- [ ] **v1.4** — Side-by-Side Repository Comparison & full macOS/Linux packaging verification

---

## Contributing & License

Contributions are welcome! Please open an issue to discuss major changes before submitting a pull request, and ensure `npm run typecheck`, `npm test`, and `npm run build` pass before opening a PR.

> [!TIP]
> Add a `LICENSE` file (such as MIT) to the repository root before publishing public releases.
