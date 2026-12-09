# RepoPlain Float

**RepoPlain Float** is a lightweight, always-on-top floating desktop widget that explains any public GitHub repository in clear, everyday English — without cloning code or burying you in technical jargon.

## Features

- **Floating Pill & Expandable Panel:** Starts as a compact draggable `64×64` pill and expands into a `460×680` floating card anchored inside your screen.
- **Clipboard Auto-Detect:** Automatically spots GitHub repository links in your clipboard on expand for one-click explanations.
- **Plain-English Breakdown:** Generates a jargon-free one-liner, everyday real-world analogy, target personas, key capabilities, step-by-step story walkthrough (with clickable source file links), simplified Mermaid flow diagram, and Jargon Translator.
- **Recent Repos History:** Instantly reopen previously analyzed repositories from the local commit-SHA cache.
- **Ask About This Repo:** Built-in follow-up Q&A bar with starter prompts to ask plain-English questions about the loaded repository.

## Prerequisites

- **Node.js 20+** (Node.js 22+ recommended)
- **Gemini API Key** (free key from [Google AI Studio](https://aistudio.google.com/apikey), configured inside the app's Settings)
- **GitHub Personal Access Token** *(optional)* — raises GitHub API rate limits from 60 to 5,000 requests/hour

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

- **Global Shortcut:** Press `Ctrl+Shift+G` (Windows/Linux) or `Cmd+Shift+G` (macOS) anywhere to toggle the floating panel.
- **System Tray Menu:**
  - `Toggle Floating Widget (Ctrl/Cmd+Shift+G)`
  - `Reset Pill Position` — moves the floating pill back to the bottom-right corner
  - `Clear Local Cache` — clears cached repository analyses
  - `Quit RepoPlain`
