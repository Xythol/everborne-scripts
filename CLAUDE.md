# CLAUDE.md

# Everborne Scripts

A dual-platform enhancement suite for the browser game [Everborne](https://www.everborne.com/play.php):
- **`everborne.js`** — Tampermonkey userscript injected into the game page
- **`everborne-loader.user.js`** — Lightweight Tampermonkey loader that fetches and injects `everborne.js` from GitHub at runtime, with a branch toggle widget for switching between `dev` and `master`
- **`everborne-android/`** — Android WebView wrapper that fetches and injects the userscript at runtime

# Git Workflow Rules

- Do not prompt for git commit or push. Wait for explicit instruction from the user.
- When merging `dev` into `master`, always use `--ff-only`. If the fast-forward fails, stop and inform the user — never create a merge commit.
- **Before committing Android app modifications** (`everborne-android/` or `version.json`) to `dev`, verify that `versionName` and `versionCode` in `build.gradle.kts` have been bumped. If they are unchanged, bump the version first, then include it in the same commit.
- **After merging and pushing to `master`**, if the changes include any Android app modifications, build and publish the release by running:
  ```powershell
  PowerShell -ExecutionPolicy Bypass -File ".\upload-release.ps1" -Description "<bullet list of changes>"
  ```
  The script builds the debug APK, creates a GitHub release tagged `v<versionName>`, and uploads the APK. It uses the GitHub CLI (`gh`), which manages its own login — no hardcoded secrets.

# Documentation

- **Keep the Architecture section below current.** Whenever a feature is added, removed or its behaviour, config or storage keys change, update that feature's entry (or add one) in the same commit as the code change. Do not leave `CLAUDE.md` describing an older version of the script.
- Never commit secrets (API keys, tokens) to the repo — it is public. Keys are entered in-page and kept in `localStorage`.

# Build Commands

**Android app** (from `everborne-android/`):
```powershell
.\gradlew.bat assembleDebug    # Build debug APK
.\gradlew.bat assembleRelease  # Build release APK
.\gradlew.bat clean            # Clean build outputs
```

`gradlew.bat` is a shim that delegates to the Gradle 8.4 binary cached at
`C:\Users\kholi\.gradle\wrapper\dists\gradle-8.4-bin\...\bin\gradle.bat`.
No `gradle-wrapper.jar` is needed — modern Android Studio does not use it.

**Publish release** (from repo root — runs build + GitHub release upload):
```powershell
PowerShell -ExecutionPolicy Bypass -File ".\upload-release.ps1"
PowerShell -ExecutionPolicy Bypass -File ".\upload-release.ps1" -Description "- Fix A`n- Fix B"
```
Authentication is handled by the GitHub CLI (`gh auth login`). Safe to commit — no hardcoded secrets.

There are no build steps for `everborne.js` — it is plain JavaScript deployed directly to GitHub.

# Versioning

Each component is versioned independently. **Never bump a version unless explicitly instructed by the user.** Multiple fixes or changes may happen within a single session before a version increment is warranted — wait until the user says to bump it.

## `everborne.js` — `MAJOR.MINOR.PATCH`

Located in the `// @version` metadata line at the top of the file.

| Level | When to bump |
|---|---|
| `PATCH` | Bug fix with no new functionality (e.g. fixing a broken selector) |
| `MINOR` | New feature added (e.g. a new module or UI element) |
| `MAJOR` | Breaking change or complete rewrite of a feature |

## `everborne-loader.user.js` — `MAJOR.MINOR`

Located in the `// @version` metadata line at the top of the file.

| Level | When to bump |
|---|---|
| `MINOR` | UI changes to the widget, new toggles, or new loader features |
| `MAJOR` | Change in how the script is fetched or injected |

## Android App (`everborne-android/`) — `MAJOR.MINOR.PATCH` + `versionCode`

Both values are in `everborne-android/app/build.gradle.kts`.

- **`versionName`** — human-readable string shown to users, follows `MAJOR.MINOR.PATCH`:

| Level | When to bump |
|---|---|
| `PATCH` | Bug fix or minor tweak |
| `MINOR` | New app-level feature |
| `MAJOR` | Major structural change (new permissions, WebView behaviour, etc.) |

- **`versionCode`** — plain integer, increment by 1 on every release. Android uses this for update detection. Never skip or reuse a value.

**Whenever `versionName` or `versionCode` is updated in `build.gradle.kts`, always update `version.json` at the repo root to match.**

The app's `versionName` tracks the **app wrapper** itself, not `everborne.js`. The injected script version is shown separately via a toast on load.

# Architecture

## Userscript (`everborne.js`)

Nine independent feature modules, each self-contained and activated via `MutationObserver` or direct DOM queries:

1. **SGT ETA on Travel Text** — Regex-matches travel time strings ("Xh Ym remaining"), computes Singapore-timezone arrival time, and appends it inline.
2. **SGT ETA on Project Timers** — Monitors `.project-summary` elements for hourglass icons and appends SGT ETAs.
3. **New Message Notifier** — Watches the event feed for new `.event-card` elements; plays a sine-wave beep (Web Audio API) and flashes the tab title with an unread count. Stops when the tab regains focus.
4. **Gemini Flavour Text** — Injects a ✨ Flavour button next to the chat textbox. Calls Google Gemini API (`gemini-3.5-flash-lite`, set by `GEMINI_MODEL`) to rewrite the player's message as third-person roleplay prose. Includes an ↩ Undo button.
5. **Sidebar Favourites Menu** — Injects a ⭐ Favourites section above the game's Menu sidebar. Star buttons on each `a.game-menu-item` toggle items into/out of favourites stored in `localStorage`. Persists across page loads and works on both desktop and Android WebView (`domStorageEnabled = true`).
6. **Map Tile Tracker** — Scans `.tile-wrap img.tile-img` on every `#tab-1` update and `.wt-tile-btn[data-tile-obf]` on the watchtower page. Decodes base64 tokens to extract tile IDs, computes x/y coordinates (`ROW_WIDTH = 60`), and stores tile data (id, x, y, token, imgSrc, label, labelUpdated, seen) in `localStorage` under `eb_map`. Syncs to a GitHub Gist via fetch() using a pull-merge-push strategy with per-tile `labelUpdated` timestamps for safe multi-device merging. Injects a "Show Full Map" button below `.map-grid` that opens a fullscreen scrollable tile viewer with zoom, label overlays, and click-to-edit labels. Exposes `window.ebMap` with `data()`, `stats()`, `sync()`, `pull()`, `showMap()`.
7. **SGT ETA on Gather Window** — Reads the time text in the gather window and appends a Singapore-timezone arrival time (`.sgt-eta` span).
8. **SGT ETA on Craft Window** — Watches `#craft-time-estimate` for text changes and writes the SGT arrival time into a sibling `.eb-craft-sgt` span (never into the game's own element, to avoid feedback loops).
9. **AI Feed Summary** — A "📰 Feed Summary" card inserted above `#events`. Everything is button-triggered; nothing runs automatically.
   - **🔔 Mentions** — Name search only (no AI): lists posts by others that mention the player's character. The name is read from `#charStatus h4 span` on every click, so it follows character changes. A 👤 button sets a manual override (`eb_char_name_override`); if the panel is missing it falls back to guessing from the player's own posts, then the last detected name (`eb_char_name_detected`).
   - **Group** — Sorts posts into conversations with Gemini (no on-device fallback). Every Gemini call retries 4× with growing pauses (8/15/25/40 s) when Google is busy; batches that still fail get one more retry pass after 30 s, and any left over land in "Unsorted" with the reason in the status line. A card's **Summarize** keeps finished parts if a later part fails, shows them, and resumes from the failed part on the next click. Posts are sent in batches (~60 posts, 160 characters each, 6.5 s apart, one retry); the model returns JSON groups, anything missing lands in an "Unsorted" card. Each group card expands (newest post first, vertically resizable) and has its own **Summarize** button. Also shows the 🔔 mentions card.
   - **Scope** — The look-back number box wins (auto-scrolls the events box in steps, waiting up to 5 s after each scroll for the game to load more, and treats 3 empty attempts in a row as the end of the feed, until that many are loaded). With the box empty it uses the game's last-seen divider, clicking the game's `#events-jump-last-seen` button to load it if needed, then the position remembered in `eb_last_seen_post_id`, then the latest 50 posts. Only `data-feed-kind="post"` elements are considered — events are skipped.
   - **Status line** — Live elapsed-seconds timer while loading, grouping or summarizing. The card copies the game's own post font. Debug trail is kept in `window.ebGroupDebug` (copy with `copy(ebGroupDebug.join('\n'))`).
   - **Gemini key** — Not stored in the repo (it is public and Google revokes leaked keys). Entered once through the **🔑 Gemini key** button, kept in `localStorage` (`eb_gemini_api_key`). The button hides once a key is saved and reappears only when Gemini rejects the key (`eb_gemini_key_bad` flag). Shared with the ✨ Flavour feature.
   - Exposes `window.ebFeedSummary` with `group()` and `mentions()`.

Config constants are at the top of the file: model (`GEMINI_MODEL`) and its thinking setting (`GEMINI_THINKING` — `gemini-3.5-flash-lite` returns a 400 for the old `thinkingBudget: 0`, so it uses `thinkingLevel: 'minimal'`), character name (used by Flavour and as a last-resort fallback), notification toggles. The Gemini API key is **not** a constant — see the Feed Summary module.

## Android App (`everborne-android/`)

Single-activity (`MainActivity.kt`) WebView wrapper:
- Loads `https://www.everborne.com/play.php`
- On each page load, fetches `everborne.js` from GitHub (`raw.githubusercontent.com/Xythol/everborne-scripts/master/everborne.js`) via a coroutine (Dispatchers.IO)
- Injects the fetched script with `evaluateJavascript`; parses the `@version` metadata line and shows it in a toast
- Handles WebView back navigation and state save/restore across rotations
- On startup, calls `UpdateChecker.kt` to check for a newer APK

`UpdateChecker.kt` — in-app update checker:
- Fetches `version.json` from GitHub (`raw.githubusercontent.com/Xythol/everborne-scripts/master/version.json`) and compares `versionCode` against the installed build
- If a newer version exists, shows an `AlertDialog` prompting the user to download and install the APK via `DownloadManager`

`version.json` — sits at the repo root; must be updated on every Android release:
```json
{ "versionCode": <int>, "versionName": "<MAJOR.MINOR.PATCH>", "apkUrl": "<APK URL>" }
```

The `apkUrl` always points to the **debug** APK (e.g. `everborne-1.1.0-debug.apk`), not the release build.

Stack: Kotlin, AndroidX AppCompat, kotlinx-coroutines. Min SDK 24, target SDK 35.

## Deployment Flow

Both the Tampermonkey auto-update and the Android app pull from the same GitHub raw URL on `master`:

```
dev branch  →  (squash + merge)  →  master branch
                                         ↓
                             GitHub raw URL (raw.githubusercontent.com/.../master/everborne.js)
                       ↙ Tampermonkey auto-update        ↘ Android fetches at runtime
```
