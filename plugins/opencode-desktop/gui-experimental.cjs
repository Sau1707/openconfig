const { Plugin, Style } = require('@opencode/plugin/gui');

/** Seed the Desktop profile once, including across concurrent window launches. */
async function initializeAppearance(desktop, { theme, tabLayout, zoom }) {
    const initialized = 'opencode-desktop.appearanceInitialized';
    if (!desktop || window.name === 'opencode-settings' || localStorage.getItem(initialized)) return;
    const snapshot = await window.electron?.storageSnapshot;
    const items = snapshot?.['default.dat']?.items;
    if (!items || localStorage.getItem(initialized)) return;

    const key = 'opencode-theme-id';
    if (typeof theme === 'string' && theme && !localStorage.getItem(key)) {
        localStorage.setItem(key, theme);
        window.dispatchEvent(new StorageEvent('storage', { key, newValue: theme, storageArea: localStorage }));
    }
    if (['vertical', 'horizontal'].includes(tabLayout)) applyTabLayout(items, tabLayout);
    applyZoom(desktop, zoom);
    localStorage.setItem(initialized, 'true');
}

/** Desktop 2.5 syncs interface settings between windows separately from theme storage. */
function applyTabLayout(items, tabLayout) {
    const key = 'settings.v3';
    const settings = JSON.parse(items[key] ?? '{}');
    settings.appearance ??= {};
    if (settings.appearance.tabLayout === tabLayout) return;

    settings.appearance.tabLayout = tabLayout;
    const channel = new BroadcastChannel(`opencode.persist:default:${key}`);
    channel.postMessage({ key, newValue: JSON.stringify(settings), timeStamp: Date.now(), url: location.href });
    channel.close();
}

/** Use Desktop's zoom shortcuts so its Appearance setting stays in sync. */
function applyZoom(desktop, zoom) {
    const levels = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];
    const target = levels.indexOf(zoom);
    const current = levels.indexOf(Math.round(desktop.zoom() * 100));
    if (target < 0 || current < 0 || target === current) return;

    const key = target > current ? '=' : '-';
    const mac = desktop.os === 'macos';
    for (let i = 0; i < Math.abs(target - current); i++) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, metaKey: mac, ctrlKey: !mac }));
    }
}

/** Anchor only the picker opened by the composer. Keep the full keyboard-command dialog. */
function modelDropdown(ctx) {
    const trigger = '[data-action="composer-model"][data-control-type="dialog"]';
    let timeout;
    const observer = new MutationObserver(() => {
        const menu = document.querySelector('[data-slot="dialog-container"]:has(> .model-dialog)');
        if (!menu) return;
        observer.disconnect();
        clearTimeout(timeout);
        menu.setAttribute('data-model-dropdown', '');
    });
    function open(event) {
        if (!event.target.closest(trigger)) return;
        observer.observe(document.body, { childList: true, subtree: true });
        clearTimeout(timeout);
        timeout = setTimeout(() => observer.disconnect(), 1500);
    }
    function keydown(event) {
        if (['ArrowLeft', 'ArrowRight'].includes(event.key) && event.target.closest('[data-model-dropdown]')) {
            event.stopPropagation();
        }
    }
    document.addEventListener('click', open, true);
    document.addEventListener('keydown', keydown, true);
    ctx.add(Style, `
        ${trigger} { anchor-name: --model-trigger; }
        [data-component="dialog-overlay"]:has(~ * [data-model-dropdown]) { opacity: 0 !important; }
        [data-component="dialog-v2"]:has([data-model-dropdown]) { animation: none !important; transform: none !important; }
        [data-slot="dialog-container"][data-model-dropdown] {
            position: fixed !important;
            position-anchor: --model-trigger;
            inset: auto !important;
            bottom: calc(anchor(top) + 6px) !important;
            left: clamp(8px, anchor(left), calc(100vw - 208px)) !important;
            position-try-fallbacks: flip-block;
            width: min(200px, 100vw - 16px) !important;
            max-height: min(360px, 45vh) !important;
            margin: 0 !important;
            border-radius: 6px !important;
            background: var(--surface-raised-stronger-non-alpha) !important;
            animation: none !important;
            transform: none !important;
        }
        [data-model-dropdown] .model-dialog {
            [data-slot="model-dialog-flyout"], [data-slot="model-dialog-variant"],
            [data-slot="search-list-header"], [data-slot="text-input-v2-trailing"],
            [data-slot="dialog-body"] > .contents ~ * { display: none !important; }
            [data-slot="search-list-search"]:has(input:placeholder-shown) {
                position: absolute; width: 1px; height: 1px; overflow: hidden;
                clip-path: inset(50%); padding: 0;
            }
            [data-component="search-list"] { padding: 0; gap: 0; }
            [data-slot="search-list-results"] { padding: 2px; gap: 0; }
            [data-slot="search-list-row"] {
                height: 28px; min-height: 28px; padding: 0 6px 0 12px; border-radius: 4px;
            }
            [data-slot="model-dialog-check"] { order: 1; margin-left: auto; }
        }
    `);
    return () => {
        observer.disconnect();
        clearTimeout(timeout);
        document.removeEventListener('click', open, true);
        document.removeEventListener('keydown', keydown, true);
    };
}

exports.default = Plugin.define({
    setup(ctx) {
        ctx.add(Style, `
            [data-action="vertical-tabs-home"],
            [data-action="vertical-tabs-automations"],
            [data-action="vertical-tabs-search"] { display: none !important; }
            #vertical-tabs-sidebar [data-tauri-drag-region] > div:has(> [data-component="desktop-icon-button"]) {
                order: 1;
                margin-inline-start: 0;
                [data-component="desktop-icon-button"] { width: 28px; padding: 0; }
                button svg { display: none; }
                button::before {
                    content: "";
                    width: 16px;
                    height: 16px;
                    background: currentColor;
                    mask: url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="1.8" stroke-linejoin="round"><path d="M10 2h4l.6 2.5 2 .9 2.3-1.3 2.9 4.9-2 1.7v2.6l2 1.7-2.9 4.9-2.3-1.3-2 .9L14 22h-4l-.6-2.5-2-.9-2.3 1.3L2.2 15l2-1.7v-2.6L2.2 9l2.9-4.9 2.3 1.3 2-.9Z"/><circle cx="12" cy="12" r="3.4"/></svg>') center / contain no-repeat;
                }
            }
        `);
        const appearance = ctx.options.appearance;
        if (!appearance) return;
        initializeAppearance(ctx.desktop, appearance).catch((error) =>
            ctx.log.write('error', `Could not initialize Desktop appearance: ${error}`)
        );
        if (appearance.compact === true) {
            ctx.add(Style, `
                [data-component="session-turn"] [data-slot="session-turn-assistant-content"] { gap: 8px; }
                :root [data-slot="session-turn-list"] { gap: 16px; }
            `);
            return modelDropdown(ctx);
        }
    }
});
