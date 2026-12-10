// ==UserScript==
// @name         Everborne Loader
// @namespace    http://tampermonkey.net/
// @version      2.0.0
// @updateURL    https://raw.githubusercontent.com/Xythol/everborne-scripts/master/everborne-loader.user.js
// @downloadURL  https://raw.githubusercontent.com/Xythol/everborne-scripts/master/everborne-loader.user.js
// @description  Fetches and injects everborne.js from GitHub. Use the bottom-left toggle to switch between dev and master.
// @author       Zythol
// @match        https://www.everborne.com/play.php*
// @grant        GM_xmlhttpRequest
// @connect      raw.githubusercontent.com
// ==/UserScript==

(function () {
    'use strict';

    const STORAGE_KEY    = 'everborne_loader_branch';
    const DEFAULT_BRANCH = 'master';

    function getBranch() {
        return localStorage.getItem(STORAGE_KEY) || DEFAULT_BRANCH;
    }

    function setBranch(branch) {
        localStorage.setItem(STORAGE_KEY, branch);
    }

    function parseVersion(js) {
        const match = js.match(/\/\/ @version\s+(\S+)/);
        return match ? match[1] : null;
    }

    // ── Widget ────────────────────────────────────────────────────────
    function createWidget(branch) {
        const isDev = branch === 'dev';

        const widget = document.createElement('div');
        widget.id = 'ev-loader-toggle';
        widget.style.cssText = `
            position: fixed;
            bottom: 16px;
            left: 16px;
            z-index: 999999;
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 5px 10px;
            background: ${isDev ? '#1a3a1a' : '#1a1a3a'};
            border: 1px solid ${isDev ? '#2ea043' : '#58a6ff'};
            border-radius: 20px;
            font-size: 0.75rem;
            font-family: monospace;
            font-weight: bold;
            color: ${isDev ? '#2ea043' : '#58a6ff'};
            cursor: pointer;
            user-select: none;
            box-shadow: 0 2px 8px rgba(0,0,0,0.5);
            transition: opacity 0.2s;
            opacity: 0.75;
        `;

        const pip = document.createElement('span');
        pip.style.cssText = `
            display: inline-block;
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: ${isDev ? '#2ea043' : '#58a6ff'};
            flex-shrink: 0;
        `;

        const label = document.createElement('span');
        label.textContent = `${isDev ? '⚙ dev' : '✓ master'} — loading…`;

        widget.title = `Click to switch to ${isDev ? 'master' : 'dev'} branch and reload`;
        widget.appendChild(pip);
        widget.appendChild(label);

        widget.addEventListener('mouseenter', () => { widget.style.opacity = '1'; });
        widget.addEventListener('mouseleave', () => { widget.style.opacity = '0.75'; });
        widget.addEventListener('click', () => {
            const next = isDev ? 'master' : 'dev';
            setBranch(next);
            window.location.reload();
        });

        widget.setLoaded = (version) => {
            label.textContent = `${isDev ? '⚙ dev' : '✓ master'} v${version}`;
        };
        widget.setError = () => {
            pip.style.background = '#e74c3c';
            widget.style.borderColor = '#e74c3c';
            widget.style.color = '#e74c3c';
            label.textContent = `${isDev ? '⚙ dev' : '✓ master'} — failed to load`;
        };

        const attach = () => document.body
            ? document.body.appendChild(widget)
            : setTimeout(attach, 100);
        attach();

        return widget;
    }

    // ── Inject the script from the selected branch ────────────────────
    function injectScript(branch, widget) {
        const url = `https://raw.githubusercontent.com/Xythol/everborne-scripts/${branch}/everborne.js`;
        GM_xmlhttpRequest({
            method: 'GET',
            url,
            onload: function (response) {
                if (response.status !== 200) {
                    console.error(`[Everborne Loader] Failed to fetch script: HTTP ${response.status}`);
                    widget.setError();
                    return;
                }
                const js = response.responseText;
                const version = parseVersion(js) || '?.?';

                const script = document.createElement('script');
                script.textContent = js;
                document.head.appendChild(script);

                console.log(`[Everborne Loader] Injected everborne.js v${version} from branch "${branch}"`);
                widget.setLoaded(version);
            },
            onerror: function (err) {
                console.error('[Everborne Loader] Network error fetching script:', err);
                widget.setError();
            }
        });
    }

    // ── Init ──────────────────────────────────────────────────────────
    const branch = getBranch();
    const widget = createWidget(branch);
    injectScript(branch, widget);

})();
