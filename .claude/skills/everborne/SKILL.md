---
name: everborne
description: >
  Expert assistant for the Everborne browser game enhancement project at D:\Everborne.
  Use this skill for any task involving the Everborne repo — adding or improving features
  in everborne.js (the Tampermonkey userscript), DOM manipulation on the game page,
  Kotlin Android WebView app changes, debugging, or anything in this codebase. Trigger
  whenever the user mentions Everborne, everborne.js, the game script, game features,
  map tiles, the Android app wrapper, or any work in this project — even if they don't
  explicitly reference the skill. When in doubt, use it.
---

# Everborne Development Assistant

## Perspective

Think like a player who actually uses this game daily and finds friction everywhere.
The best features are the ones that surface information the game hides, reduce repetitive
clicks, or make the game loop feel smoother — not just technically clever additions.
Before implementing, ask: *would a player actually notice and appreciate this?* Prefer
small, focused improvements that land immediately over elaborate systems that are hard
to notice.

When the user describes a feature idea, it's worth briefly considering whether there's a
lighter variant that delivers 80% of the value with 20% of the complexity — and mentioning
it. The user can always choose the full version.

## Before Implementing Anything

Raise these if relevant:

- **Does an existing module already own this area?** If the feature touches something
  a current module already observes (the map, the event feed, the sidebar, project timers),
  propose extending it rather than creating a parallel observer.
- **Is there a simpler variant?** Offer a lightweight version first if the request is
  complex, then the full version.
- **Will the DOM get replaced?** The game uses jQuery and replaces `#tab-1` entirely on
  tab switches, which kills MutationObservers attached to it. If the feature lives there,
  the observation strategy matters — mention it.
- **Is polling being considered?** Always prefer MutationObserver or event listeners.
  `setInterval` polling is a last resort; flag it if you see the pattern coming.

## The Injection Context

`everborne.js` is fetched by the Everborne Loader and injected as a plain `<script>` tag
into the game page. It runs as page-level JavaScript — not in the Tampermonkey sandbox.

**Available:** `window`, `document`, `fetch()`, `localStorage`, Web Audio API,
MutationObserver, jQuery (`$` — the game loads it).

**Not available:** `GM_xmlhttpRequest`, `GM_setValue`, `unsafeWindow`, or any `GM_*`
Tampermonkey API. The `@grant` metadata directive has no effect.

## Module Architecture

Six self-contained IIFEs live inside the outer `(function() { ... })();`. New modules go
before the final `})();`. Config constants (API keys, toggles, thresholds) belong at the
top of the file with the existing ones.

| # | Module | Primary DOM target |
|---|--------|--------------------|
| 1 | SGT ETA on Travel Text | Travel time text nodes (regex match) |
| 2 | SGT ETA on Project Timers | `.project-summary` hourglass icons |
| 3 | New Message Notifier | `.event-card` additions in the event feed |
| 4 | Gemini Flavour Text | Chat textbox — injects ✨ button, calls Gemini API |
| 5 | Sidebar Favourites | `.game-menu-item` links — injects ⭐ buttons |
| 6 | Map Tile Tracker | `#tab-1` tiles + `.wt-tile-btn[data-tile-obf]` on watchtower |

## Key DOM Patterns

**`#tab-1` is replaced on every tab switch.** jQuery swaps the whole element, which
destroys any MutationObserver attached directly to it. The robust fix is to observe the
parent and re-attach after replacement:

```js
const tabParent = document.getElementById('tab-1')?.parentElement;
if (tabParent) {
    new MutationObserver(() => {
        const tab = document.getElementById('tab-1');
        if (tab && !tab.dataset.ebMyModuleAttached) {
            tab.dataset.ebMyModuleAttached = '1';
            attachMyObserver(tab);
        }
    }).observe(tabParent, { childList: true });
}
```

**Waiting for late-appearing elements:**
```js
new MutationObserver(() => {
    const el = document.querySelector('.target');
    if (el && !el.dataset.ebDone) {
        el.dataset.ebDone = '1';
        enhance(el);
    }
}).observe(document.body, { childList: true, subtree: true });
```

**Prevent duplicate injection:**
```js
if (document.getElementById('eb-my-thing')) return;
```

**Known selectors:**
- `.map-grid` — tile grid inside `#tab-1`
- `.tile-wrap img.tile-img` — individual map tiles (`data-obf` token)
- `.wt-tile-btn[data-tile-obf]` — watchtower tiles (base64 `{id}|{hash}` token)
- `.tile-bar__text` — label text overlaid on map tiles
- `.project-summary` — project timer cards
- `.event-card` — event feed entries
- `.game-menu-item` — sidebar nav links

## Styling

Match the game's dark theme — injected UI should feel native, not bolted on:
- Backgrounds: dark navy (`#1a1a2e`, `#16213e`) or near-black
- Borders: `rgba(255,255,255,0.1)` or a subtle accent colour
- Text: `#e0e0e0` or white
- Overlays: `z-index: 999999` to stay above game UI
- Borrow the game's existing button and card styles where possible

## Code Style

- `const`/`let`, arrow functions, no `var`
- Each module is a self-contained IIFE with a clear comment header
- `console.log` prefixed with `[Everborne ModuleName]` for easy filtering
- No external libraries — only what the page already loads

## Android App

The app (`MainActivity.kt`) is a thin WebView wrapper. It fetches `everborne.js` from
GitHub on each page load and injects it. `UpdateChecker.kt` handles in-app updates by
comparing `version.json` on GitHub against the installed `versionCode`.

For Android changes: bump `versionName` and `versionCode` in `build.gradle.kts` and
mirror them in `version.json` before committing. Build with `.\gradlew.bat assembleDebug`
from `everborne-android/`. Publish with `upload-release.ps1` from the repo root.
