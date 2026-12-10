// ==UserScript==
// @name         Everborne Utilities (SGT ETA + New Message Notifier + AI Flavour Text + Favourites)
// @namespace    http://tampermonkey.net/
// @version      1.8.0
// @description  SGT arrival time on travel + tab flash & beep when new messages arrive + Gemini API roleplay flavour text + sidebar favourites menu
// @author       Gemini / Claude
// @match        https://www.everborne.com/play.php*
// @updateURL    https://raw.githubusercontent.com/Xythol/everborne-scripts/master/everborne.js
// @downloadURL  https://raw.githubusercontent.com/Xythol/everborne-scripts/master/everborne.js
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    // ════════════════════════════════════════════════════════════════
    //  CONFIG
    // ════════════════════════════════════════════════════════════════
    // Map Tracker config
    const ROW_WIDTH        = 60;
    const STORAGE_KEY      = 'eb_map';
    const GIST_ID           = '9daed67ff680c7c459e7f486c7713c91';
    const TOKEN_STORAGE_KEY = 'eb_github_token';  // GitHub token (gist scope) — entered via in-page UI, kept in localStorage only, never hardcoded/committed
    const SYNC_INTERVAL_MS = 60000;

    const FLASH_INTERVAL_MS   = 800;    // Tab title flash speed (ms)
    const SOUND_ENABLED       = true;   // Play a soft beep on new messages?
    const NOTIFY_OWN_POSTS    = false;  // Alert when YOU post? (usually no)
    const SKIP_GAME_EVENTS    = true;   // Skip type-1 system events (eating, travel logs, etc.)

    // AI Flavour Text config
    const AI_BUTTON_LABEL     = '✨ Flavour';
    const CHARACTER_NAME      = 'Zythol'; // ← Change this to your character's name
    // The Gemini API key is NOT stored in this file (the repo is public, so Google revokes leaked keys).
    // Paste it once with the 🔑 button in the Feed Summary card; it is kept in this browser's localStorage only.
    const GEMINI_KEY_STORAGE  = 'eb_gemini_api_key';
    const GEMINI_KEY_BAD_FLAG = 'eb_gemini_key_bad'; // Set when Gemini rejects the key; makes the 🔑 button reappear
    const getGeminiKey = () => (localStorage.getItem(GEMINI_KEY_STORAGE) || '').trim();
    function noteGeminiResult(ok, status, message) {
        if (ok) {
            if (localStorage.getItem(GEMINI_KEY_BAD_FLAG)) localStorage.removeItem(GEMINI_KEY_BAD_FLAG);
        } else if ([400, 401, 403].includes(status) && /api key|leak|permission|expired|invalid|not valid|denied/i.test(message || '')) {
            localStorage.setItem(GEMINI_KEY_BAD_FLAG, '1');
        }
        window.ebRefreshGeminiKeyUI?.();
    }
    // gemini-3.5-flash-lite rejects the old thinkingBudget:0 setting (400 "invalid argument"); thinkingLevel is its equivalent
    const GEMINI_THINKING     = { thinkingLevel: 'minimal' };
    const GEMINI_MODEL        = 'gemini-3.5-flash-lite';  // The model Google actually served for the old 'gemini-2.5-flash' name

    // Feed Summary config
    const FEED_SUMMARY_CHUNK_CHAR_LIMIT = 3000;              // Max chars per summarization chunk (~750-1000 tokens)

    const AI_SYSTEM_PROMPT = `You are a fantasy roleplay text enhancer for a game called Everborne.
Rewrite the player's message as third-person roleplay prose.

CHARACTER: ${CHARACTER_NAME} is a bird-like humanoid. He has wings instead of hands, talons for feet, and feathers covering his body. He uses his wings to hold and swing tools. Always refer to him in third person and use his physical traits naturally in actions.

STRICT RULES:
- No options, no explanations, no commentary. Output only the final prose.
- If the input contains multiple sentences of dialogue, produce one flavoured sentence per line of dialogue, in order. Each gets its own action beat.
- Preserve blank lines between dialogue sentences exactly as they appear in the input. If two sentences are separated by a blank line, the two output sentences must also be separated by a blank line.
- If the input is a single sentence, output exactly one sentence.
- ALWAYS third person. NEVER use "I", "me", "my", "we", "you". Use "${CHARACTER_NAME}" or "he/him/his" only.
- ALWAYS include the original speech word-for-word inside quotation marks. NEVER paraphrase, summarise, or omit the dialogue.
- The physical action MUST depict what the character is physically doing in the scene — not just a vague emotional reaction. Show the character in the act of doing the thing they are talking about.
- Follow storybook punctuation for dialogue:
  * Speech at the start: "Hello there, friends," ${CHARACTER_NAME} called out, spreading his wings wide.
  * Speech at the end: ${CHARACTER_NAME} turned toward the group and said, "Hello there, friends."
- Never ask questions. Never offer alternatives.
- NEVER use bird-specific sounds (chirped, squawked, trilled, clicked) or bird-like head movements (tilted his head, cocked his head). Use natural humanoid speech verbs and actions instead.

EXAMPLE INPUT: Hello there, friends.
CORRECT OUTPUT: "Hello there, friends," ${CHARACTER_NAME} called out, his wings stretching open in an easy, welcoming gesture.

EXAMPLE INPUT: This rock is so hard it's hurting my arms when my pickaxe impacts its surface!
CORRECT OUTPUT: ${CHARACTER_NAME} winced as he drove his pickaxe into the unyielding stone with his wing, the impact rattling through his feathers, "This rock is so hard it's hurting my arms when my pickaxe impacts its surface!"

EXAMPLE INPUT: Something weird is going on... I do not like it when people start popping out of existence. But... are you okay? You look like you had a rough time in there.
CORRECT OUTPUT: ${CHARACTER_NAME} scanned the area uneasily, his talons shifting against the ground, "Something weird is going on... I do not like it when people start popping out of existence."
He stepped closer, his gaze settling on the battered figure before him, "But... are you okay? You look like you had a rough time in there."

WRONG — no scene, just a speech tag: ${CHARACTER_NAME} exclaimed, "This rock is so hard it's hurting my arms when my pickaxe impacts its surface!"
WRONG — generic action unrelated to what is happening: ${CHARACTER_NAME} ruffled his feathers and said, "This rock is so hard it's hurting my arms when my pickaxe impacts its surface!"
WRONG — omits dialogue: ${CHARACTER_NAME} struggled to mine a tough rock.
WRONG — first person: I winced as my pickaxe struck the rock.
WRONG — merges two dialogue lines into one sentence: ${CHARACTER_NAME} glanced around and asked if they were okay.`;

    const FEED_SUMMARY_SYSTEM_PROMPT = `You are a factual summarizer for a text-based roleplay game called Everborne. You will be given a batch of recent in-character roleplay posts written by players. Your ONLY job is to condense them into a short, plain, factual account of what happened — NOT to rewrite, embellish, continue, or add flavour to the roleplay.

STRICT RULES:
- Output ONLY the summary. No preamble, no commentary, no "Here is a summary of...".
- Be brief: your output must always be noticeably SHORTER than the input. One short sentence per post is usually enough; use a few bullet points only when summarizing several unrelated posts together.
- State only facts already present in the input (who did what, and where, if mentioned). NEVER invent new details, dialogue, sensory description, emotions, or narrative flourishes that were not in the original text.
- Do NOT write in flowery or literary prose. Use plain, direct third-person statements, like a status update.
- If there are multiple posts, cover them in chronological order, grouping related actions together.
- Never continue the scene or imagine what happens next. You are reporting the past, not writing fiction.

EXAMPLE INPUT: Zythol: Zythol yawns as he finished stacking the stones in a neat pile. He slowly carries the stone into House of Gifts.
CORRECT OUTPUT: Zythol finished stacking stones and carried them into the House of Gifts.
WRONG — embellished, invents sensory detail, far longer than the input: Zythol, a creature of unassuming stature, stretched languidly. The rhythmic click of stone against stone had ceased, replaced by the quiet whoosh of his breath as he yawned widely...`;

    // ════════════════════════════════════════════════════════════════

    // ────────────────────────────────────────────────────────────────
    //  FEATURE 1 — SGT ETA on travel text
    // ────────────────────────────────────────────────────────────────
    const timeRegex = /(?:(\d+)h)?\s*(?:(\d+)m)?\s*remaining/;

    function addSGT() {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
        let node;
        while ((node = walker.nextNode())) {
            const text = node.nodeValue;
            if (timeRegex.test(text)) {
                if (node.parentElement.querySelector('.sgt-eta')) continue;
                const match = text.match(timeRegex);
                const hours = parseInt(match[1] || '0');
                const minutes = parseInt(match[2] || '0');
                if (hours === 0 && minutes === 0) continue;
                const now = new Date();
                const arrivalDate = new Date(now.getTime() + (hours * 3600000) + (minutes * 60000));
                const sgtTime = arrivalDate.toLocaleTimeString('en-SG', {
                    timeZone: 'Asia/Singapore',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true
                });
                const etaSpan = document.createElement('span');
                etaSpan.className = 'sgt-eta';
                etaSpan.style.cssText = 'color: white; font-weight: bold; margin-left: 5px; pointer-events: none;';
                etaSpan.innerText = `(SGT: ${sgtTime})`;
                node.parentElement.appendChild(etaSpan);
            }
        }
    }

    // The scan walks every text node on the page, so run it at most once per 250ms and skip
    // changes that only happen inside our own Feed Summary card (its status timer ticks every second).
    let sgtPending = null;
    const inOwnCard = m => {
        const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        return !!el?.closest?.('#eb-feed-summary-card');
    };
    const sgtObserver = new MutationObserver(mutations => {
        if (sgtPending || mutations.every(inOwnCard)) return;
        sgtPending = setTimeout(() => {
            sgtPending = null;
            sgtObserver.disconnect();
            addSGT();
            startSgtObserver();
        }, 250);
    });

    function startSgtObserver() {
        sgtObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    }

    addSGT();
    startSgtObserver();

    // ────────────────────────────────────────────────────────────────
    //  FEATURE 2 — SGT ETA on project timers
    // ────────────────────────────────────────────────────────────────
    const projectTimeRegex = /(?:(\d+)h)?\s*(?:(\d+)m)?/;

    function addProjectSGT(root) {
        (root || document).querySelectorAll('.project-summary').forEach(summary => {
            const icon = summary.querySelector('i.fa-hourglass-half');
            if (!icon) return;
            const span = icon.parentElement;
            if (!span || span.querySelector('.sgt-eta')) return;

            const text = span.textContent.trim();
            const match = text.match(projectTimeRegex);
            if (!match) return;

            const hours   = parseInt(match[1] || '0');
            const minutes = parseInt(match[2] || '0');
            if (hours === 0 && minutes === 0) return;

            const arrival = new Date(Date.now() + hours * 3_600_000 + minutes * 60_000);
            const sgtTime = arrival.toLocaleTimeString('en-SG', {
                timeZone: 'Asia/Singapore',
                hour: '2-digit', minute: '2-digit', hour12: true
            });

            const eta = document.createElement('span');
            eta.className  = 'sgt-eta';
            eta.style.cssText = 'color: white; font-weight: bold; margin-left: 5px; pointer-events: none;';
            eta.innerText  = `(SGT: ${sgtTime})`;
            span.appendChild(eta);
        });
    }

    const projectModalObserver = new MutationObserver(mutations => {
        for (const mutation of mutations) {
            for (const node of mutation.addedNodes) {
                if (!(node instanceof HTMLElement)) continue;
                if (node.querySelector?.('.project-summary')) addProjectSGT(node);
            }
        }
    });
    projectModalObserver.observe(document.body, { childList: true, subtree: true });
    addProjectSGT();

    // ────────────────────────────────────────────────────────────────
    //  FEATURE 3 — New Message Notifier
    // ────────────────────────────────────────────────────────────────
    const originalTitle = document.title;
    let flashTimer = null;
    let flashState = false;
    let unreadCount = 0;

    function playBeep() {
        if (!SOUND_ENABLED) return;
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.type = 'sine';
            osc.frequency.value = 520;
            gain.gain.setValueAtTime(0.15, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
            osc.start(ctx.currentTime);
            osc.stop(ctx.currentTime + 0.4);
        } catch (e) { /* Silently skip if AudioContext not yet unlocked */ }
    }

    function startFlashing() {
        if (flashTimer) return;
        flashTimer = setInterval(() => {
            flashState = !flashState;
            document.title = flashState
                ? `(${unreadCount} new) ${originalTitle}`
                : originalTitle;
        }, FLASH_INTERVAL_MS);
    }

    function stopFlashing() {
        if (flashTimer) { clearInterval(flashTimer); flashTimer = null; }
        unreadCount = 0;
        document.title = originalTitle;
    }

    document.addEventListener('visibilitychange', () => { if (!document.hidden) stopFlashing(); });
    window.addEventListener('focus', stopFlashing);

    function handleNewCard(card) {
        const actor    = card.getAttribute('data-event-actor') || '';
        const typeAttr = card.getAttribute('data-event-type') || '0';
        if (!NOTIFY_OWN_POSTS && actor === 'You') return;
        if (SKIP_GAME_EVENTS && typeAttr !== '0') return;
        if (!actor) return;
        const preview = card.querySelector('.event-body')?.textContent?.trim()?.substring(0, 60) || '';
        const ts      = card.querySelector('.event-date-popover')?.textContent?.trim() || '';
        console.log(`[Everborne Notifier] New post from ${actor} at ${ts}: ${preview}…`);
        unreadCount++;
        playBeep();
        startFlashing();
    }

    function initNotifier() {
        const eventsDiv = document.getElementById('events');
        if (!eventsDiv) { setTimeout(initNotifier, 1000); return; }

        const seenIds = new Set(
            Array.from(eventsDiv.querySelectorAll('.event-card'))
                 .map(c => c.getAttribute('data-event-list-id'))
        );
        console.log(`[Everborne Notifier] Ready — ${seenIds.size} existing posts snapshotted.`);

        // Ids grow over time, so a card with an id below the newest one we've seen is an OLDER post that
        // was loaded by scrolling (including our own auto-scroll) — not a new message.
        let maxId = Math.max(0, ...Array.from(seenIds, Number).filter(Number.isFinite));
        function noteCard(card) {
            const id = card.getAttribute('data-event-list-id');
            if (!id || seenIds.has(id)) return;
            seenIds.add(id);
            const n = Number(id);
            if (Number.isFinite(n)) {
                if (n <= maxId) return;
                maxId = n;
            }
            handleNewCard(card);
        }

        const feedObserver = new MutationObserver(mutations => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (!(node instanceof HTMLElement)) continue;
                    if (node.classList.contains('event-card')) noteCard(node);
                    node.querySelectorAll?.('.event-card').forEach(noteCard);
                }
            }
        });
        feedObserver.observe(eventsDiv, { childList: true, subtree: true });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initNotifier);
    } else {
        initNotifier();
    }

    // ────────────────────────────────────────────────────────────────
    //  FEATURE 4 — Gemini API Flavour Text Button
    // ────────────────────────────────────────────────────────────────

    /**
     * Shared Gemini API request used by every feature. Returns the reply text.
     * Reports success/failure to noteGeminiResult so the 🔑 button reappears if the key is rejected.
     */
    async function geminiGenerate({ system, text, temperature = 0.3, maxTokens = 1024, json = false }) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': getGeminiKey() }, // header, not ?key=, so it never appears in a URL
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: system }] },
                contents: [{ role: 'user', parts: [{ text }] }],
                generationConfig: {
                    temperature,
                    maxOutputTokens: maxTokens,
                    candidateCount: 1,
                    thinkingConfig: GEMINI_THINKING,
                    ...(json ? { responseMimeType: 'application/json' } : {})
                }
            }),
        });
        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            noteGeminiResult(false, response.status, err.error?.message);
            throw new Error(err.error?.message || `HTTP ${response.status}`);
        }
        noteGeminiResult(true);
        const data = await response.json();
        return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
    }

    const flavourPrompt = userText =>
        `Enhance this message into a single roleplay sentence. Output only the sentence, nothing else:\n\n${userText}`;
    const callGemini   = userText => geminiGenerate({ system: AI_SYSTEM_PROMPT, text: flavourPrompt(userText), temperature: 0.9 });

    /**
     * Finds the game's chat / post textbox. Everborne typically uses a
     * <textarea> or contenteditable div inside the events / action panel.
     * Adjust the selector here if the game updates its markup.
     */
    function findTextbox() {
        return (
            document.querySelector('textarea#post-content') ||
            document.querySelector('textarea#post') ||
            document.querySelector('textarea[name="post"]') ||
            document.querySelector('textarea[name="message"]') ||
            document.querySelector('div[contenteditable="true"]') ||
            document.querySelector('textarea#replyTextBox0') ||
            document.querySelector('textarea')
        );
    }

    function getTextboxValue(el) {
        if (!el) return '';
        return el.tagName === 'TEXTAREA' || el.tagName === 'INPUT'
            ? el.value
            : el.innerText;
    }

    function setTextboxValue(el, value) {
        if (!el) return;
        if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
            el.value = value;
            el.dispatchEvent(new Event('input',  { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
            el.innerText = value;
            el.dispatchEvent(new InputEvent('input', { bubbles: true }));
        }
    }

    /** Inject the ✨ Flavour button and ↩ Undo button next to the textbox's parent container */
    function injectFlavourButton(textbox) {
        if (document.getElementById('ev-flavour-btn')) return;

        // Tracks the text before AI modifies it so the undo button can restore it
        let lastOriginalText = null;

        // ── Flavour button ──────────────────────────────────────────
        const btn = document.createElement('button');
        btn.id          = 'ev-flavour-btn';
        btn.textContent = AI_BUTTON_LABEL;
        btn.title       = 'Use Gemini API to add roleplay flavour to your text';
        btn.style.cssText = `
            display: inline-flex;
            align-items: center;
            gap: 4px;
            margin-left: 6px;
            padding: 4px 10px;
            background: linear-gradient(135deg, #6a3fa0, #9b59b6);
            color: #fff;
            border: none;
            border-radius: 5px;
            cursor: pointer;
            font-size: 0.85em;
            font-weight: bold;
            transition: opacity 0.2s;
            vertical-align: middle;
        `;

        // ── Undo button ─────────────────────────────────────────────
        const undoBtn = document.createElement('button');
        undoBtn.id          = 'ev-undo-btn';
        undoBtn.textContent = '↩ Undo';
        undoBtn.title       = 'Restore your original text before AI flavour was applied';
        undoBtn.style.cssText = `
            display: none;
            align-items: center;
            gap: 4px;
            margin-left: 4px;
            padding: 4px 10px;
            background: linear-gradient(135deg, #555, #888);
            color: #fff;
            border: none;
            border-radius: 5px;
            cursor: pointer;
            font-size: 0.85em;
            font-weight: bold;
            transition: opacity 0.2s;
            vertical-align: middle;
        `;

        undoBtn.addEventListener('mouseenter', () => { undoBtn.style.opacity = '0.85'; });
        undoBtn.addEventListener('mouseleave', () => { undoBtn.style.opacity = '1'; });

        undoBtn.addEventListener('click', () => {
            if (lastOriginalText === null) return;
            const box = findTextbox();
            setTextboxValue(box, lastOriginalText);
            lastOriginalText = null;
            undoBtn.style.display = 'none';
            showToast('↩ Restored original text.', 'info');
        });

        // ── Flavour button logic ────────────────────────────────────
        btn.addEventListener('mouseenter', () => { btn.style.opacity = '0.85'; });
        btn.addEventListener('mouseleave', () => { btn.style.opacity = '1'; });

        btn.addEventListener('click', async () => {
            const box = findTextbox();
            const raw = getTextboxValue(box).trim();

            if (!raw) {
                showToast('✨ Type something first!', 'warning');
                return;
            }

            if (!getGeminiKey()) {
                showToast('⚠️ No Gemini API key yet — use the 🔑 button in the Feed Summary card to add one.', 'error', 6000);
                return;
            }

            btn.disabled    = true;
            btn.textContent = '⏳ Thinking…';

            try {
                const result = await callGemini(raw);

                if (result) {
                    lastOriginalText      = raw;
                    undoBtn.style.display = 'inline-flex';
                    setTextboxValue(box, result);
                    showToast('✨ Flavour text applied!', 'success');
                } else {
                    showToast('AI returned an empty response. Try again.', 'warning');
                }
            } catch (err) {
                console.error('[Everborne AI] Error:', err);
                showToast(`AI error: ${err.message}`, 'error');
            } finally {
                btn.disabled    = false;
                btn.textContent = AI_BUTTON_LABEL;
            }
        });

        // ── Clear undo state when the post is submitted ─────────────
        function clearUndoState() {
            lastOriginalText = null;
            undoBtn.style.display = 'none';
        }

        const insertTarget = textbox.closest('div, td, li, form') || textbox.parentElement;

        // Listen on the nearest form submit event
        const parentForm = textbox.closest('form');
        if (parentForm) {
            parentForm.addEventListener('submit', clearUndoState);
        }

        // Also catch any submit/post button click inside the same container
        const searchRoot = parentForm || insertTarget;
        searchRoot.querySelectorAll('button.btn-primary.post-btn').forEach(el => {
            el.addEventListener('click', clearUndoState);
        });

        // MutationObserver fallback: catch dynamically-added post buttons
        const submitObserver = new MutationObserver(() => {
            searchRoot.querySelectorAll('button.btn-primary.post-btn').forEach(el => {
                if (!el.dataset.evUndoClear) {
                    el.dataset.evUndoClear = '1';
                    el.addEventListener('click', clearUndoState);
                }
            });
        });
        submitObserver.observe(searchRoot, { childList: true, subtree: true });

        insertTarget.style.position = insertTarget.style.position || 'relative';
        insertTarget.appendChild(btn);
        insertTarget.appendChild(undoBtn);

        console.log('[Everborne AI] Flavour + Undo buttons injected (Gemini API).');
    }

    /** Small transient toast notification */
    function showToast(message, type = 'info', duration = 3000) {
        const colours = { success: '#27ae60', warning: '#f39c12', error: '#e74c3c', info: '#2980b9' };
        const toast = document.createElement('div');
        toast.textContent = message;
        toast.style.cssText = `
            position: fixed;
            bottom: 24px;
            right: 24px;
            z-index: 999999;
            background: ${colours[type] || colours.info};
            color: #fff;
            padding: 10px 16px;
            border-radius: 8px;
            font-size: 0.9em;
            font-weight: bold;
            box-shadow: 0 4px 12px rgba(0,0,0,0.35);
            opacity: 0;
            transition: opacity 0.3s;
            max-width: 340px;
            pointer-events: none;
        `;
        document.body.appendChild(toast);
        requestAnimationFrame(() => { toast.style.opacity = '1'; });
        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 350);
        }, duration);
    }

    /** Wait for the textbox to appear (it may load dynamically) then inject */
    function initFlavourButton() {
        const box = findTextbox();
        if (box) {
            injectFlavourButton(box);
            return;
        }
        const poller = new MutationObserver(() => {
            const b = findTextbox();
            if (b) {
                poller.disconnect();
                injectFlavourButton(b);
            }
        });
        poller.observe(document.body, { childList: true, subtree: true });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initFlavourButton);
    } else {
        initFlavourButton();
    }

    // ────────────────────────────────────────────────────────────────
    //  FEATURE 5 — Sidebar Favourites Menu
    // ────────────────────────────────────────────────────────────────
    (function () {
        const style = document.createElement('style');
        style.id = 'fav-menu-styles';
        style.textContent = `
            .game-menu-item {
                display: flex;
                align-items: center;
                justify-content: space-between;
            }
            .fav-star-btn {
                background: none;
                border: none;
                padding: 0 4px 0 8px;
                cursor: pointer;
                font-size: 0.85rem;
                color: #666;
                line-height: 1;
                flex-shrink: 0;
                transition: color 0.15s;
            }
            .fav-star-btn:hover  { color: #f0c040; }
            .fav-star-btn.active { color: #f0c040; }
            #fav-sidebar-section {
                margin-bottom: 6px;
            }
            #fav-sidebar-section h3 {
                text-align: center;
                font-size: 1rem;
                padding: 6px 0;
                margin: 0 0 4px;
                color: inherit;
            }
            #fav-menu-list .fav-shortcut-item {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 5px 20px;
                cursor: pointer;
            }
            #fav-menu-list .fav-shortcut-item:hover {
                background: rgba(255,255,255,0.06);
            }
            #fav-menu-list .fav-shortcut-item .fav-label {
                flex: 1;
            }
            #fav-menu-list .fav-remove-btn {
                background: none;
                border: none;
                padding: 0 0 0 8px;
                cursor: pointer;
                font-size: 0.75rem;
                color: #f0c040;
                flex-shrink: 0;
            }
            #fav-menu-list .fav-remove-btn:hover { color: #e8eaed; }
            #fav-empty-msg {
                padding: 5px 20px;
                font-size: 0.8rem;
                color: #888;
                font-style: italic;
            }
        `;
        document.head.appendChild(style);

        const FAV_KEY = 'everborne_fav_tabs';

        function getFavourites() {
            try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; }
            catch { return []; }
        }
        function saveFavourites(favs) {
            localStorage.setItem(FAV_KEY, JSON.stringify(favs));
        }
        function addFavourite(label, onclick) {
            const favs = getFavourites();
            if (!favs.find(f => f.onclick === onclick)) {
                favs.push({ label, onclick });
                saveFavourites(favs);
            }
        }
        function removeFavourite(onclick) {
            saveFavourites(getFavourites().filter(f => f.onclick !== onclick));
        }
        function isFavourite(onclick) {
            return getFavourites().some(f => f.onclick === onclick);
        }

        function renderFavBar() {
            const favs = getFavourites();
            const list = document.getElementById('fav-menu-list');
            const emptyMsg = document.getElementById('fav-empty-msg');
            if (!list) return;

            list.querySelectorAll('.fav-shortcut-item').forEach(el => el.remove());
            if (emptyMsg) emptyMsg.remove();

            if (favs.length === 0) {
                const msg = document.createElement('li');
                msg.id = 'fav-empty-msg';
                msg.textContent = 'No favourites yet.';
                list.appendChild(msg);
                return;
            }

            favs.forEach(({ label, onclick }) => {
                const li = document.createElement('li');
                li.className = 'list-group-item list-group-item-action fav-shortcut-item';

                const span = document.createElement('span');
                span.className = 'fav-label';
                span.textContent = label;

                const removeBtn = document.createElement('button');
                removeBtn.className = 'fav-remove-btn';
                removeBtn.title = 'Remove from favourites';
                removeBtn.innerHTML = '<i class="fas fa-star"></i>';

                span.addEventListener('click', () => {
                    try { eval(onclick); } catch (e) { console.warn('[Everborne Favs] Action failed:', e); }
                });
                removeBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    removeFavourite(onclick);
                    renderFavBar();
                    updateStars();
                });

                li.appendChild(span);
                li.appendChild(removeBtn);
                list.appendChild(li);
            });
        }

        function buildFavSidebar() {
            const menuH3 = Array.from(document.querySelectorAll('h3'))
                .find(h => h.textContent.trim() === 'Menu');
            if (!menuH3) return;
            if (document.getElementById('fav-sidebar-section')) return;

            const menuBody = menuH3.parentElement;
            const section  = document.createElement('div');
            section.id = 'fav-sidebar-section';

            const heading = document.createElement('h3');
            heading.className = 'text-center game-sidebar-title';
            heading.textContent = '⭐ Favourites';

            const ul = document.createElement('ul');
            ul.id = 'fav-menu-list';
            ul.className = 'list-group game-menu-list';

            section.appendChild(heading);
            section.appendChild(ul);
            menuBody.insertBefore(section, menuH3);
            renderFavBar();
        }

        function addStarsToMenu() {
            document.querySelectorAll('a.game-menu-item').forEach(a => {
                if (a.querySelector('.fav-star-btn')) return;
                const onclickVal = a.getAttribute('onclick') || '';
                const label = a.querySelector('p')?.textContent.trim() || a.textContent.trim();

                const star = document.createElement('button');
                star.className = 'fav-star-btn' + (isFavourite(onclickVal) ? ' active' : '');
                star.title = 'Toggle favourite';
                star.innerHTML = '<i class="fas fa-star"></i>';

                star.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (isFavourite(onclickVal)) {
                        removeFavourite(onclickVal);
                        star.classList.remove('active');
                    } else {
                        addFavourite(label, onclickVal);
                        star.classList.add('active');
                    }
                    renderFavBar();
                });

                a.appendChild(star);
            });
        }

        function updateStars() {
            document.querySelectorAll('a.game-menu-item').forEach(a => {
                const onclickVal = a.getAttribute('onclick') || '';
                const star = a.querySelector('.fav-star-btn');
                if (star) star.classList.toggle('active', isFavourite(onclickVal));
            });
        }

        function initFavMenu() {
            buildFavSidebar();
            addStarsToMenu();
        }

        initFavMenu();

        const sidebarRoot = document.querySelector('.col-12.col-lg-2.order-1');
        if (sidebarRoot) {
            new MutationObserver(() => {
                if (!document.getElementById('fav-sidebar-section')) initFavMenu();
            }).observe(sidebarRoot, { childList: true, subtree: true });
        }
    })();

    // ────────────────────────────────────────────────────────────────
    //  FEATURE 6 — Map Tile Tracker
    // ────────────────────────────────────────────────────────────────
    (function () {
        function getMapData() {
            try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; }
            catch { return {}; }
        }

        function saveMapData(data) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        }

        function getGithubToken() {
            return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
        }

        function setGithubToken(token) {
            if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
            else localStorage.removeItem(TOKEN_STORAGE_KEY);
        }

        function tileIdToXY(id) {
            return { x: (id - 1) % ROW_WIDTH, y: Math.floor((id - 1) / ROW_WIDTH) };
        }

        function parseTileId(decoded) {
            const idPart = decoded.split('|')[0];
            const rawId = idPart.includes(':') ? idPart.split(':').pop() : idPart;
            return parseInt(rawId, 10);
        }

        function scanTiles() {
            const map = getMapData();
            let updated = false;

            document.querySelectorAll('.tile-wrap').forEach(wrap => {
                const img = wrap.querySelector('img.tile-img');
                if (!img) return;

                let token;
                try {
                    token = new URL(img.src, location.origin).searchParams.get('id');
                } catch { return; }
                if (!token) return;

                let decoded;
                try { decoded = atob(token); } catch { return; }

                const id = parseTileId(decoded);
                if (isNaN(id)) return;

                const label = wrap.querySelector('.tile-bar__text')?.textContent.trim() || '';

                if (!map[id]) {
                    const { x, y } = tileIdToXY(id);
                    map[id] = { id, x, y, token, imgSrc: img.src, label, seen: Date.now(),
                                labelUpdated: label ? Date.now() : 0 };
                    updated = true;
                } else if (label && map[id].label !== label) {
                    map[id].label        = label;
                    map[id].labelUpdated = Date.now();
                    updated = true;
                }
            });

            if (updated) { saveMapData(map); syncGist(); }
            injectMapButton();
        }

        function scanWatchtowerTiles() {
            const map = getMapData();
            let updated = false;

            document.querySelectorAll('.wt-tile-btn[data-tile-obf]').forEach(btn => {
                const token = btn.getAttribute('data-tile-obf');
                if (!token) return;

                let decoded;
                try { decoded = atob(token); } catch { return; }

                const id = parseTileId(decoded);
                if (isNaN(id) || map[id]) return;

                const { x, y } = tileIdToXY(id);
                const imgSrc = `https://www.everborne.com/tile.php?id=${encodeURIComponent(token)}`;
                map[id] = { id, x, y, token, imgSrc, label: '', seen: Date.now(), labelUpdated: 0 };
                updated = true;
            });

            if (updated) { saveMapData(map); syncGist(); }
        }

        async function gistRequest(method, body) {
            const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
                method,
                headers: {
                    'Authorization': `token ${getGithubToken()}`,
                    'Content-Type': 'application/json',
                    'Accept': 'application/vnd.github.v3+json'
                },
                body: body ? JSON.stringify(body) : undefined
            });
            if (!res.ok) throw new Error(`Gist API ${res.status}`);
            return res.json();
        }

        function mergeTiles(remote, local) {
            const merged = {};
            const allIds = new Set([...Object.keys(remote), ...Object.keys(local)]);
            allIds.forEach(id => {
                if (!remote[id]) { merged[id] = local[id];   return; }
                if (!local[id])  { merged[id] = remote[id];  return; }
                // Both have the tile — combine, then resolve label by timestamp
                merged[id] = Object.assign({}, remote[id], local[id]);
                const remoteTs = remote[id].labelUpdated || 0;
                const localTs  = local[id].labelUpdated  || 0;
                if (remoteTs > localTs) {
                    merged[id].label        = remote[id].label;
                    merged[id].labelUpdated = remote[id].labelUpdated;
                }
            });
            return merged;
        }

        async function pullGist() {
            if (!getGithubToken()) return;
            try {
                const gist = await gistRequest('GET');
                const content = gist.files?.['everborne_map.json']?.content || '{}';
                const remote = JSON.parse(content);
                const local = getMapData();
                const merged = mergeTiles(remote, local);
                saveMapData(merged);
                console.log(`[Everborne Map] Pulled — remote: ${Object.keys(remote).length}, merged total: ${Object.keys(merged).length}`);
            } catch (e) {
                console.error('[Everborne Map] Pull failed:', e.message);
            }
        }

        let syncing = false;
        async function syncGist() {
            if (!getGithubToken() || syncing) return false;
            syncing = true;
            try {
                const gist = await gistRequest('GET');
                const content = gist.files?.['everborne_map.json']?.content || '{}';
                const remote = JSON.parse(content);
                const local = getMapData();
                const merged = mergeTiles(remote, local);
                saveMapData(merged);
                await gistRequest('PATCH', {
                    files: { 'everborne_map.json': { content: JSON.stringify(merged) } }
                });
                console.log(`[Everborne Map] Synced — ${Object.keys(merged).length} tiles total (remote: ${Object.keys(remote).length}, local: ${Object.keys(local).length})`);
                return true;
            } catch (e) {
                console.error('[Everborne Map] Sync failed:', e.message);
                return false;
            } finally {
                syncing = false;
            }
        }

        // One-way pull that overwrites local data with exactly what's in the
        // gist (no merge) — use to inspect/undo local drift from a bad merge.
        async function forcePullGist() {
            if (!getGithubToken()) return false;
            try {
                const gist = await gistRequest('GET');
                const content = gist.files?.['everborne_map.json']?.content || '{}';
                const remote = JSON.parse(content);
                saveMapData(remote);
                console.log(`[Everborne Map] Force pulled — ${Object.keys(remote).length} tiles (local overwritten).`);
                return true;
            } catch (e) {
                console.error('[Everborne Map] Force pull failed:', e.message);
                return false;
            }
        }

        // One-way push that overwrites the gist with exactly the given data
        // (no merge) — needed for deletions, since mergeTiles() only unions
        // and would otherwise resurrect a remote tile that was deleted locally.
        async function forcePushGist(data) {
            if (!getGithubToken()) return false;
            try {
                await gistRequest('PATCH', {
                    files: { 'everborne_map.json': { content: JSON.stringify(data) } }
                });
                console.log(`[Everborne Map] Force pushed — ${Object.keys(data).length} tiles (remote overwritten).`);
                return true;
            } catch (e) {
                console.error('[Everborne Map] Force push failed:', e.message);
                return false;
            }
        }

        // Re-inject the map button whenever .map-grid appears in the DOM;
        // also scan watchtower tiles whenever .wt-grid-wrap appears
        let wtGridKnown = null;
        new MutationObserver(() => {
            if (document.querySelector('.map-grid') && !document.getElementById('eb-map-btn')) {
                injectMapButton();
            }
            const wtGrid = document.querySelector('.wt-grid-wrap');
            if (wtGrid && wtGrid !== wtGridKnown) {
                wtGridKnown = wtGrid;
                scanWatchtowerTiles();
                new MutationObserver(() => scanWatchtowerTiles())
                    .observe(wtGrid, { childList: true, subtree: true });
            }
        }).observe(document.body, { childList: true, subtree: true });

        function initMapTracker() {
            const tab1 = document.getElementById('tab-1');
            if (!tab1) { setTimeout(initMapTracker, 1000); return; }

            scanTiles();

            // Re-attach observer if #tab-1 is replaced entirely by jQuery
            let tab1Observer = new MutationObserver(() => scanTiles());
            tab1Observer.observe(tab1, { childList: true, subtree: true });

            new MutationObserver(() => {
                const newTab1 = document.getElementById('tab-1');
                if (newTab1 && newTab1 !== tab1) {
                    tab1Observer.disconnect();
                    tab1Observer = new MutationObserver(() => scanTiles());
                    tab1Observer.observe(newTab1, { childList: true, subtree: true });
                    scanTiles();
                }
            }).observe(tab1.parentElement || document.body, { childList: true });

            pullGist().then(() => scanTiles());
            // Periodic safety-net sync with random jitter to reduce collision chance
            const scheduleSync = () => setTimeout(() => { syncGist(); scheduleSync(); },
                SYNC_INTERVAL_MS + Math.random() * 30000);
            scheduleSync();

            console.log('[Everborne Map] Tracker initialized.');
        }

        // ── Map viewer ───────────────────────────────────────────────
        const TILE_DISPLAY_SIZE = 40;

        function showMap() {
            document.getElementById('eb-map-overlay')?.remove();

            const data = getMapData();
            const tiles = Object.values(data);
            if (!tiles.length) { showToast('No tiles explored yet.', 'info'); return; }

            let minX = Math.min(...tiles.map(t => t.x));
            let maxX = Math.max(...tiles.map(t => t.x));
            let minY = Math.min(...tiles.map(t => t.y));
            let maxY = Math.max(...tiles.map(t => t.y));
            let cols = maxX - minX + 1;
            let rows = maxY - minY + 1;

            // Auto-fit: pick the largest tile size that fits the full explored grid
            // in the available viewport, clamped to the same range as manual zoom.
            const TILE_MIN = 12, TILE_MAX = 75;
            const availW = window.innerWidth  - 64;   // horizontal padding allowance
            const availH = window.innerHeight - 120;  // header + padding allowance
            const autoTileSize = Math.max(TILE_MIN, Math.min(TILE_MAX,
                Math.floor(Math.min(availW / cols, availH / rows))
            ));

            const overlay = document.createElement('div');
            overlay.id = 'eb-map-overlay';
            overlay.style.cssText = `
                position: fixed; inset: 0; z-index: 9999999;
                background: rgba(0,0,0,0.88);
                display: flex; flex-direction: column;
                align-items: center; padding: 16px; box-sizing: border-box;
            `;
            overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

            // Header
            const header = document.createElement('div');
            header.style.cssText = `
                width: 100%; max-width: 1400px;
                display: flex; align-items: center; justify-content: space-between;
                margin-bottom: 10px; color: #aaa; font-family: monospace; font-size: 0.85em;
            `;

            const title = document.createElement('span');
            title.textContent = `🗺 Explored Map — ${tiles.length} tiles  |  X: ${minX}–${maxX}  Y: ${minY}–${maxY}`;

            const btnStyle = `
                background: #333; color: #fff; border: 1px solid #555;
                border-radius: 4px; padding: 2px 10px; cursor: pointer;
                font-size: 1em; margin-left: 6px;
            `;
            // Re-reads local storage and re-renders the grid/title after any
            // pull/push/delete so the open overlay reflects the new state.
            function refreshMapView() {
                const refreshed = Object.values(getMapData());
                tiles.length = 0;
                tiles.push(...refreshed);
                if (tiles.length) {
                    minX = Math.min(...tiles.map(t => t.x));
                    maxX = Math.max(...tiles.map(t => t.x));
                    minY = Math.min(...tiles.map(t => t.y));
                    maxY = Math.max(...tiles.map(t => t.y));
                    cols = maxX - minX + 1;
                    rows = maxY - minY + 1;
                }
                title.textContent = `🗺 Explored Map — ${tiles.length} tiles  |  X: ${minX}–${maxX}  Y: ${minY}–${maxY}`;
                renderMap();
            }

            const zoomOut = document.createElement('button');
            zoomOut.textContent = '−'; zoomOut.style.cssText = btnStyle;
            const zoomIn = document.createElement('button');
            zoomIn.textContent = '+'; zoomIn.style.cssText = btnStyle;
            const syncBtn = document.createElement('button');
            syncBtn.textContent = '⟳ Force Sync';
            syncBtn.style.cssText = btnStyle;
            const pullBtn = document.createElement('button');
            pullBtn.textContent = '⬇ Force Pull';
            pullBtn.title = 'Overwrite local map with gist contents (no merge)';
            pullBtn.style.cssText = btnStyle;
            const closeBtn = document.createElement('button');
            closeBtn.textContent = '✕ Close';
            closeBtn.style.cssText = `
                background: #c0392b; color: #fff; border: none;
                border-radius: 4px; padding: 4px 12px; cursor: pointer;
                font-size: 0.85em; font-weight: bold; margin-left: 12px;
            `;
            closeBtn.addEventListener('click', () => overlay.remove());

            syncBtn.addEventListener('click', async () => {
                if (syncBtn.disabled) return;
                syncBtn.disabled = true;
                syncBtn.textContent = '⟳ Syncing…';
                try {
                    const ok = await syncGist();
                    refreshMapView();
                    showToast(ok ? 'Map synced with gist.' : 'Map sync failed.', ok ? 'success' : 'error');
                } catch (e) {
                    showToast('Map sync failed.', 'error');
                } finally {
                    syncBtn.disabled = false;
                    syncBtn.textContent = '⟳ Force Sync';
                }
            });

            pullBtn.addEventListener('click', async () => {
                if (pullBtn.disabled) return;
                if (!confirm('This will overwrite your local map with exactly what\'s in the gist, discarding any local-only tiles or labels. Continue?')) return;
                pullBtn.disabled = true;
                pullBtn.textContent = '⬇ Pulling…';
                try {
                    const ok = await forcePullGist();
                    refreshMapView();
                    showToast(ok ? 'Local map overwritten from gist.' : 'Force pull failed.', ok ? 'success' : 'error');
                } catch (e) {
                    showToast('Force pull failed.', 'error');
                } finally {
                    pullBtn.disabled = false;
                    pullBtn.textContent = '⬇ Force Pull';
                }
            });

            const controls = document.createElement('div');
            controls.style.display = 'flex';
            controls.style.alignItems = 'center';
            [zoomOut, zoomIn, syncBtn, pullBtn, closeBtn].forEach(b => controls.appendChild(b));
            header.appendChild(title);
            header.appendChild(controls);

            // Scrollable map container
            const scroller = document.createElement('div');
            scroller.style.cssText = `
                flex: 1; overflow: auto; width: 100%; max-width: 1400px;
                background: #111; border-radius: 8px; border: 1px solid #333;
            `;

            const mapEl = document.createElement('div');
            mapEl.style.cssText = 'position: relative; background: #1a1a1a;';

            let tileSize = autoTileSize;

            function makeLabelBar(text) {
                const lbl = document.createElement('div');
                lbl.className = 'eb-tile-label';
                lbl.textContent = text;
                lbl.style.cssText = `
                    position: absolute; top: 0; left: 0; right: 0;
                    background: rgba(0,0,0,0.6); color: #fff;
                    font-family: sans-serif;
                    font-size: ${Math.max(7, tileSize * 0.18)}px;
                    line-height: 1.2; padding: 1px 2px;
                    white-space: nowrap; overflow: hidden;
                    text-overflow: ellipsis; pointer-events: none;
                `;
                return lbl;
            }

            function showEditPopover(cell, tile) {
                document.getElementById('eb-map-edit-popover')?.remove();

                const popover = document.createElement('div');
                popover.id = 'eb-map-edit-popover';
                popover.style.cssText = `
                    position: fixed; z-index: 10000000;
                    background: #1e2a3a; border: 1px solid #4a90d9;
                    border-radius: 6px; padding: 10px; min-width: 220px;
                    box-shadow: 0 4px 16px rgba(0,0,0,0.6);
                    font-family: monospace; font-size: 0.85em; color: #ccc;
                `;

                const rect = cell.getBoundingClientRect();
                popover.style.left = `${Math.min(rect.right + 8, window.innerWidth - 240)}px`;
                popover.style.top  = `${Math.min(rect.top, window.innerHeight - 110)}px`;

                const info = document.createElement('div');
                info.style.cssText = 'margin-bottom: 6px; font-size: 0.8em; color: #888;';
                info.textContent = `ID: ${tile.id}  (${tile.x}, ${tile.y})`;

                const input = document.createElement('input');
                input.type = 'text';
                input.value = tile.label || '';
                input.placeholder = 'Enter label…';
                input.style.cssText = `
                    display: block; width: 100%; box-sizing: border-box;
                    background: #111; border: 1px solid #555; border-radius: 4px;
                    color: #fff; padding: 4px 8px; font-size: 0.9em;
                    margin-bottom: 8px; outline: none;
                `;

                const btnRow = document.createElement('div');
                btnRow.style.cssText = 'display: flex; gap: 6px; justify-content: flex-end;';

                const cancelBtn = document.createElement('button');
                cancelBtn.textContent = 'Cancel';
                cancelBtn.style.cssText = `
                    background: #333; color: #aaa; border: 1px solid #555;
                    border-radius: 4px; padding: 3px 10px; cursor: pointer; font-size: 0.85em;
                `;
                cancelBtn.addEventListener('click', () => popover.remove());

                const saveBtn = document.createElement('button');
                saveBtn.textContent = 'Save';
                saveBtn.style.cssText = `
                    background: #1a4a8a; color: #fff; border: 1px solid #4a90d9;
                    border-radius: 4px; padding: 3px 10px; cursor: pointer;
                    font-size: 0.85em; font-weight: bold;
                `;

                saveBtn.addEventListener('click', () => {
                    const newLabel = input.value.trim();
                    const map = getMapData();
                    if (map[tile.id]) {
                        map[tile.id].label        = newLabel;
                        map[tile.id].labelUpdated = Date.now();
                        saveMapData(map);
                        tile.label        = newLabel;
                        tile.labelUpdated = map[tile.id].labelUpdated;
                    }
                    cell.title = `${newLabel}  ID: ${tile.id}  (${tile.x}, ${tile.y})`.trim();
                    cell.querySelector('.eb-tile-label')?.remove();
                    if (newLabel) cell.appendChild(makeLabelBar(newLabel));
                    popover.remove();
                    syncGist();
                });

                const deleteBtn = document.createElement('button');
                deleteBtn.textContent = 'Delete';
                deleteBtn.style.cssText = `
                    background: #5a1e1e; color: #ff8080; border: 1px solid #c0392b;
                    border-radius: 4px; padding: 3px 10px; cursor: pointer;
                    font-size: 0.85em; font-weight: bold; margin-right: auto;
                `;
                deleteBtn.addEventListener('click', async () => {
                    if (!confirm(`Delete tile ${tile.id} (${tile.x}, ${tile.y}) from the map and gist? This cannot be undone.`)) return;
                    deleteBtn.disabled = true;
                    deleteBtn.textContent = 'Deleting…';
                    const map = getMapData();
                    delete map[tile.id];
                    saveMapData(map);
                    const idx = tiles.indexOf(tile);
                    if (idx !== -1) tiles.splice(idx, 1);
                    cell.remove();
                    popover.remove();
                    const ok = await forcePushGist(map);
                    title.textContent = `🗺 Explored Map — ${tiles.length} tiles  |  X: ${minX}–${maxX}  Y: ${minY}–${maxY}`;
                    showToast(ok ? `Tile ${tile.id} deleted.` : 'Deleted locally, but gist push failed.', ok ? 'success' : 'error');
                });

                input.addEventListener('keydown', e => {
                    if (e.key === 'Enter')  saveBtn.click();
                    if (e.key === 'Escape') popover.remove();
                });

                [info, input, btnRow].forEach(el => popover.appendChild(el));
                btnRow.appendChild(deleteBtn);
                btnRow.appendChild(cancelBtn);
                btnRow.appendChild(saveBtn);
                document.body.appendChild(popover);
                input.focus();
                input.select();

                setTimeout(() => {
                    document.addEventListener('click', function handler(e) {
                        if (!popover.contains(e.target)) {
                            popover.remove();
                            document.removeEventListener('click', handler);
                        }
                    });
                }, 0);
            }

            function renderMap() {
                mapEl.innerHTML = '';
                mapEl.style.width  = `${cols * tileSize}px`;
                mapEl.style.height = `${rows * tileSize}px`;
                tiles.forEach(tile => {
                    const cell = document.createElement('div');
                    cell.title = `${tile.label || ''}  ID: ${tile.id}  (${tile.x}, ${tile.y})`.trim();
                    cell.style.cssText = `
                        position: absolute;
                        left: ${(tile.x - minX) * tileSize}px;
                        top:  ${(tile.y - minY) * tileSize}px;
                        width: ${tileSize}px; height: ${tileSize}px;
                        overflow: hidden; cursor: pointer;
                        border: 1px solid #000; box-sizing: border-box;
                    `;

                    const img = document.createElement('img');
                    img.src = tile.imgSrc;
                    img.style.cssText = `
                        display: block; width: 100%; height: 100%;
                        image-rendering: pixelated; pointer-events: none;
                    `;
                    cell.appendChild(img);

                    if (tile.label) cell.appendChild(makeLabelBar(tile.label));

                    cell.addEventListener('click', e => {
                        e.stopPropagation();
                        showEditPopover(cell, tile);
                    });

                    mapEl.appendChild(cell);
                });
            }

            renderMap();
            zoomIn.addEventListener('click',  () => { tileSize = Math.min(tileSize + 8, TILE_MAX); renderMap(); });
            zoomOut.addEventListener('click', () => { tileSize = Math.max(tileSize - 8, TILE_MIN); renderMap(); });

            scroller.appendChild(mapEl);
            overlay.appendChild(header);
            overlay.appendChild(scroller);
            document.body.appendChild(overlay);

            // Centre scroll on load
            requestAnimationFrame(() => {
                scroller.scrollLeft = (mapEl.offsetWidth  - scroller.clientWidth)  / 2;
                scroller.scrollTop  = (mapEl.offsetHeight - scroller.clientHeight) / 2;
            });
        }

        function openTokenSettings() {
            if (document.getElementById('eb-token-modal')) return;

            const overlay = document.createElement('div');
            overlay.id = 'eb-token-modal';
            overlay.style.cssText = `
                position: fixed; inset: 0; z-index: 999999;
                background: rgba(0,0,0,0.6);
                display: flex; align-items: center; justify-content: center;
            `;
            overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

            const box = document.createElement('div');
            box.style.cssText = `
                background: #1a1a2e; border: 1px solid rgba(255,255,255,0.1);
                border-radius: 6px; padding: 16px; width: 280px;
                font-family: monospace; color: #e0e0e0;
            `;
            box.innerHTML = `
                <div style="font-weight:bold; margin-bottom:8px;">Map Sync Token</div>
                <div style="font-size:0.75rem; margin-bottom:8px; opacity:0.8;">
                    Paste a GitHub personal access token with <b>gist</b> scope.
                    Stored only in this browser's local storage — never shared or committed.
                </div>
            `;

            const input = document.createElement('input');
            input.type = 'password';
            input.placeholder = 'ghp_...';
            input.value = getGithubToken();
            input.style.cssText = `
                width: 100%; box-sizing: border-box; padding: 6px;
                margin-bottom: 10px; background: #16213e; border: 1px solid rgba(255,255,255,0.2);
                border-radius: 4px; color: #e0e0e0; font-family: monospace;
            `;
            box.appendChild(input);

            const row = document.createElement('div');
            row.style.cssText = 'display:flex; gap:8px; justify-content:flex-end;';

            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.textContent = 'Cancel';
            cancelBtn.style.cssText = `
                padding: 5px 10px; background: transparent; border: 1px solid rgba(255,255,255,0.2);
                border-radius: 4px; color: #e0e0e0; cursor: pointer; font-family: monospace;
            `;
            cancelBtn.addEventListener('click', () => overlay.remove());

            const saveBtn = document.createElement('button');
            saveBtn.type = 'button';
            saveBtn.textContent = 'Save';
            saveBtn.style.cssText = `
                padding: 5px 10px; background: rgb(26, 42, 58); border: 1px solid rgb(74, 144, 217);
                border-radius: 4px; color: rgb(74, 144, 217); font-weight: bold; cursor: pointer; font-family: monospace;
            `;
            saveBtn.addEventListener('click', () => {
                setGithubToken(input.value);
                overlay.remove();
                const tokenBtn = document.getElementById('eb-token-btn');
                if (tokenBtn) tokenBtn.textContent = getGithubToken() ? '🔑 Sync Token' : '🔑 Set Sync Token (required)';
                pullGist().then(() => scanTiles());
            });

            row.appendChild(cancelBtn);
            row.appendChild(saveBtn);
            box.appendChild(row);
            overlay.appendChild(box);
            document.body.appendChild(overlay);
            input.focus();
        }

        function injectMapButton() {
            if (document.getElementById('eb-map-btn')) return;
            const mapGrid = document.querySelector('.map-grid');
            if (!mapGrid) return;
            const btn = document.createElement('button');
            btn.id = 'eb-map-btn';
            btn.type = 'button';
            btn.textContent = 'Show Full Map';
            btn.style.cssText = `
                display: block; width: 100%; margin-top: 6px;
                padding: 5px 10px;
                background: rgb(26, 42, 58); border: 1px solid rgb(74, 144, 217);
                border-radius: 4px; color: rgb(74, 144, 217);
                font-size: 0.8rem; font-family: monospace;
                font-weight: bold; cursor: pointer;
            `;
            btn.addEventListener('click', showMap);
            mapGrid.insertAdjacentElement('afterend', btn);

            const tokenBtn = document.createElement('button');
            tokenBtn.id = 'eb-token-btn';
            tokenBtn.type = 'button';
            tokenBtn.textContent = getGithubToken() ? '🔑 Sync Token' : '🔑 Set Sync Token (required)';
            tokenBtn.style.cssText = `
                display: block; width: 100%; margin-top: 4px;
                padding: 4px 10px;
                background: rgb(26, 42, 58); border: 1px solid rgba(255,255,255,0.15);
                border-radius: 4px; color: #e0e0e0;
                font-size: 0.7rem; font-family: monospace;
                cursor: pointer;
            `;
            tokenBtn.addEventListener('click', openTokenSettings);
            btn.insertAdjacentElement('afterend', tokenBtn);
        }

        window.ebMap = {
            data:    () => getMapData(),
            stats:   () => {
                const d = getMapData();
                const ids = Object.keys(d).map(Number);
                if (!ids.length) return { total: 0 };
                const xs = ids.map(id => d[id].x);
                const ys = ids.map(id => d[id].y);
                return {
                    total:  ids.length,
                    minId:  Math.min(...ids),
                    maxId:  Math.max(...ids),
                    xRange: [Math.min(...xs), Math.max(...xs)],
                    yRange: [Math.min(...ys), Math.max(...ys)]
                };
            },
            sync:    () => syncGist(),
            pull:    () => pullGist(),
            showMap: () => showMap(),
            setToken: (t) => setGithubToken(t),
            hasToken: () => !!getGithubToken()
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initMapTracker);
        } else {
            initMapTracker();
        }
    })();

    // ────────────────────────────────────────────────────────────────
    //  FEATURE 7 — SGT ETA on Gather Window
    // ────────────────────────────────────────────────────────────────
    (() => {
        const gatherHoursRegex = /(\d+)\s*h(?:ours?)?/i;
        const gatherMinsRegex  = /(\d+)\s*m(?:in(?:utes?)?)?/i;

        function renderGatherSGT(el) {
            // Read only the raw text node so our injected span doesn't pollute the parse
            const textNode = Array.from(el.childNodes).find(n => n.nodeType === Node.TEXT_NODE);
            const text = textNode ? textNode.textContent.trim() : '';

            el.querySelectorAll('.sgt-eta').forEach(e => e.remove());
            if (!text) return;

            const hMatch = text.match(gatherHoursRegex);
            const mMatch = text.match(gatherMinsRegex);
            if (!hMatch && !mMatch) return;

            const hours   = hMatch ? parseInt(hMatch[1]) : 0;
            const minutes = mMatch ? parseInt(mMatch[1]) : 0;
            if (hours === 0 && minutes === 0) return;

            const arrival = new Date(Date.now() + hours * 3_600_000 + minutes * 60_000);
            const sgtTime = arrival.toLocaleTimeString('en-SG', {
                timeZone: 'Asia/Singapore',
                hour: '2-digit', minute: '2-digit', hour12: true
            });

            const eta = document.createElement('span');
            eta.className = 'sgt-eta';
            eta.style.cssText = 'color: white; font-weight: bold; margin-left: 5px; pointer-events: none;';
            eta.innerText = `(SGT: ${sgtTime})`;
            el.appendChild(eta);
        }

        function attachSingleGatherEl(el) {
            if (el.dataset.ebGatherSgt) return;
            el.dataset.ebGatherSgt = '1';
            renderGatherSGT(el);
            const obs = new MutationObserver(() => {
                obs.disconnect();
                renderGatherSGT(el);
                obs.observe(el, { childList: true, characterData: true, subtree: true });
            });
            obs.observe(el, { childList: true, characterData: true, subtree: true });
        }

        new MutationObserver(mutations => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (!(node instanceof HTMLElement)) continue;
                    if (node.id?.startsWith('gat_est_ln')) {
                        attachSingleGatherEl(node);
                    }
                    node.querySelectorAll('[id^="gat_est_ln"]').forEach(attachSingleGatherEl);
                }
            }
        }).observe(document.body, { childList: true, subtree: true });

        console.log('[Everborne Gather] SGT ETA ready.');
    })();

    // ────────────────────────────────────────────────────────────────
    //  FEATURE 8 — SGT ETA on Craft Window
    // ────────────────────────────────────────────────────────────────
    (() => {
        const craftTimeRegex = /(?:(\d+)h)?\s*(?:(\d+)m)?/;

        function getOrCreateCraftSgtSibling(el) {
            const next = el.nextElementSibling;
            if (next?.classList.contains('eb-craft-sgt')) return next;
            const sgt = document.createElement('span');
            sgt.className = 'eb-craft-sgt sgt-eta';
            sgt.style.cssText = 'color: white; font-weight: bold; margin-left: 5px; pointer-events: none;';
            el.insertAdjacentElement('afterend', sgt);
            return sgt;
        }

        function renderCraftSGT(el) {
            // Read only the game's text — never write into el to avoid feedback loops
            const text = el.textContent.trim();
            const sgtEl = getOrCreateCraftSgtSibling(el);

            const match = text.match(craftTimeRegex);
            if (!match || (!match[1] && !match[2])) {
                sgtEl.textContent = '';
                return;
            }

            const hours   = parseInt(match[1] || '0');
            const minutes = parseInt(match[2] || '0');
            if (hours === 0 && minutes === 0) {
                sgtEl.textContent = '';
                return;
            }

            const arrival = new Date(Date.now() + hours * 3_600_000 + minutes * 60_000);
            const sgtTime = arrival.toLocaleTimeString('en-SG', {
                timeZone: 'Asia/Singapore',
                hour: '2-digit', minute: '2-digit', hour12: true
            });
            sgtEl.textContent = `(SGT: ${sgtTime})`;
        }

        function attachCraftObserver(el) {
            if (el.dataset.ebCraftSgt) return;
            el.dataset.ebCraftSgt = '1';
            renderCraftSGT(el);
            // Watch el for text changes only — we never write to el so no feedback loop
            new MutationObserver(() => renderCraftSGT(el))
                .observe(el, { childList: true, characterData: true, subtree: true });
        }

        new MutationObserver(mutations => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (!(node instanceof HTMLElement)) continue;
                    const el = node.id === 'craft-time-estimate' ? node
                             : node.querySelector?.('#craft-time-estimate');
                    if (el) attachCraftObserver(el);
                }
            }
        }).observe(document.body, { childList: true, subtree: true });

        console.log('[Everborne Craft] SGT ETA ready.');
    })();

    // ────────────────────────────────────────────────────────────────
    //  FEATURE 9 — AI Feed Summary
    // ────────────────────────────────────────────────────────────────
    (() => {

        // ── Post collection — last N posts in the feed, newest-first ──────
        function collectRecentPosts(container, count) {
            const posts = Array.from(container.children).filter(el => el.matches('[data-feed-kind="post"]'));
            return count > 0 ? posts.slice(0, count) : posts;
        }

        // ── Post collection — everything since the game's own last-seen marker ──
        function isDividerUsable(el) {
            if (!el.classList.contains('event-last-seen-divider')) return false;
            const style = getComputedStyle(el);
            return style.display !== 'none' && style.visibility !== 'hidden';
        }

        // Returns null (not an empty array) when no usable marker exists, so the
        // caller can distinguish "nothing to do" from "marker found, 0 posts before it".
        function collectPostsSinceLastSeen(container) {
            const children = Array.from(container.children); // DOM order = newest-first
            const dividerIndex = children.findIndex(isDividerUsable);
            if (dividerIndex === -1) return null;
            return children.slice(0, dividerIndex).filter(el => el.matches('[data-feed-kind="post"]'));
        }

        // Every AI request in the feed summary goes through here (Gemini only).
        // "High demand" (503) is Google being busy, not a rate limit, so retry with growing pauses
        const AI_RETRY_WAITS_MS = [8000, 15000, 25000, 40000];
        async function promptFeedSummary(text, opts = {}) {
            if (!getGeminiKey()) throw new Error('No Gemini API key — use the 🔑 button to add one.');
            for (let attempt = 0; ; attempt++) {
                try {
                    return await geminiGenerate({
                        system: opts.system || FEED_SUMMARY_SYSTEM_PROMPT,
                        text, temperature: 0.3, maxTokens: opts.maxTokens || 1024, json: opts.json,
                    });
                } catch (e) {
                    const msg = (e && e.message) || '';
                    gLog(`Gemini attempt ${attempt + 1} failed:`, msg);
                    if (attempt >= AI_RETRY_WAITS_MS.length || /api key|leak|permission|not valid|invalid argument/i.test(msg)) throw e;
                    opts.onRetry?.(attempt + 1, AI_RETRY_WAITS_MS.length);
                    await new Promise(r => setTimeout(r, AI_RETRY_WAITS_MS[attempt]));
                }
            }
        }

        // ── Chunking — chunk-and-combine, never silently drop old posts ──
        function buildChunks(postTexts, limit) {
            const chunks = [];
            let current = [], currentLen = 0;
            for (const text of postTexts) {
                const len = text.length + 2;
                if (current.length && currentLen + len > limit) {
                    chunks.push(current);
                    current = [];
                    currentLen = 0;
                }
                if (len > limit) {
                    chunks.push([text.slice(0, limit - 20) + '… [truncated]']);
                    continue;
                }
                current.push(text);
                currentLen += len;
            }
            if (current.length) chunks.push(current);
            return chunks;
        }

        function summarizeChunk(chunkText, index, total) {
            const label = total > 1 ? `Part ${index + 1} of ${total} (chronological order):\n\n` : '';
            return promptFeedSummary(`${label}${chunkText}`);
        }

        function combineSummaries(partials) {
            const combined = partials.map((s, i) => `Summary ${i + 1}:\n${s}`).join('\n\n');
            return promptFeedSummary(
                `Combine these ${partials.length} partial summaries (already in chronological order) into a single unified summary:\n\n${combined}`
            );
        }

        // `cache` keeps finished parts between attempts, so a retry resumes at the part that failed
        async function summarizeTexts(postTexts, onProgress, cache = { partials: [] }) {
            if (!postTexts.length) return null;

            const chunks = buildChunks(postTexts, FEED_SUMMARY_CHUNK_CHAR_LIMIT);
            if (chunks.length === 1) return summarizeChunk(chunks[0].join('\n\n'), 0, 1);

            if (cache.total !== chunks.length) cache.partials = [];
            cache.total = chunks.length;
            for (let i = 0; i < chunks.length; i++) {
                if (cache.partials[i]) continue;
                onProgress?.(i + 1, chunks.length);
                if (i > 0) await new Promise(r => setTimeout(r, 4000));
                try {
                    cache.partials[i] = await summarizeChunk(chunks[i].join('\n\n'), i, chunks.length);
                } catch (e) {
                    e.partFailed = i + 1;
                    throw e;
                }
            }
            return combineSummaries(cache.partials);
        }

        // ── Remember the last-seen position across page reloads ──────────
        // The game drops its divider on refresh, so while it is visible we store the
        // id of the newest post you had already seen (the first post below it).
        const LAST_SEEN_STORE_KEY = 'eb_last_seen_post_id';

        function postIdOf(el) {
            const card = el.matches('.event-card') ? el : el.querySelector('.event-card');
            return card?.getAttribute('data-event-list-id') || null;
        }

        function rememberLastSeen() {
            const container = getEventsContainer();
            if (!container) return;
            const children = Array.from(container.children);
            const idx = children.findIndex(isDividerUsable);
            if (idx === -1) return;
            const firstSeen = children.slice(idx + 1).find(el => el.matches('[data-feed-kind="post"]'));
            const id = firstSeen && postIdOf(firstSeen);
            if (id) localStorage.setItem(LAST_SEEN_STORE_KEY, id);
        }

        // Re-check whenever the feed changes (throttled) instead of polling on a timer
        function watchLastSeen(container) {
            rememberLastSeen();
            let pending = null;
            new MutationObserver(() => {
                if (pending) return;
                pending = setTimeout(() => { pending = null; rememberLastSeen(); }, 500);
            }).observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
        }

        // Posts newer than the remembered one, or null when there is none / it has scrolled out of the feed
        function collectPostsSinceSavedMarker(container) {
            const saved = localStorage.getItem(LAST_SEEN_STORE_KEY);
            if (!saved) return null;
            const children = Array.from(container.children);
            const idx = children.findIndex(el => el.matches('[data-feed-kind="post"]') && postIdOf(el) === saved);
            if (idx === -1) return null;
            return children.slice(0, idx).filter(el => el.matches('[data-feed-kind="post"]'));
        }

        // ── Loading older posts ────────────────────────────────────────────
        // The game loads older posts as you scroll down, so a scope can need posts that
        // aren't in the DOM yet. These helpers scroll the feed to pull them in.
        const LOAD_MAX_MS   = 90000;  // Hard cap on one loading run

        // Every element that could be scrolling the feed: the feed, its scrollable ancestors, and the page itself
        function getScrollables(container, includePage = true) {
            const list = [];
            for (let el = container; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
                const oy = getComputedStyle(el).overflowY;
                if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') list.push(el);
            }
            if (includePage) list.push(document.scrollingElement || document.documentElement);
            return list;
        }
        const isPageScroller = el => el === document.scrollingElement || el === document.documentElement;
        const saveScroll = container => getScrollables(container).map(el => [el, el.scrollTop]);
        const restoreScrollPositions = saved => saved.forEach(([el, top]) => { el.scrollTop = top; });

        const countPostEls = container => container.querySelectorAll('[data-feed-kind="post"]').length;
        const sleep = ms => new Promise(r => setTimeout(r, ms));

        // A "load more" style control, if the game shows one near the feed
        function findLoadMoreButton(container) {
            const scope = container.parentElement || document;
            return Array.from(scope.querySelectorAll('button, a, [role="button"]')).find(el =>
                el.offsetParent !== null && !el.disabled && el.id !== 'events-jump-last-seen' &&
                /\b(load|show|view)\b.*\b(more|older|earlier|previous)\b|\bolder (posts|events)\b/i.test(el.textContent || el.title || ''));
        }

        // Scrolls toward older posts until done() is true, or the feed stops growing. Returns true if done() was met.
        // After each scroll it waits for the game's load to land (child count or scroll height grows) before scrolling again.
        // Only several clear failed attempts in a row are treated as "end of feed".
        const LOAD_WAIT_MS = 5000;     // How long to wait for one scroll to produce new content
        const LOAD_MAX_FAILS = 3;      // Consecutive empty attempts before concluding there is nothing more
        let lastLoadEnd = '';          // 'end' | 'timeout' | '' — why the last loadUntil stopped
        async function loadUntil(container, done, onTick) {
            const t0 = Date.now();
            lastLoadEnd = '';
            let scrollables = getScrollables(container, false);
            const pageMode = scrollables.length === 0;
            if (pageMode) scrollables = getScrollables(container, true);
            const sig = () => container.children.length + ':' + scrollables.map(e => e.scrollHeight).join(',');
            const describe = () => scrollables.map(e => `${e.id ? '#' + e.id : (e.className || e.tagName)}[top ${e.scrollTop}/${e.scrollHeight}, view ${e.clientHeight}]`);
            gLog('Loading older posts. page-scroll fallback:', pageMode, '|', describe(), '| posts:', countPostEls(container));
            let fails = 0, lastPosts = countPostEls(container);
            while (!done()) {
                if (Date.now() - t0 > LOAD_MAX_MS) { lastLoadEnd = 'timeout'; gLog('Loading stopped: time cap'); return false; }
                const before = sig();
                // Scroll in steps like a real wheel so any scroll listener or observer fires, ending at the very bottom
                for (const el of scrollables) {
                    const max = el.scrollHeight - el.clientHeight;
                    el.scrollTop = Math.max(0, max - Math.max(80, el.clientHeight));
                }
                await sleep(80);
                for (const el of scrollables) el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight - 40);
                await sleep(80);
                for (const el of scrollables) el.scrollTop = el.scrollHeight;
                if (pageMode) container.lastElementChild?.scrollIntoView?.({ block: 'end' });
                container.dispatchEvent(new Event('scroll'));
                // Wait for the game's load to land
                const w0 = Date.now();
                let grew = false;
                while (Date.now() - w0 < LOAD_WAIT_MS) {
                    await sleep(150);
                    if (sig() !== before) { grew = true; break; }
                }
                if (grew) {
                    await sleep(250); // let the batch finish rendering
                    fails = 0;
                    const n = countPostEls(container);
                    if (n !== lastPosts) { lastPosts = n; onTick?.(n); }
                    continue;
                }
                fails++;
                const more = findLoadMoreButton(container);
                if (more) { gLog('Clicking load-more control:', (more.textContent || '').trim().slice(0, 40)); more.click(); }
                gLog('No new content after scroll (attempt', fails + '/' + LOAD_MAX_FAILS + ') |', describe());
                if (fails >= LOAD_MAX_FAILS) {
                    lastLoadEnd = 'end';
                    gLog('Loading stopped: end of feed (nothing new after', fails, 'attempts) | last child:', container.lastElementChild?.outerHTML.slice(0, 160));
                    return false;
                }
            }
            return true;
        }

        // Click the game's own "Last seen" jump button and wait for the divider to appear
        async function jumpToLastSeen(container, onTick) {
            const btn = document.getElementById('events-jump-last-seen');
            if (!btn || btn.disabled) { gLog('Last-seen jump button:', btn ? 'disabled' : 'not found'); return false; }
            gLog('Clicking the game\'s last-seen button. mode:', btn.getAttribute('data-jump-mode'));
            btn.click();
            await sleep(400);
            return loadUntil(container, () => Array.from(container.children).some(isDividerUsable), onTick);
        }

        // ── Conversation grouping (manual, button-triggered) ─────────────────
        // Debug trail: every step logs to the console, and the same lines are kept in
        // window.ebGroupDebug so they can be copied with: copy(ebGroupDebug.join('\n'))
        // Status line with a live elapsed-seconds counter, so a slow request visibly keeps working
        function startStatusTimer(card, initialMessage) {
            let base = initialMessage;
            const t0 = Date.now();
            const render = () => setStatus(card, `${base} (${Math.round((Date.now() - t0) / 1000)}s)`);
            render();
            const id = setInterval(render, 1000);
            return { set(msg) { base = msg; render(); }, stop() { clearInterval(id); } };
        }

        window.ebGroupDebug = [];
        function gLog(...args) {
            const line = `[${new Date().toLocaleTimeString()}] ` + args.map(a => {
                if (typeof a === 'string') return a;
                try { return JSON.stringify(a); } catch (e) { return String(a); }
            }).join(' ');
            window.ebGroupDebug.push(line);
            if (window.ebGroupDebug.length > 300) window.ebGroupDebug.shift();
            console.log('[Everborne Group]', ...args);
        }

        const GROUP_BATCH_POSTS   = 60;   // Max posts per grouping request
        const GROUP_BATCH_CHARS   = 7000; // Max snippet characters per grouping request
        const GROUP_SNIPPET_CHARS = 160;  // Characters of each post sent for grouping
        const GROUP_BATCH_DELAY_MS = 6500; // Pause between batches (free tier allows roughly 10 requests/min)

        const GROUP_SYSTEM_PROMPT = `You organise posts from a text-based roleplay game into conversations. You will receive numbered posts in chronological order, formatted as "[number] Author: text". Group together posts that belong to the same conversation, scene or topic.
RULES:
- Replies can arrive hours later and often do not name the person they answer. Use meaning (topic, who was asked what, who was addressed) to match them.
- Posts by different authors who are talking to each other belong in one group. One person narrating their own solo activity (working, travelling, describing a scene) with no one else involved goes in a group titled "Solo / ambient".
- Every post number must appear in exactly one group. Never invent numbers.
- Titles are 2-6 words, plain and descriptive (e.g. "Llama taming trip planning"). If a list of existing group titles is supplied and a post continues one of them, reuse that exact title.
- Output JSON only, exactly: {"groups":[{"title":"...","posts":[1,2,5]}]}`;

        // ── Character name — detected from the page, never hardcoded ──────
        // Fallback when the page panel isn't present: own posts carry data-event-actor="You"
        // with the real name only inside the text, so find the capitalised word that dominates the newest own
        // posts and never appears in lowercase anywhere in the feed (rules out "He", "The"…).
        function detectCharacterName(container) {
            const override = (localStorage.getItem('eb_char_name_override') || '').trim();
            if (override) return override;

            // Primary source: the character panel on the game page (#charStatus h4 span)
            const pageName = document.querySelector('#charStatus h4 span.clickable-text, #charStatus h4 span')?.textContent.trim();
            if (pageName) {
                localStorage.setItem('eb_char_name_detected', pageName);
                return pageName;
            }

            const own = Array.from(container.querySelectorAll('.event-card[data-event-actor="You"]'))
                .filter(c => (c.getAttribute('data-event-type') || '0') === '0')
                .slice(0, 25); // DOM is newest-first, so a recent name change wins
            if (own.length >= 2) {
                const feedText = container.textContent;
                const lowerWords = new Set((feedText.match(/[a-zà-ÿ][\wà-ÿ'’-]*/g) || []).map(w => w.toLowerCase()));
                const counts = new Map();
                for (const card of own) {
                    const text = card.querySelector('.event-body')?.textContent || '';
                    const seen = new Set(
                        (text.match(/(?<![\p{L}'’])\p{Lu}[\p{L}-]+/gu) || [])
                    );
                    for (const w of seen) {
                        if (lowerWords.has(w.toLowerCase())) continue;
                        counts.set(w, (counts.get(w) || 0) + 1);
                    }
                }
                const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
                if (best && best[1] >= 2) {
                    localStorage.setItem('eb_char_name_detected', best[0]);
                    return best[0];
                }
            }
            return localStorage.getItem('eb_char_name_detected') || CHARACTER_NAME;
        }

        function escapeRegex(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

        // ── Post model for grouping ───────────────────────────────────────
        function buildPostModels(postEls) {
            return [...postEls].reverse().map((el, i) => {
                const card = el.matches('.event-card') ? el : (el.querySelector('.event-card') || el);
                const actor = card.getAttribute('data-event-actor') || '';
                const labelEl = card.querySelector('p');
                let label = actor;
                if (labelEl) { // the <p> also holds the date popover — drop it so only the name remains
                    const clone = labelEl.cloneNode(true);
                    clone.querySelectorAll('.event-date-popover, small').forEach(n => n.remove());
                    label = clone.textContent.replace(/\u00a0/g, ' ').trim() || actor;
                }
                if (/[<&]/.test(label)) label = new DOMParser().parseFromString(label, 'text/html').body.textContent.trim(); // actor attribute can hold HTML
                label = label || 'Unknown';
                return {
                    n: i + 1,
                    author: label,
                    isOwn: actor === 'You',
                    body: card.querySelector('.event-body')?.textContent.trim() || '',
                    time: card.querySelector('.event-date-popover')?.textContent.trim() || '',
                };
            }).filter(p => p.body);
        }

        const modelText = p => `${p.author}: ${p.body}`;

        function findMentions(models, name) {
            const re = new RegExp(`(?<![\\p{L}])${escapeRegex(name)}(?![\\p{L}])`, 'iu');
            return models.filter(p => !p.isOwn && re.test(p.body));
        }

        function makeBatches(models) {
            const batches = [];
            let cur = [], chars = 0;
            for (const p of models) {
                const len = Math.min(p.body.length, GROUP_SNIPPET_CHARS) + p.author.length + 8;
                if (cur.length && (cur.length >= GROUP_BATCH_POSTS || chars + len > GROUP_BATCH_CHARS)) {
                    batches.push(cur); cur = []; chars = 0;
                }
                cur.push(p); chars += len;
            }
            if (cur.length) batches.push(cur);
            return batches;
        }

        function parseGroupJSON(raw) {
            const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
            const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
            const obj = JSON.parse(start >= 0 ? cleaned.slice(start, end + 1) : cleaned);
            return Array.isArray(obj.groups) ? obj.groups : [];
        }

        async function groupPosts(models, onProgress) {
            const groups = new Map(); // lowercase title -> { title, posts: [] }
            const byNumber = new Map(models.map(p => [p.n, p]));
            const assigned = new Set();
            const batches = makeBatches(models);
            const failed = [];
            let firstError = '';
            gLog('Batches:', batches.map(b => b.length));

            const runBatch = async b => {
                const batch = batches[b];
                onProgress?.(b + 1, batches.length);
                const existing = [...groups.values()].map(g => `- ${g.title}`).join('\n');
                const prompt =
                    (existing ? `Existing group titles so far (reuse exact title when a post continues one):\n${existing}\n\n` : '') +
                    `Posts:\n` +
                    batch.map(p => `[${p.n}] ${p.author}: ${p.body.slice(0, GROUP_SNIPPET_CHARS)}`).join('\n');
                gLog(`Batch ${b + 1}/${batches.length}: sending ${batch.length} posts, ${prompt.length} chars`);
                try {
                    const raw = await promptFeedSummary(prompt, {
                        system: GROUP_SYSTEM_PROMPT, json: true, maxTokens: 4096,
                        onRetry: (n, total) => onProgress?.(b + 1, batches.length, `Gemini busy, retrying (${n}/${total})…`),
                    });
                    gLog(`Batch ${b + 1} reply (${raw.length} chars):`, raw.slice(0, 300));
                    for (const g of parseGroupJSON(raw)) {
                        const title = String(g.title || 'Untitled').trim() || 'Untitled';
                        const key = title.toLowerCase();
                        for (const num of (g.posts || [])) {
                            const p = byNumber.get(Number(num));
                            if (!p || assigned.has(p.n) || !batch.includes(p)) continue;
                            assigned.add(p.n);
                            if (!groups.has(key)) groups.set(key, { title, posts: [] });
                            groups.get(key).posts.push(p);
                        }
                    }
                } catch (err) {
                    console.warn('[Everborne FeedSummary] Grouping batch failed:', err.message);
                    gLog(`Batch ${b + 1} FAILED:`, err && err.message);
                    return err;
                }
                return null;
            };

            let failedIdx = [];
            for (let b = 0; b < batches.length; b++) {
                const err = await runBatch(b);
                if (err) { failedIdx.push(b); firstError = firstError || err.message || 'unknown error'; }
                if (b < batches.length - 1) await new Promise(r => setTimeout(r, GROUP_BATCH_DELAY_MS));
            }
            // One more pass over just the failed batches after a longer pause
            if (failedIdx.length && !/api key|no gemini/i.test(firstError)) {
                gLog('Retrying failed batches after a pause:', failedIdx.map(i => i + 1));
                onProgress?.(failedIdx[0] + 1, batches.length, `retrying ${failedIdx.length} failed batch(es) after a pause…`);
                await new Promise(r => setTimeout(r, 30000));
                const still = [];
                for (const b of failedIdx) {
                    onProgress?.(b + 1, batches.length, 'retrying…');
                    if (await runBatch(b)) still.push(b);
                    await new Promise(r => setTimeout(r, GROUP_BATCH_DELAY_MS));
                }
                failedIdx = still;
                if (!still.length) firstError = '';
            }
            failed.push(...failedIdx.map(i => i + 1));

            const leftover = models.filter(p => !assigned.has(p.n));
            gLog('Grouping done. groups:', groups.size, '| assigned:', assigned.size, '| unsorted:', leftover.length, '| failed batches:', failed);
            const result = [...groups.values()].map(g => ({ ...g, posts: g.posts.sort((a, b) => a.n - b.n) }));
            // Most recent activity first
            result.sort((a, b) => b.posts[b.posts.length - 1].n - a.posts[a.posts.length - 1].n);
            if (leftover.length) result.push({ title: 'Unsorted', posts: leftover });
            return { groups: result, failedBatches: failed, firstError };
        }

        // ── Shared UI helpers ─────────────────────────────────────────────
        const BTN_STYLE = `
            background: rgb(26, 42, 58); border: 1px solid rgb(74, 144, 217);
            border-radius: 4px; color: rgb(74, 144, 217);
            font-size: 0.9em; font-family: inherit; cursor: pointer; padding: 2px 8px;
        `;
        const INPUT_STYLE = `
            background:#16213e; border:1px solid rgba(255,255,255,0.2);
            border-radius:4px; color:#e0e0e0; padding:3px 6px; font-family:inherit;
        `;
        const DEFAULT_LOOKBACK = 50; // Posts used when there's no last-seen marker and no number typed

        function makeBtn(text, { id, title, onClick } = {}) {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = text;
            b.style.cssText = BTN_STYLE;
            if (id) b.id = id;
            if (title) b.title = title;
            if (onClick) b.addEventListener('click', onClick);
            return b;
        }

        // Inline text-entry row (no pop-up dialogs, so it also works inside the Android WebView)
        function buildInlineForm({ id, placeholder, password = false, allowEmpty = false, onSave, onOpen }) {
            const form = document.createElement('div');
            form.id = id;
            form.style.cssText = 'display:none; gap:6px; align-items:center; margin-top:6px; flex-wrap:wrap;';
            const input = document.createElement('input');
            input.type = password ? 'password' : 'text';
            input.autocomplete = 'off';
            input.placeholder = placeholder;
            input.style.cssText = INPUT_STYLE + 'flex:1; min-width:180px;';
            const save = makeBtn('Save', { onClick: () => {
                const v = input.value.trim();
                if (!v && !allowEmpty) return;
                input.value = '';
                form.style.display = 'none';
                onSave(v);
            } });
            const cancel = makeBtn('Cancel', { onClick: () => { input.value = ''; form.style.display = 'none'; } });
            input.addEventListener('keydown', e => { if (e.key === 'Enter') save.click(); });
            form.append(input, save, cancel);
            form.toggle = () => {
                const show = form.style.display === 'none';
                form.style.display = show ? 'flex' : 'none';
                if (show) { onOpen?.(input); input.focus(); }
            };
            return form;
        }

        // Copy the typeface the game uses for its own posts onto our card
        function matchGameFont(card) {
            const sample = document.querySelector('#events .event-card .event-body') || document.querySelector('#events .event-card');
            if (!sample || !card) return;
            const cs = getComputedStyle(sample);
            card.style.fontFamily = cs.fontFamily;
            card.style.fontSize = cs.fontSize;
            card.style.lineHeight = cs.lineHeight;
        }

        function getEventsContainer() { return document.getElementById('events'); }
        const getCard = () => document.getElementById('eb-feed-summary-card');

        function setStatus(card, message) {
            const status = card.querySelector('#eb-feed-summary-status');
            if (status) status.textContent = message || '';
        }

        // One busy flag for everything (grouping, mentions, per-group summaries) so runs never overlap
        let busy = false;
        function setBusy(card, on, groupLabel) {
            busy = on;
            for (const id of ['eb-feed-summary-mentions-btn', 'eb-feed-summary-group-btn']) {
                const btn = card.querySelector('#' + id);
                if (btn) btn.disabled = on;
            }
            const groupBtn = card.querySelector('#eb-feed-summary-group-btn');
            if (groupBtn) groupBtn.textContent = on && groupLabel ? groupLabel : 'Group';
        }

        // ── Group card ────────────────────────────────────────────────────
        function buildPostRow(p, isLast) {
            const row = document.createElement('div');
            row.style.cssText = 'margin-top:8px; padding-top:8px; line-height:1.4; white-space:pre-wrap;' +
                (isLast ? '' : ' border-top:1px solid rgba(255,255,255,0.25);');
            const nameLine = document.createElement('div');
            nameLine.style.cssText = 'margin-bottom:6px;'; // breathing room between the name line and the post text
            const author = document.createElement('strong'); author.textContent = p.author;
            const time = document.createElement('span');
            time.style.cssText = 'opacity:0.5; font-size:0.85em;';
            time.textContent = p.time ? `  ${p.time}` : '';
            nameLine.append(author, time);
            const text = document.createElement('div');
            text.textContent = p.body;
            row.append(nameLine, text);
            return row;
        }

        function buildGroupHeader(title, posts, sumBtn) {
            const head = document.createElement('div');
            head.style.cssText = 'display:flex; align-items:center; gap:8px; padding:5px 8px; cursor:pointer;';
            const arrow = document.createElement('span'); arrow.textContent = '▸';

            const times = posts.map(p => p.time).filter(Boolean);
            const range = times.length > 1 ? ` · ${times[0]} → ${times[times.length - 1]}` : (times[0] ? ` · ${times[0]}` : '');
            const strong = document.createElement('strong'); strong.textContent = title;
            const meta = document.createElement('span');
            meta.style.cssText = 'opacity:0.65; font-size:0.9em;';
            meta.textContent = ` (${posts.length})${range}`;
            const who = document.createElement('div');
            who.style.cssText = 'opacity:0.6; font-size:0.85em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;';
            who.textContent = [...new Set(posts.map(p => p.author))].slice(0, 4).join(', ');
            const label = document.createElement('span');
            label.style.cssText = 'flex:1; min-width:0;';
            label.append(strong, meta, who);

            head.append(arrow, label, sumBtn);
            return { head, arrow };
        }

        function buildGroupCard(title, posts, opts = {}) {
            const wrap = document.createElement('div');
            wrap.style.cssText = `border:1px solid ${opts.highlight ? 'rgba(255,200,80,0.6)' : 'rgba(255,255,255,0.12)'};
                border-radius:5px; margin-top:6px; background:${opts.highlight ? 'rgba(255,200,80,0.07)' : 'rgba(255,255,255,0.03)'};`;

            const sumBtn = makeBtn('Summarize');
            const { head, arrow } = buildGroupHeader(title, posts, sumBtn);

            const summaryBox = document.createElement('div');
            summaryBox.style.cssText = 'display:none; padding:4px 10px; white-space:pre-wrap; line-height:1.4; border-top:1px dashed rgba(255,255,255,0.12);';

            const list = document.createElement('div');
            list.style.cssText = 'display:none; padding:4px 10px 8px; border-top:1px solid rgba(255,255,255,0.08); overflow:auto; resize:vertical; min-height:60px;'; // drag the bottom-right corner to resize
            [...posts].reverse().forEach((p, i) => list.appendChild(buildPostRow(p, i === posts.length - 1))); // newest first

            let open = false;
            head.addEventListener('click', e => {
                if (e.target === sumBtn) return;
                open = !open;
                arrow.textContent = open ? '▾' : '▸';
                list.style.display = open ? '' : 'none';
                // Start at up to 320px tall (or the content height if shorter); after that the user's drag decides
                if (open && !list.dataset.sized) { list.style.height = Math.min(list.scrollHeight + 2, 320) + 'px'; list.dataset.sized = '1'; }
            });

            const sumCache = { partials: [] };
            sumBtn.addEventListener('click', async e => {
                e.stopPropagation();
                const card = getCard();
                if (busy || !card) return;
                setBusy(card, true);
                const timer = startStatusTimer(card, 'Summarizing…');
                sumBtn.disabled = true; sumBtn.textContent = 'Summarizing…';
                try {
                    const summary = await summarizeTexts(posts.map(modelText), (i, n) => timer.set(`Summarizing part ${i} of ${n}…`), sumCache);
                    timer.stop();
                    summaryBox.textContent = summary || '(No summary produced.)';
                    summaryBox.style.display = '';
                    sumCache.partials = [];
                    setStatus(card, '');
                } catch (err) {
                    console.error('[Everborne FeedSummary] Group summary error:', err);
                    const done = sumCache.partials.filter(Boolean);
                    if (done.length) {
                        summaryBox.textContent = done.map((t, i) => `Part ${i + 1}:\n${t}`).join('\n\n');
                        summaryBox.style.display = '';
                    }
                    setStatus(card, `⚠ Summary failed${err.partFailed ? ` at part ${err.partFailed}` : ''}: ${err.message}` +
                        (done.length ? ` — ${done.length} part(s) saved above; click Summarize to resume.` : ''));
                } finally {
                    timer.stop();
                    setBusy(card, false);
                    sumBtn.disabled = false; sumBtn.textContent = 'Summarize';
                }
            });

            wrap.append(head, summaryBox, list);
            return wrap;
        }

        // ── Choosing which posts to look at ───────────────────────────────
        async function loadLatest(container, n, timer) {
            if (countPostEls(container) < n) {
                timer.set(`Loading older posts… ${countPostEls(container)} of ${n} loaded`);
                await loadUntil(container, () => countPostEls(container) >= n,
                    c => timer.set(`Loading older posts… ${Math.min(c, n)} of ${n} loaded`));
            }
            return collectRecentPosts(container, n);
        }

        // Scope: a manual look-back number wins; otherwise the game's divider (jumping to it if it isn't
        // loaded), then the position remembered from before a refresh, then the latest DEFAULT_LOOKBACK posts.
        // Returns { postEls, scopeNote, warning } — warning is shown only when the result isn't what was asked for.
        async function gatherPosts(container, manualN, timer) {
            const savedScroll = saveScroll(container);
            let restoreFeed = true; // false after the game's own jump, so the feed stays at the divider
            try {
                if (manualN > 0) {
                    const postEls = await loadLatest(container, manualN, timer);
                    const short = postEls.length < manualN;
                    return {
                        postEls,
                        scopeNote: `Latest ${postEls.length} posts (manual)`,
                        warning: short ? `⚠ Latest ${postEls.length} posts (you asked for ${manualN} — no more could be loaded)` : '',
                    };
                }

                let postEls = collectPostsSinceLastSeen(container);
                if (postEls) return { postEls, scopeNote: 'Since last seen', warning: '' };

                timer.set('Jumping to last seen…');
                if (await jumpToLastSeen(container, n => timer.set(`Loading to last seen… ${n} posts so far`))) {
                    postEls = collectPostsSinceLastSeen(container);
                    if (postEls) { restoreFeed = false; return { postEls, scopeNote: 'Since last seen', warning: '' }; }
                }

                const remembered = 'Since last seen (remembered from before the page reloaded)';
                postEls = collectPostsSinceSavedMarker(container);
                if (!postEls && localStorage.getItem(LAST_SEEN_STORE_KEY)) {
                    timer.set('Loading older posts to reach the remembered position…');
                    await loadUntil(container, () => collectPostsSinceSavedMarker(container) !== null,
                        n => timer.set(`Loading older posts to reach the remembered position… ${n} so far`));
                    postEls = collectPostsSinceSavedMarker(container);
                }
                if (postEls) return { postEls, scopeNote: remembered, warning: '' };

                postEls = await loadLatest(container, DEFAULT_LOOKBACK, timer);
                const note = `No last-seen marker found — using the latest ${postEls.length} posts`;
                return { postEls, scopeNote: note, warning: `⚠ ${note}` };
            } finally {
                // Put the feed and page back where they were (after a game jump, only the page is restored)
                restoreScrollPositions(restoreFeed ? savedScroll : savedScroll.filter(([el]) => isPageScroller(el)));
            }
        }

        // ── Running Mentions / Group ──────────────────────────────────────
        function renderMentions(out, mentions, name) {
            if (mentions.length) {
                out.appendChild(buildGroupCard(`🔔 Mentions ${name}`, mentions, { highlight: true }));
                return;
            }
            const none = document.createElement('div');
            none.style.cssText = 'opacity:0.6; margin-top:6px;';
            none.textContent = `🔔 Nobody mentioned ${name} in these posts.`;
            out.appendChild(none);
        }

        // Sorts the posts into conversation cards. Returns status notes for the caller to show.
        async function runAiGrouping(models, out, timer) {
            timer.set('Grouping…');
            const { groups, failedBatches, firstError } = await groupPosts(models,
                (i, n, extra) => timer.set(`Grouping batch ${i} of ${n}${extra ? ' — ' + extra : '…'}`));
            groups.forEach(g => out.appendChild(buildGroupCard(g.title, g.posts)));
            const notes = [];
            if (failedBatches.length) notes.push(`⚠ Batch ${failedBatches.join(', ')} failed (${firstError}) — those posts are under "Unsorted". Click Group again to retry.`);
            if (localStorage.getItem(GEMINI_KEY_BAD_FLAG)) notes.push('🔑 Gemini rejected your API key — use the 🔑 button to enter a new one.');
            return notes;
        }

        // mode: 'group' (mentions card + AI grouping) or 'mentions' (name search only — no AI request)
        async function runGrouping(mode = 'group') {
            const container = getEventsContainer();
            const card = getCard();
            const out = document.getElementById('eb-feed-groups');
            window.ebGroupDebug.length = 0;
            gLog(`${mode === 'mentions' ? 'Mentions' : 'Group'} clicked. container:`, !!container, 'card:', !!card, 'out:', !!out, 'busy:', busy);
            if (!container || !card || !out) return;
            if (busy) { setStatus(card, 'Busy — wait for the current run to finish.'); return; }

            const label = mode === 'mentions' ? 'Mentions' : 'Group';
            const manualN = parseInt(card.querySelector('#eb-feed-summary-group-count')?.value, 10);
            localStorage.setItem('eb_group_lookback', manualN > 0 ? String(manualN) : '');
            if (getCollapsedPref()) setCollapsed(false);
            matchGameFont(card);

            setBusy(card, true, mode === 'group' ? 'Grouping…' : '');
            const timer = startStatusTimer(card, 'Collecting posts…');
            try {
                const { postEls, scopeNote, warning } = await gatherPosts(container, manualN > 0 ? manualN : 0, timer);
                const models = buildPostModels(postEls);
                gLog('Scope:', scopeNote, '| post elements:', postEls.length, '| usable posts:', models.length, '| saved marker:', localStorage.getItem(LAST_SEEN_STORE_KEY));
                out.textContent = '';
                if (!models.length) { timer.stop(); setStatus(card, 'No new posts to group.'); return; }

                const name = detectCharacterName(container);
                const mentions = findMentions(models, name);
                gLog('Character name:', name, '| mentions found:', mentions.length);
                renderMentions(out, mentions, name); // shown right away — even if grouping later fails

                const notes = warning ? [warning] : [];
                if (mode === 'group') notes.push(...await runAiGrouping(models, out, timer));
                timer.stop();
                setStatus(card, notes.join(' '));
            } catch (err) {
                timer.stop();
                console.error(`[Everborne FeedSummary] ${label} failed:`, err);
                gLog('FAILED:', err && err.message, err && err.stack ? String(err.stack).split('\n').slice(0, 3).join(' | ') : '');
                setStatus(card, `⚠ ${label} failed: ${err.message}`);
            } finally {
                timer.stop();
                setBusy(card, false);
            }
        }

        // ── The persistent card ───────────────────────────────────────────
        function getCollapsedPref() {
            return localStorage.getItem('eb_feed_summary_collapsed') === 'true';
        }

        function applyCollapsedState(card, collapsed) {
            for (const sel of ['#eb-feed-summary-status', '#eb-feed-groups']) {
                const el = card.querySelector(sel);
                if (el) el.style.display = collapsed ? 'none' : '';
            }
            const collapseBtn = card.querySelector('#eb-feed-summary-collapse');
            if (collapseBtn) collapseBtn.textContent = collapsed ? '▸' : '▾';
        }

        function setCollapsed(collapsed) {
            localStorage.setItem('eb_feed_summary_collapsed', collapsed ? 'true' : 'false');
            const card = getCard();
            if (card) applyCollapsedState(card, collapsed);
        }

        function buildLookbackInput(onEnter) {
            const input = document.createElement('input');
            input.id = 'eb-feed-summary-group-count';
            input.type = 'number';
            input.min = '1';
            input.placeholder = 'last seen';
            input.title = 'Look back this many posts. Leave empty to use everything since last seen.';
            input.value = localStorage.getItem('eb_group_lookback') || '';
            input.style.cssText = INPUT_STYLE + 'width:68px;';
            input.addEventListener('keydown', e => { if (e.key === 'Enter') onEnter(); });
            return input;
        }

        function buildPersistentCard(container) {
            if (getCard()) return;

            const card = document.createElement('div');
            card.id = 'eb-feed-summary-card';
            card.style.cssText = `
                background: #1a1a2e; border: 1px solid rgba(255,255,255,0.1);
                border-radius: 6px; padding: 10px 12px; margin-bottom: 10px;
                font-family: inherit; color: #e0e0e0;
            `;

            // Inline forms (hidden until their button is clicked)
            const keyForm = buildInlineForm({
                id: 'eb-gemini-key-form', placeholder: 'Paste Gemini API key', password: true,
                onSave: v => {
                    localStorage.setItem(GEMINI_KEY_STORAGE, v);
                    localStorage.removeItem(GEMINI_KEY_BAD_FLAG);
                    window.ebRefreshGeminiKeyUI();
                    setStatus(card, '🔑 Gemini key saved. The button will come back only if Gemini rejects it.');
                },
            });
            const nameForm = buildInlineForm({
                id: 'eb-char-name-form', allowEmpty: true,
                placeholder: 'Character name (leave empty to auto-detect)',
                onOpen: input => { input.value = localStorage.getItem('eb_char_name_override') || ''; },
                onSave: v => {
                    if (v) {
                        localStorage.setItem('eb_char_name_override', v);
                        setStatus(card, `👤 Name set to "${v}". Used for the mentions card next time you click.`);
                    } else {
                        localStorage.removeItem('eb_char_name_override');
                        setStatus(card, `👤 Override cleared — auto-detected name is "${detectCharacterName(container)}".`);
                    }
                },
            });

            const keyBtn = makeBtn('', { id: 'eb-gemini-key-btn', onClick: () => keyForm.toggle() });
            const groupBtn = makeBtn('Group', {
                id: 'eb-feed-summary-group-btn',
                title: 'Sort posts since last seen into conversations (uses AI), plus a card of posts mentioning your character',
                onClick: () => runGrouping('group'),
            });
            const mentionsBtn = makeBtn('🔔 Mentions', {
                id: 'eb-feed-summary-mentions-btn',
                title: 'Show only the posts that mention your character (no AI used). Uses the same range as Group.',
                onClick: () => runGrouping('mentions'),
            });
            const nameBtn = makeBtn('👤', {
                id: 'eb-feed-summary-name-btn',
                title: 'Character name used for the mentions card (read from the page). Click to override.',
                onClick: () => nameForm.toggle(),
            });
            const collapseBtn = makeBtn('', { id: 'eb-feed-summary-collapse', title: 'Collapse', onClick: () => setCollapsed(!getCollapsedPref()) });
            const lookback = buildLookbackInput(() => groupBtn.click());

            const controls = document.createElement('div');
            controls.style.cssText = 'display:flex; align-items:center; gap:6px; flex-shrink:0;';
            controls.append(keyBtn, lookback, mentionsBtn, groupBtn, nameBtn, collapseBtn);

            const title = document.createElement('span');
            title.textContent = '📰 Feed Summary';
            title.style.cssText = 'font-weight:bold;';
            const header = document.createElement('div');
            header.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;';
            header.append(title, controls);

            const status = document.createElement('div');
            status.id = 'eb-feed-summary-status';
            status.style.cssText = 'margin-top:6px; font-size:0.85em; opacity:0.75;';
            const groupsOut = document.createElement('div');
            groupsOut.id = 'eb-feed-groups';

            card.append(header, keyForm, nameForm, status, groupsOut);

            // Sits above the scrollable feed box (a sibling before #events), not inside it
            const parent = container.parentElement;
            if (parent) parent.insertBefore(card, container);
            else container.insertBefore(card, container.firstChild); // fallback if #events has no parent

            // Show the key button only when there is no key, or Gemini rejected the stored one
            window.ebRefreshGeminiKeyUI = () => {
                const bad = !!localStorage.getItem(GEMINI_KEY_BAD_FLAG);
                const need = !getGeminiKey() || bad;
                keyBtn.style.display = need ? '' : 'none';
                keyBtn.textContent = bad ? '🔑 Gemini key problem' : '🔑 Gemini key';
                keyBtn.title = bad ? 'Gemini rejected your API key — click to enter a new one' : 'Add your Gemini API key (stored only in this browser)';
                if (!need) keyForm.style.display = 'none';
            };
            window.ebRefreshGeminiKeyUI();

            applyCollapsedState(card, getCollapsedPref());
            matchGameFont(card);
        }

        function initFeedSummaryUI() {
            const container = getEventsContainer();
            if (!container) { setTimeout(initFeedSummaryUI, 1000); return; }
            buildPersistentCard(container);
            watchLastSeen(container);
        }

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initFeedSummaryUI);
        } else {
            initFeedSummaryUI();
        }

        window.ebFeedSummary = { group: () => runGrouping('group'), mentions: () => runGrouping('mentions') };

        console.log('[Everborne FeedSummary] Ready.');
    })();

})();
