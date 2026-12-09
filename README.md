# RepoLens

**RepoLens** is a context-aware, always-on-top floating desktop assistant that stays completely hidden until you open a GitHub repository in your browser — then lets you summarize it in plain English with a single click.

## How It Works

1. **Zero Clutter:** RepoLens stays hidden in your system tray while you work in other apps or browse non-GitHub pages.
2. **Automatic Browser Detection:** Open any public GitHub repository in Chrome, Edge, Brave, Firefox, Opera, Vivaldi, or Arc (plus Safari on macOS), and the floating RepoLens pill automatically appears without stealing focus.
3. **One-Click Plain-English Guide:** Click the pill and press **Summarize This Repo** to get a jargon-free summary, everyday analogy, step-by-step story walkthrough with clickable source file links, Mermaid flow diagram, Jargon Translator, and follow-up Q&A.
4. **Recent Repos History:** Reopen any previously summarized repository instantly from your local commit-SHA cache.

## Supported Browsers

- **Windows:** Google Chrome (`chrome`), Microsoft Edge (`msedge`), Brave (`brave`), Mozilla Firefox (`firefox`), Opera (`opera`), Vivaldi (`vivaldi`), Arc (`arc`)
- **macOS:** Google Chrome, Microsoft Edge, Brave Browser, Arc, Safari, Firefox

## Prerequisites

- **Node.js 20+** (Node.js 22+ recommended)
- **Gemini API Key only** (get a free key from [Google AI Studio](https://aistudio.google.com/apikey) and paste it in **Open Settings** from the system tray — no GitHub token required)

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

- **Global Shortcut:** Press `Ctrl+Shift+G` (Windows/Linux) or `Cmd+Shift+G` (macOS) to show/hide RepoLens anytime (opens Settings automatically if your Gemini API key isn't configured yet).
- **System Tray Menu:**
  - `Open Settings` — opens Settings directly so you can enter your Gemini API Key
  - `Show / Hide RepoLens (Ctrl/Cmd+Shift+G)`
  - `Reset Pill Position` — moves the floating pill back to the bottom-right corner
  - `Clear Local Cache` — clears cached repository analyses
  - `Quit RepoLens`
