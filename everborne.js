// ==UserScript==
// @name         Everborne Utilities (SGT ETA + New Message Notifier + AI Flavour Text + Favourites)
// @namespace    http://tampermonkey.net/
// @version      1.7.1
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
    const GEMINI_API_KEY      = 'AIzaSyBgSUWGZIIJLdlyIl97ypFCggE1HnLtOT0'; // ← Get one at aistudio.google.com
    const GEMINI_MODEL        = 'gemini-2.5-flash';  // Fast and cheap, good instruction following

    // Feed Summary config
    const FEED_SUMMARY_CHUNK_CHAR_LIMIT = 3000;              // Max chars per summarization chunk (~750-1000 tokens)
    const FEED_SUMMARY_SESSION_IDLE_MS  = 30 * 60 * 1000;    // Recreate the AI session after this much idle time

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

    const sgtObserver = new MutationObserver(() => {
        sgtObserver.disconnect();
        addSGT();
        startSgtObserver();
    });

    function startSgtObserver() {
        sgtObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    }

    addSGT();
    startSgtObserver();

    // ────────────────────────────────────────────────────────────────
    //  FEATURE 4 — SGT ETA on project timers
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
    //  FEATURE 2 — New Message Notifier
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

        const feedObserver = new MutationObserver(mutations => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (!(node instanceof HTMLElement)) continue;
                    if (node.classList.contains('event-card')) {
                        const id = node.getAttribute('data-event-list-id');
                        if (id && !seenIds.has(id)) { seenIds.add(id); handleNewCard(node); }
                    }
                    node.querySelectorAll?.('.event-card').forEach(card => {
                        const id = card.getAttribute('data-event-list-id');
                        if (id && !seenIds.has(id)) { seenIds.add(id); handleNewCard(card); }
                    });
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
    //  FEATURE 3 — Gemini API Flavour Text Button
    // ────────────────────────────────────────────────────────────────

    /**
     * Returns the Chrome built-in AI session factory, or null if unavailable.
     * Supports both the current LanguageModel API (Chrome 138+) and the older
     * window.ai.languageModel API.
     */
    function getChromeAIFactory() {
        if (typeof window.LanguageModel !== 'undefined') return window.LanguageModel;
        if (window.ai?.languageModel)                    return window.ai.languageModel;
        return null;
    }

    /**
     * Calls Chrome's built-in Gemini Nano to generate roleplay flavour text.
     * Throws if the API is unavailable or the model is not downloaded.
     */
    async function callChromeAI(userText) {
        const factory = getChromeAIFactory();
        if (!factory) throw new Error('Chrome built-in AI is not available in this browser.');

        const availability = await factory.availability?.() ?? await factory.capabilities?.().then(c => c.available) ?? 'no';
        if (availability === 'no') throw new Error('Chrome AI model is not available on this device.');

        const session = await factory.create({
            systemPrompt: AI_SYSTEM_PROMPT,
        });

        try {
            const result = await session.prompt(
                `Enhance this message into a single roleplay sentence. Output only the sentence, nothing else:\n\n${userText}`
            );
            return result?.trim() || '';
        } finally {
            session.destroy?.();
        }
    }

    /**
     * Calls the Gemini API to generate roleplay flavour text.
     */
    async function callGemini(userText) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                systemInstruction: {
                    parts: [{ text: AI_SYSTEM_PROMPT }]
                },
                contents: [{
                    role: 'user',
                    parts: [{ text: `Enhance this message into a single roleplay sentence. Output only the sentence, nothing else:\n\n${userText}` }]
                }],
                generationConfig: {
                    temperature: 0.9,
                    maxOutputTokens: 1024,
                    candidateCount: 1,
                    thinkingConfig: {
                        thinkingBudget: 0
                    }
                }
            }),
        });

        if (!response.ok) {
            const err = await response.json();
            throw new Error(err.error?.message || `HTTP ${response.status}`);
        }

        const data = await response.json();
        return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
    }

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

            if (GEMINI_API_KEY === 'YOUR_API_KEY_HERE') {
                showToast('⚠️ Please set your Gemini API key in the script config!', 'error', 6000);
                return;
            }

            btn.disabled    = true;
            btn.textContent = '⏳ Thinking…';

            try {
                let result = '';
                let usedFallback = false;

                try {
                    result = await callGemini(raw);
                } catch (geminiErr) {
                    console.warn('[Everborne AI] Gemini failed, trying Chrome built-in AI…', geminiErr.message);
                    btn.textContent = '⏳ Trying local AI…';
                    result = await callChromeAI(raw);
                    usedFallback = true;
                }

                if (result) {
                    lastOriginalText      = raw;
                    undoBtn.style.display = 'inline-flex';
                    setTextboxValue(box, result);
                    showToast(
                        usedFallback ? '✨ Flavour text applied! (Chrome Nano)' : '✨ Flavour text applied! (Gemini API)',
                        'success'
                    );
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
        let summarizing = false;
        let feedSummarySession = null;
        let feedSummarySessionLastUsedAt = 0;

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

        function extractPostText(postEl) {
            const card = postEl.matches('.event-card') ? postEl : (postEl.querySelector('.event-card') || postEl);
            const name = card.querySelector('p')?.textContent.trim() || 'Unknown';
            const body = card.querySelector('.event-body')?.textContent.trim() || '';
            return body ? `${name}: ${body}` : null;
        }

        // Set by runSummarization while a card is active, so session creation
        // (which may trigger a one-time model download) can report progress into it.
        let currentStatusFn = () => {};

        // Set by runSummarization at the start of each run; promptFeedSummary flips
        // this on if any call had to fall back to the local model, so the final
        // status line can note it (mirrors Feature 3's usedFallback messaging).
        let lastRunUsedFallback = false;

        // ── Gemini API path (same request shape as Feature 3's callGemini) ──
        async function callFeedSummaryGemini(text) {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    systemInstruction: { parts: [{ text: FEED_SUMMARY_SYSTEM_PROMPT }] },
                    contents: [{ role: 'user', parts: [{ text }] }],
                    generationConfig: {
                        temperature: 0.3, // Low — factual condensation, not creative writing
                        maxOutputTokens: 1024,
                        candidateCount: 1,
                        thinkingConfig: { thinkingBudget: 0 }
                    }
                }),
            });
            if (!response.ok) {
                const err = await response.json();
                throw new Error(err.error?.message || `HTTP ${response.status}`);
            }
            const data = await response.json();
            return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
        }

        // ── Chrome built-in AI path — reused session across calls (unlike Feature
        // 3's per-click session), recreated on idle timeout or a failed prompt() ──
        async function getFeedSummarySession() {
            const idle = Date.now() - feedSummarySessionLastUsedAt;
            if (feedSummarySession && idle < FEED_SUMMARY_SESSION_IDLE_MS) return feedSummarySession;

            destroyFeedSummarySession();
            const factory = getChromeAIFactory();
            if (!factory) throw new Error("Chrome built-in AI is not available in this browser.");

            // create() itself performs the model download when needed — the monitor
            // just surfaces progress while that happens.
            feedSummarySession = await factory.create({
                systemPrompt: FEED_SUMMARY_SYSTEM_PROMPT,
                monitor(m) {
                    m.addEventListener('downloadprogress', e => {
                        currentStatusFn(`⬇ Downloading local AI model… ${Math.round(e.loaded * 100)}%`);
                    });
                },
            });
            feedSummarySessionLastUsedAt = Date.now();
            return feedSummarySession;
        }

        function destroyFeedSummarySession() {
            try { feedSummarySession?.destroy?.(); } catch (e) { /* ignore */ }
            feedSummarySession = null;
        }

        async function callFeedSummaryChromeAI(text) {
            const session = await getFeedSummarySession();
            try {
                const result = await session.prompt(text);
                feedSummarySessionLastUsedAt = Date.now();
                return result?.trim() || '';
            } catch (err) {
                destroyFeedSummarySession(); // Session likely invalidated — next call gets a fresh one
                throw err;
            }
        }

        // Try Gemini first (same priority as Feature 3), fall back to the local
        // on-device model only if Gemini fails or no key is configured.
        async function promptFeedSummary(text) {
            if (GEMINI_API_KEY && GEMINI_API_KEY !== 'YOUR_API_KEY_HERE') {
                try {
                    return await callFeedSummaryGemini(text);
                } catch (geminiErr) {
                    console.warn('[Everborne FeedSummary] Gemini failed, trying Chrome built-in AI…', geminiErr.message);
                    currentStatusFn('⚠ Gemini unavailable, trying local AI…');
                    lastRunUsedFallback = true;
                }
            }
            return callFeedSummaryChromeAI(text);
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

        async function summarizePosts(postEls, onProgress) {
            const chronological = [...postEls].reverse(); // DOM is newest-first
            const postTexts = chronological.map(extractPostText).filter(Boolean);
            if (!postTexts.length) return null;

            const chunks = buildChunks(postTexts, FEED_SUMMARY_CHUNK_CHAR_LIMIT);
            if (chunks.length === 1) return summarizeChunk(chunks[0].join('\n\n'), 0, 1);

            const partials = [];
            for (let i = 0; i < chunks.length; i++) {
                onProgress?.(i + 1, chunks.length);
                partials.push(await summarizeChunk(chunks[i].join('\n\n'), i, chunks.length));
            }
            return combineSummaries(partials);
        }

        // ── Persistent bar UI ────────────────────────────────────────────
        function getEventsContainer() {
            return document.getElementById('events');
        }

        function getPostCountPref() {
            const n = parseInt(localStorage.getItem('eb_feed_summary_post_count'), 10);
            return Number.isFinite(n) && n > 0 ? n : 10;
        }

        function setPostCountPref(n) {
            localStorage.setItem('eb_feed_summary_post_count', String(n));
        }

        function getCollapsedPref() {
            return localStorage.getItem('eb_feed_summary_collapsed') === 'true';
        }

        function applyCollapsedState(card, collapsed) {
            const body = card.querySelector('#eb-feed-summary-body');
            const status = card.querySelector('#eb-feed-summary-status');
            const collapseBtn = card.querySelector('#eb-feed-summary-collapse');
            if (body) body.style.display = collapsed ? 'none' : '';
            if (status) status.style.display = collapsed ? 'none' : '';
            if (collapseBtn) collapseBtn.textContent = collapsed ? '▸' : '▾';
        }

        function setCollapsed(collapsed) {
            localStorage.setItem('eb_feed_summary_collapsed', collapsed ? 'true' : 'false');
            const card = document.getElementById('eb-feed-summary-card');
            if (card) applyCollapsedState(card, collapsed);
        }

        function setStatus(card, message) {
            const status = card.querySelector('#eb-feed-summary-status');
            if (status) status.textContent = message || '';
        }

        function buildPersistentCard(container) {
            if (document.getElementById('eb-feed-summary-card')) return;

            const card = document.createElement('div');
            card.id = 'eb-feed-summary-card';
            card.style.cssText = `
                background: #1a1a2e; border: 1px solid rgba(255,255,255,0.1);
                border-radius: 6px; padding: 10px 12px; margin-bottom: 10px;
                font-family: monospace; color: #e0e0e0; font-size: 0.85em;
            `;

            const header = document.createElement('div');
            header.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;';

            const title = document.createElement('span');
            title.textContent = '📰 Feed Summary';
            title.style.cssText = 'font-weight:bold;';

            const controls = document.createElement('div');
            controls.style.cssText = 'display:flex; align-items:center; gap:6px; flex-shrink:0;';

            const btnStyle = `
                background: rgb(26, 42, 58); border: 1px solid rgb(74, 144, 217);
                border-radius: 4px; color: rgb(74, 144, 217);
                font-size: 0.85em; font-family: monospace; cursor: pointer; padding: 2px 8px;
            `;

            const countLabel = document.createElement('label');
            countLabel.textContent = 'Posts:';
            countLabel.style.cssText = 'opacity:0.85;';

            const countInput = document.createElement('input');
            countInput.id = 'eb-feed-summary-count-input';
            countInput.type = 'number';
            countInput.min = '1';
            countInput.value = getPostCountPref();
            countInput.style.cssText = `
                width: 56px; background:#16213e; border:1px solid rgba(255,255,255,0.2);
                border-radius:4px; color:#e0e0e0; padding:3px 6px; font-family:monospace;
            `;

            const runBtn = document.createElement('button');
            runBtn.id = 'eb-feed-summary-run-btn';
            runBtn.type = 'button';
            runBtn.textContent = 'Summarize';
            runBtn.style.cssText = btnStyle + 'font-weight:bold;';
            runBtn.addEventListener('click', () => runSummarization());
            countInput.addEventListener('keydown', e => { if (e.key === 'Enter') runBtn.click(); });

            const lastSeenBtn = document.createElement('button');
            lastSeenBtn.id = 'eb-feed-summary-lastseen-btn';
            lastSeenBtn.type = 'button';
            lastSeenBtn.textContent = 'Since Last Seen';
            lastSeenBtn.title = "Summarize everything since the game's last-seen marker (does nothing if the game isn't showing one)";
            lastSeenBtn.style.cssText = btnStyle;
            lastSeenBtn.addEventListener('click', () => runSummarizationSinceLastSeen());

            const collapseBtn = document.createElement('button');
            collapseBtn.id = 'eb-feed-summary-collapse';
            collapseBtn.type = 'button';
            collapseBtn.title = 'Collapse';
            collapseBtn.style.cssText = btnStyle;
            collapseBtn.addEventListener('click', () => setCollapsed(!getCollapsedPref()));

            controls.appendChild(countLabel);
            controls.appendChild(countInput);
            controls.appendChild(runBtn);
            controls.appendChild(lastSeenBtn);
            controls.appendChild(collapseBtn);
            header.appendChild(title);
            header.appendChild(controls);

            const body = document.createElement('div');
            body.id = 'eb-feed-summary-body';
            body.style.cssText = 'margin-top:6px; line-height:1.4; white-space:pre-wrap; opacity:0.7;';
            body.textContent = 'Click Summarize to generate a summary of the most recent posts.';

            const status = document.createElement('div');
            status.id = 'eb-feed-summary-status';
            status.style.cssText = 'margin-top:6px; font-size:0.85em; opacity:0.75;';

            card.appendChild(header);
            card.appendChild(body);
            card.appendChild(status);

            // Sits above the scrollable feed box (a sibling before #events), not inside it
            const parent = container.parentElement;
            if (parent) parent.insertBefore(card, container);
            else container.insertBefore(card, container.firstChild); // fallback if #events has no parent

            applyCollapsedState(card, getCollapsedPref());
        }

        // ── Orchestration ────────────────────────────────────────────
        function setSummaryButtonsBusy(card, busy, activeBtn) {
            const runBtn = card.querySelector('#eb-feed-summary-run-btn');
            const lastSeenBtn = card.querySelector('#eb-feed-summary-lastseen-btn');
            if (runBtn) {
                runBtn.disabled = busy;
                if (activeBtn === runBtn) runBtn.textContent = busy ? 'Summarizing…' : 'Summarize';
            }
            if (lastSeenBtn) {
                lastSeenBtn.disabled = busy;
                if (activeBtn === lastSeenBtn) lastSeenBtn.textContent = busy ? 'Summarizing…' : 'Since Last Seen';
            }
        }

        async function summarizeAndRender(card, posts, activeBtn, shortfallNote) {
            const body = card.querySelector('#eb-feed-summary-body');

            if (!posts.length) {
                if (body) { body.style.opacity = '0.7'; body.textContent = 'No posts found in the feed to summarize.'; }
                setStatus(card, '');
                return;
            }

            summarizing = true;
            lastRunUsedFallback = false;
            setSummaryButtonsBusy(card, true, activeBtn);
            setStatus(card, 'Summarizing…');
            currentStatusFn = (msg) => setStatus(card, msg);

            try {
                const summary = await summarizePosts(posts, (i, n) => {
                    setStatus(card, `Summarizing part ${i} of ${n}…`);
                });

                if (body) {
                    body.style.opacity = '1';
                    body.textContent = summary || '(No summary produced.)';
                }
                const notes = [];
                if (shortfallNote) notes.push(shortfallNote);
                if (lastRunUsedFallback) notes.push('Generated via local AI — Gemini was unavailable.');
                setStatus(card, notes.join(' '));
            } catch (err) {
                console.error('[Everborne FeedSummary] Error:', err);
                setStatus(card, `⚠ Summary failed: ${err.message}`);
            } finally {
                summarizing = false;
                currentStatusFn = () => {};
                setSummaryButtonsBusy(card, false, activeBtn);
            }
        }

        async function runSummarization() {
            const container = getEventsContainer();
            const card = document.getElementById('eb-feed-summary-card');
            if (!container || !card || summarizing) return;

            const countInput = card.querySelector('#eb-feed-summary-count-input');
            const runBtn = card.querySelector('#eb-feed-summary-run-btn');

            let count = parseInt(countInput?.value, 10);
            if (!Number.isFinite(count) || count < 1) count = getPostCountPref();
            count = Math.max(1, count);
            setPostCountPref(count);
            if (countInput) countInput.value = count;

            const posts = collectRecentPosts(container, count);
            await summarizeAndRender(card, posts, runBtn,
                posts.length < count ? `Only ${posts.length} post(s) were available in the feed.` : '');
        }

        async function runSummarizationSinceLastSeen() {
            const container = getEventsContainer();
            const card = document.getElementById('eb-feed-summary-card');
            if (!container || !card || summarizing) return;

            const posts = collectPostsSinceLastSeen(container);
            if (posts === null) return; // No last-seen marker available — no-op

            const lastSeenBtn = card.querySelector('#eb-feed-summary-lastseen-btn');
            await summarizeAndRender(card, posts, lastSeenBtn, '');
        }

        function initFeedSummaryUI() {
            const container = getEventsContainer();
            if (!container) { setTimeout(initFeedSummaryUI, 1000); return; }
            buildPersistentCard(container);
        }

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initFeedSummaryUI);
        } else {
            initFeedSummaryUI();
        }

        window.ebFeedSummary = { summarize: () => runSummarization() };

        console.log('[Everborne FeedSummary] Ready.');
    })();

})();
