# RepoLens

**RepoLens** is a context-aware, always-on-top floating desktop assistant that stays completely hidden until you open a public GitHub page in your browser — then adapts to explain repositories, pull requests, issues, or individual code files in plain English with one click.

## How It Works

1. **Zero Clutter:** RepoLens stays hidden in your system tray while you work in other apps or browse non-GitHub pages.
2. **Automatic Browser Detection:** Open any public GitHub page in a supported browser and the floating RepoLens pill appears without stealing focus.
3. **Sub-Page Context Modes:**
   - **Repositories:** Plain-English summary, everyday analogy, target personas, key capabilities, step-by-step walkthrough with clickable source links, interactive Mermaid flow diagram (click to expand to `560×640` with zoom & pan), Jargon Translator, and follow-up Q&A.
   - **Pull Requests (`/pull/{id}`):** What changed with clickable file links, why it matters, risk flags (`Low` / `Medium` / `High`), bottom-line verdict, and PR-specific Q&A.
   - **Issues (`/issues/{id}`):** Core problem, workarounds & solutions, key perspectives, current status summary, and issue-specific Q&A.
   - **Single Code Files (`/blob/{ref}/{path}`):** Plain-English breakdown, everyday analogy, how it fits into the project, key parts, connections, and file-specific Q&A.
4. **Smart Pin / Unpin:**
   - **Pinned:** Keeps the `360×520` panel visible across all tabs and applications.
   - **Unpinned:** Auto-hides when you switch to a non-GitHub tab and restores immediately when you return to GitHub.
5. **Local History & Caching:** Reopen previously analyzed repositories, PRs, issues, or files instantly from local cache.

## Supported Browsers

- **Windows:** Google Chrome (`chrome`), Microsoft Edge (`msedge`), Brave (`brave`), Mozilla Firefox (`firefox`), Opera (`opera`), Vivaldi (`vivaldi`), Arc (`arc`)
- **macOS:** Google Chrome, Microsoft Edge, Brave Browser, Arc, Safari, Firefox

## Prerequisites

- **Node.js 20+** (Node.js 22+ recommended)
- **An AI API Key** — supports **Google Gemini** (default `gemini-3.5-flash-lite`), **OpenAI**, **Anthropic Claude**, **Groq**, **OpenRouter**, or any **Custom (OpenAI-Compatible)** endpoint (including local Ollama). Pasting a key in **Open Settings** auto-detects the provider. No GitHub token is required.

## Commands

```bash
# Install dependencies
npm install

# Run in development mode
npm run dev

# Type-check TypeScript
npm run typecheck

# Build main, preload, and renderer bundles
npm run build

# Run automated unit tests
npm test

# Package standalone installers
npm run dist:win
npm run dist:mac
```

## Shortcuts & System Tray

- **Global Shortcut:** Press `Ctrl+Shift+G` (Windows/Linux) or `Cmd+Shift+G` (macOS) to show or hide RepoLens anytime (opens Settings automatically if no API key is configured yet).
- **System Tray Menu:**
  - `Open Settings` — opens Settings directly to configure your AI provider and API key
  - `Show / Hide RepoLens (Ctrl/Cmd+Shift+G)`
  - `Reset Pill Position` — moves the floating pill back to the bottom-right corner
  - `Clear Local Cache` — clears cached analyses
  - `Quit RepoLens`
