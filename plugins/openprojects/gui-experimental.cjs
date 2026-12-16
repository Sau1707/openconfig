const { Command, Ipc, MenuItem, Panel, Plugin, Style } = require('@opencode/plugin/gui');
const { Schema } = require('effect');
const { createEffect, createMemo, createRoot, onCleanup } = require('solid-js');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const positions = Schema.Array(Schema.Struct({ path: Schema.String, row: Schema.Number, column: Schema.Number }));
const settings = Schema.Struct({
    order: Schema.Array(Schema.String),
    forgotten: Schema.optional(Schema.Array(Schema.String)),
    positions,
    icons: Schema.Record(Schema.String, Schema.String)
});
const preferences = Ipc.define({
    id: 'openprojects.preferences.v2',
    state: Schema.Struct({ home: Schema.String, settings }),
    methods: {
        arrange: { input: positions },
        visibility: { input: Schema.Struct({ path: Schema.String, visible: Schema.Boolean }) },
        icon: { input: Schema.Struct({ path: Schema.String, src: Schema.String }) }
    }
});

/** Resolve the installed plugin directory rather than the active chat's working directory. */
async function main(ctx) {
    const { data } = await ctx.client.plugin.list();
    const source = data.find((plugin) => plugin.id === ctx.id)?.source;
    if (source?.type !== 'local') throw new Error('OpenProjects requires a local plugin folder.');
    const file = path.join(source.path, 'projects.json');
    const home = os.homedir().replaceAll('\\', '/');
    let current = Schema.decodeUnknownSync(settings)(JSON.parse(fs.readFileSync(file, 'utf8')));
    function save(next) {
        fs.writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2) + '\n');
        fs.renameSync(`${file}.tmp`, file);
        current = next;
        provider.changed();
    }
    const provider = ctx.provide(preferences, {
        state: () => ({ home, settings: current }),
        arrange(next) {
            const present = new Set(next.map((p) => p.path));
            save({ ...current, positions: [...next, ...current.positions.filter((p) => p.path && !present.has(p.path))] });
        },
        visibility({ path, visible }) {
            const forgotten = new Set(current.forgotten);
            if (visible) forgotten.delete(path);
            else forgotten.add(path);
            save({ ...current, forgotten: [...forgotten] });
        },
        icon({ path, src }) {
            save({ ...current, icons: { ...current.icons, [path]: src } });
        }
    });
}

/** Keep home-relative folder identities independent of the account name. */
function folderKey(directory, home) {
    const normalized = directory.replaceAll('\\', '/');
    if (normalized === home) return '~';
    return normalized.startsWith(`${home}/`) ? `~${normalized.slice(home.length)}` : normalized;
}

const actions = {
    'Open chat': '',
    'Clean up': 'Use the cleanup skill to simplify this project. Preserve behavior and unrelated edits, then run the relevant checks.',
    'Merge request': 'Review the current branch against its base, run the relevant checks, and open a merge request (or pull request) with a summary and test results.'
};

const actionIcons = {
    'Open in VS Code': 'M16 2l6 2.5v15L16 22 2 8l2-2 12 10V2ZM16 2 2 16l2 2L16 8',
    'Open chat': 'M21 11.5a9 9 0 0 1-13 8L3 21l1.5-5A9 9 0 1 1 21 11.5ZM8 10h8M8 14h5',
    'Clean up': 'M10 3c0 6-2 8-8 8 6 0 8 2 8 8 0-6 2-8 8-8-6 0-8-2-8-8ZM19 2v5m-2.5-2.5h5M19 16v6m-3-3h6',
    'Merge request': 'M6 8v8M8 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM8 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM20 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM18 16v-6q0-4-4-4h-2m3-3-3 3 3 3',
    'Project settings': 'M10 2h4l.6 2.6 2.5 1.5 2.6-.8 2 3.4-2 1.9v2.8l2 1.9-2 3.4-2.6-.8-2.5 1.5L14 22h-4l-.6-2.6-2.5-1.5-2.6.8-2-3.4 2-1.9v-2.8l-2-1.9 2-3.4 2.6.8 2.5-1.5ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0'
};

const cubes = `<svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" fill="none"
    stroke="currentColor" stroke-width="2.35" stroke-linecap="round" stroke-linejoin="round">
    <path d="M18 1.5 26.3 6v9L18 19.5 9.7 15V6zM10 6l8 4.5L26 6M18 10.5v9"/>
    <path d="m9.7 15-8.2 4.5v9L9.7 33l8.3-4.5v-9l-8.3 4.6-8.2-4.6M9.7 24.1V33"/>
    <path d="m26.3 15 8.2 4.5v9L26.3 33 18 28.5M18 19.5l8.3 4.6 8.2-4.6M26.3 24.1V33"/>
</svg>`;

const styles = `
.settings-tab-body > div:has(> .settings-project-list) {
    gap: 0; border-radius: 8px; background: var(--v2-background-bg-layer-01);
    box-shadow: inset 0 0 0 .5px var(--v2-border-border-muted);
}
.settings-tab-body .settings-project-list { background: transparent; box-shadow: none; border-radius: 0 }
.settings-project-list:has(~ .settings-project-list) .settings-project-row-shell:last-child::after {
    content: ''; position: absolute; inset-inline: 12px; bottom: 0; height: .5px; background: var(--v2-border-border-base);
}
.settings-tab-body .project-settings-shared-trigger[aria-label],
.settings-tab-body h3:has(+ .settings-project-list),
.settings-project-row-shell[data-openprojects-forgotten] { display: none }
[data-openprojects-actions] { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13px }
[data-openprojects-actions] button { padding: 6px 10px; border-radius: 6px; cursor: pointer; background: var(--v2-background-bg-layer-02, #ffffff0d) }
[data-openprojects-actions] button:is(:hover,:focus-visible) { background: var(--v2-background-bg-layer-03, #ffffff20) }
[data-openprojects-actions] button:last-child { color: var(--v2-state-fg-danger, #eb7777); margin-inline-start: auto }
.project-map {
    position: relative; isolation: isolate; width: 100%; height: 100%; container-type: inline-size;
    color: var(--v2-text-text-base); background: var(--v2-background-bg-base); font: 400 16px/1.4 system-ui, sans-serif;
}
.project-map.full-map { position: absolute; inset: 8px; width: auto; height: auto; z-index: 10; border-radius: 10px; outline: none }
.project-map .catalog { height: 100%; overflow: auto; box-sizing: border-box; padding: 96px clamp(20px, 40cqw - 168px, 114px) 48px }
.project-map button { padding: 0; background: none; border: 0; color: inherit; font: inherit; cursor: pointer }
.project-map :focus-visible { outline: 2px solid #bcbcc9; outline-offset: 3px }
.project-map .tiles {
    position: relative;
    --cell: 96px; display: grid; grid-template-columns: repeat(auto-fill,var(--cell)); grid-auto-rows: 128px;
    gap: 56px 42px; align-items: start; align-content: start; min-height: 100%;
}
.project-map .tiles h2 {
    position: absolute; grid-column: 1 / -1; top: -30px; margin: 0;
    color: var(--v2-text-text-muted, currentColor); font: 500 13px/18px system-ui, sans-serif;
}
.project-map .tile { display: grid; justify-items: center; gap: 8px; width: 96px; border-radius: 14px }
.project-map .tile[data-path] { cursor: grab; user-select: none; touch-action: none }
.project-map .tile.dragging { opacity: .75; cursor: grabbing; z-index: 2; pointer-events: none }
.project-map .slot {
    width: 96px; height: 96px; box-sizing: border-box; border-radius: 14px;
    border: 1px dashed color-mix(in srgb, currentColor 24%, transparent); pointer-events: none;
}
.project-map .slot.target { outline: 2px solid currentColor; outline-offset: 4px; z-index: 1 }
.project-map .tile :is(svg,img) {
    width: 96px; height: 96px; padding: 29px; box-sizing: border-box;
    color: #f5f5f7; background: #2b2b30; border: 1px solid #404045; border-radius: 14px;
}
.project-map .tile img { padding: 21px; object-fit: contain }
.project-map .tile span { max-width: 124px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 17px }
.project-map .tile[aria-expanded=true] span { transform: translateY(33px); font-size: 13px; line-height: 16px }
.project-map .tile.add svg {
    padding: 32px; stroke-width: 2; background: transparent; color: var(--v2-text-text-muted);
    border: 1px dashed color-mix(in srgb, currentColor 30%, transparent);
}
.project-map .tile.add:not(:hover,:focus-visible) svg { opacity: .55 }
.project-map .tiles:has(.dragging) .add { visibility: hidden }
.project-map .tile:not([aria-expanded=true]):is(:hover,:focus-visible) :is(svg,img) { background: #35353c; border-color: #606069; color: white }
.project-map .veil { position: absolute; inset: 0; container-type: size }
.project-map .actions {
    --radius: min(98px, 49cqw, 49cqh);
    position: absolute; width: calc(2 * var(--radius)); aspect-ratio: 1; transform: translate(-50%, -50%);
    left: clamp(var(--radius), var(--x), 100% - var(--radius)); top: clamp(var(--radius), var(--y), 100% - var(--radius));
    color: #f5f5f7; outline: none; filter: drop-shadow(0 1px 3px #000b);
}
.project-map .actions button {
    position: absolute; left: calc(50% + 38% * sin(var(--angle))); top: calc(50% - 38% * cos(var(--angle)));
    transform: translate(-50%, -50%); width: 21%; aspect-ratio: 1; display: grid; place-items: center;
    box-sizing: border-box; border: 1px solid #ffffff52; border-radius: 50%; background: #252529;
}
.project-map .actions button:is(:hover,:focus-visible) { border-color: currentColor; background: #39393f }
.project-map .actions button svg { transition: transform 120ms ease }
.project-map .actions button:is(:hover,:focus-visible) svg { transform: scale(1.1) }
.project-map .actions span:not(:empty) {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    width: max-content; max-width: 46%; box-sizing: border-box; padding: 5px 8px;
    background: #19191d; border-radius: 7px; color: white; pointer-events: none;
    font: 500 13px/16px system-ui, sans-serif; text-align: center; text-wrap: balance;
}
`;

/** Save image data so the original file is not required on another machine. */
async function saveIcon(ctx, key, file) {
    try {
        let override = '';
        if (file) {
            if (file.size > 512 * 1024) throw new Error('Choose an icon under 512 KB.');
            override = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(file);
            });
            const image = new Image();
            image.src = override;
            await image.decode();
        }
        await ctx.main(preferences).icon({ path: key, src: override });
    } catch (error) {
        await ctx.dialogs.alert({ title: 'Could not update project icon', description: error.message });
    }
}

/** Desktop exposes the Projects settings tab but not its per-folder navigation. */
function openProjectSettings(ctx, directory) {
    const observer = new MutationObserver(select);
    const timeout = setTimeout(stop, 4000);
    function stop() {
        observer.disconnect();
        clearTimeout(timeout);
        ctx.signal.removeEventListener('abort', stop);
    }
    function select() {
        const row = document.querySelector(`[data-component="settings-project-card"] button[title="${CSS.escape(directory)}"]`);
        if (row) {
            stop();
            row.click();
            return;
        }
        document.querySelector('.project-settings-shared-trigger[aria-label][aria-expanded="false"]')?.click();
    }
    ctx.signal.addEventListener('abort', stop);
    observer.observe(document.body, { childList: true, subtree: true });
    ctx.layout.settings('projects');
    select();
}

/** Share the portable visibility list between the grid and Desktop settings. */
async function setVisibility(ctx, path, visible) {
    try {
        await ctx.main(preferences).visibility({ path, visible });
    } catch (error) {
        await ctx.dialogs.alert({ title: 'Could not update project visibility', description: error.message });
    }
}

/** Center the actions on the project's icon. */
function showActions(ctx, root, event, project, dismiss) {
    const trigger = event.currentTarget;
    const veil = document.createElement('div');
    veil.className = 'veil';
    veil.innerHTML = '<div class="actions" role="group" aria-label="Project actions"><span aria-hidden="true"></span></div>';
    const menu = veil.firstChild;
    const label = menu.firstChild;
    const catalog = root.firstChild;
    catalog.inert = true;
    trigger.setAttribute('aria-expanded', 'true');
    root.append(veil);

    function close() {
        veil.remove();
        catalog.inert = false;
        trigger.removeAttribute('aria-expanded');
        trigger.focus({ preventScroll: true });
    }

    veil.onclick = (e) => {
        if (e.target === veil || e.target === menu) close();
    };
    veil.onkeydown = (e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        close();
    };
    function addAction(action, run) {
        const button = document.createElement('button');
        button.setAttribute('aria-label', action);
        button.innerHTML = `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${actionIcons[action]}"/></svg>`;
        button.onpointerenter = button.onfocus = () => { label.textContent = action; };
        button.onpointerleave = button.onblur = () => { label.textContent = ''; };
        button.onclick = () => {
            close();
            run();
        };
        menu.append(button);
    }
    for (const [action, prompt] of Object.entries(actions)) {
        addAction(action, () => {
            dismiss?.();
            ctx.layout.draft({ server: 'sidecar', directory: project.canonical, prompt });
        });
    }
    if (ctx.desktop) addAction('Open in VS Code', async () => {
        const app = ctx.desktop.os === 'macos' ? 'Visual Studio Code' : 'code';
        try {
            await ctx.desktop.launch(project.canonical, app);
        } catch (error) {
            await ctx.dialogs.alert({ title: 'Could not open VS Code', description: error.message });
        }
    });
    addAction('Project settings', () => {
        dismiss?.();
        openProjectSettings(ctx, project.canonical);
    });
    const bounds = root.getBoundingClientRect();
    const rect = trigger.firstElementChild.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    menu.style.setProperty('--x', `${x - bounds.left}px`);
    menu.style.setProperty('--y', `${y - bounds.top}px`);
    const buttons = menu.querySelectorAll('button');
    const offset = buttons.length % 2 === 0 ? 0.5 : 0;
    buttons.forEach((button, i) => button.style.setProperty('--angle', `${(i + offset) / buttons.length}turn`));
    menu.tabIndex = -1;
    (event.detail ? menu : buttons[0]).focus({ preventScroll: true });
}

/** Wrap each saved row independently so narrower windows keep the same groups. */
function projectGrid(tiles, ctx) {
    const prefs = ctx.main(preferences);
    let columns, stepX, stepY, drag;
    const catalog = tiles.parentElement;
    const cells = new Map();
    const headings = ['Core', 'Libraries', 'Solutions', 'Others'].map((name) => {
        const heading = document.createElement('h2');
        heading.textContent = name;
        return heading;
    });
    const last = headings.length - 1;
    const starts = [];
    const guides = [];
    const cellOf = (button) => (Number(button.style.gridRowStart) - 1) * columns + Number(button.style.gridColumnStart) - 1;
    const place = (node, index) => {
        node.style.gridColumn = index % columns + 1;
        node.style.gridRow = Math.floor(index / columns) + 1;
    };
    const reset = () => {
        if (!drag) return;
        cancelAnimationFrame(drag.scroll);
        drag.button.classList.remove('dragging');
        drag.button.style.removeProperty('transform');
        for (const guide of guides) guide.remove();
        guides.length = 0;
        drag = undefined;
    };
    const position = (index, path) => {
        const row = Math.floor(index / columns);
        const section = starts.findLastIndex((start) => start <= row);
        const offset = row - starts[section];
        return {
            path,
            row: section === last ? last + offset : section,
            column: index % columns + (section === last ? 0 : offset * columns)
        };
    };
    const add = document.createElement('button');
    add.className = 'tile add';
    add.title = 'Open project folder';
    add.innerHTML = `<svg viewBox="0 0 36 36" aria-hidden="true" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
        <path d="M10 18h16M18 10v16"/>
    </svg>`;
    const openFolder = async (index) => {
        if (!ctx.desktop?.pick) return ctx.layout.project('sidecar', add.title);
        const target = position(index);
        try {
            const [directory] = await ctx.desktop.pick({ directory: true, title: add.title });
            if (!directory) return;
            const state = prefs.state();
            const path = folderKey(directory, state.home);
            await prefs.arrange([{ ...target, path }]);
            if (state.settings.forgotten?.includes(path)) await prefs.visibility({ path, visible: true });
            ctx.layout.draft({ server: 'sidecar', directory, prompt: '' });
        } catch (error) {
            ctx.dialogs.alert({ title: 'Could not open project', description: error.message });
        }
    };
    const layout = (positions = prefs.state()?.settings.positions) => {
        const saved = new Map(positions?.map((p) => [p.path, p]));
        if (!tiles.clientWidth) return;
        const style = getComputedStyle(tiles);
        const gap = parseFloat(style.columnGap);
        stepX = parseFloat(style.getPropertyValue('--cell')) + gap;
        columns = Math.max(1, Math.floor((tiles.clientWidth + gap) / stepX));
        stepY = parseFloat(style.gridAutoRows) + parseFloat(style.rowGap);
        cells.clear();
        const groups = headings.map(() => new Map());
        const pending = [];
        for (const button of tiles.querySelectorAll('.add')) button.remove();
        for (const button of tiles.querySelectorAll('.tile[data-path]')) {
            const p = saved.get(button.dataset.path);
            const group = groups[Math.min(p?.row ?? last, last)];
            const index = p && (Math.max(0, p.row - last) * columns + p.column);
            if (p && !group.has(index)) group.set(index, button);
            else pending.push(button);
        }
        let index = 0;
        for (const button of pending) {
            while (groups[last].has(index)) index++;
            groups[last].set(index, button);
        }
        let row = 0;
        groups.forEach((group, i) => {
            starts[i] = row;
            const heading = headings[i];
            heading.style.gridRow = row + 1;
            if (!heading.isConnected) tiles.append(heading);
            for (const [index, button] of group) cells.set(row * columns + index, button);
            row += Math.floor(Math.max(0, ...group.keys()) / columns) + 1;
        });
        if (groups[last].size === (row - starts[last]) * columns) row++;
        tiles.style.gridTemplateRows = `repeat(${row}, ${style.gridAutoRows})`;
        cells.forEach(place);
        for (let i = 0; i < row * columns; i++) {
            if (cells.has(i)) continue;
            const button = add.cloneNode(true);
            const section = starts.findLastIndex((start) => start <= Math.floor(i / columns));
            button.setAttribute('aria-label', `Open project folder in ${headings[section].textContent}, slot ${i - starts[section] * columns + 1}`);
            button.onclick = () => openFolder(i);
            place(button, i);
            tiles.append(button);
        }
    };
    const move = (button, to) => {
        const from = cellOf(button);
        if (from === to || to < 0) return;
        const other = cells.get(to);
        cells.delete(from);
        if (other) cells.set(from, other);
        cells.set(to, button);
        const positions = [...cells].map(([index, tile]) => position(index, tile.dataset.path));
        layout(positions);
        prefs.arrange(positions).catch((error) => {
            layout();
            ctx.dialogs.alert({ title: 'Could not save project layout', description: error.message });
        });
        button.focus({ preventScroll: true });
    };
    const resize = new ResizeObserver(() => {
        if (!drag) layout();
    });
    resize.observe(tiles);
    onCleanup(() => {
        reset();
        resize.disconnect();
    });
    let moved = false;
    tiles.addEventListener('click', (event) => {
        if (moved && event.detail) event.stopPropagation();
    }, true);
    tiles.onpointerdown = (event) => {
        moved = false;
        const button = event.target.closest('[data-path]');
        if (!button || event.button !== 0 || !event.isPrimary) return;
        const rect = button.getBoundingClientRect();
        drag = { button, x: event.clientX, y: event.clientY, dx: event.clientX - rect.left, dy: event.clientY - rect.top };
        button.setPointerCapture(event.pointerId);
    };
    const updateDrag = (event) => {
        if (!drag || !event.isPrimary) return;
        const { button, x, y, dx, dy } = drag;
        if (!guides.length) {
            if (Math.hypot(event.clientX - x, event.clientY - y) < 5) return;
            moved = true;
            button.classList.add('dragging');
            const rows = Math.max(starts[last] + 1, Math.ceil(tiles.clientHeight / stepY), Math.floor(Math.max(...cells.keys()) / columns) + 2);
            for (let i = 0; i < rows * columns; i++) {
                const guide = document.createElement('div');
                guide.className = 'slot';
                place(guide, i);
                tiles.append(guide);
                guides.push(guide);
            }
        }
        const rect = tiles.getBoundingClientRect();
        const left = event.clientX - rect.left - dx;
        const top = event.clientY - rect.top - dy;
        const column = Math.round(left / stepX);
        const row = Math.round(top / stepY);
        guides[drag.target]?.classList.remove('target');
        drag.target = column >= 0 && column < columns ? row * columns + column : -1;
        guides[drag.target]?.classList.add('target');
        const from = cellOf(button);
        button.style.transform = `translate(${left - from % columns * stepX}px, ${top - Math.floor(from / columns) * stepY}px)`;
        cancelAnimationFrame(drag.scroll);
        const bounds = catalog.getBoundingClientRect();
        const speed = event.clientY < bounds.top + 32 ? -10 : event.clientY > bounds.bottom - 32 ? 10 : 0;
        if (speed) {
            drag.scroll = requestAnimationFrame(() => {
                const before = catalog.scrollTop;
                catalog.scrollTop += speed;
                if (catalog.scrollTop !== before) updateDrag(event);
            });
        }
    };
    tiles.onpointermove = updateDrag;
    tiles.onpointerup = () => {
        if (!drag) return;
        const { button, target } = drag;
        const valid = !!guides[target];
        reset();
        if (valid) move(button, target);
    };
    tiles.onlostpointercapture = reset;
    tiles.onkeydown = (event) => {
        if (event.key === 'Escape' && drag) {
            event.stopPropagation();
            reset();
            return;
        }
        const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
        if (!event.altKey || !delta || !event.target.dataset.path) return;
        event.preventDefault();
        move(event.target, cellOf(event.target) + delta);
        event.target.scrollIntoView({ block: 'nearest' });
    };
    return () => {
        reset();
        layout();
    };
}

/** Share the same catalog between the sidebar page and session panel. */
function projectsView(ctx, dismiss) {
    const root = document.createElement('div');
    root.className = 'project-map';
    root.innerHTML = '<div class="catalog"><div class="tiles"></div></div>';
    const tiles = root.querySelector('.tiles');
    const prefs = ctx.main(preferences);
    const layout = projectGrid(tiles, ctx);
    const catalog = createMemo(() => {
        const state = prefs.state();
        if (!state) return;
        const { order, icons, forgotten } = state.settings;
        return { home: state.home, order, icons, forgotten };
    }, undefined, { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
    root.onkeydown = (event) => {
        if (event.key === 'Escape') dismiss?.();
    };
    createEffect(() => {
        const config = catalog();
        if (!config) return;
        const projects = ctx.servers.get('sidecar')?.data.project.list() ?? [];
        const folders = new Map();
        const forgotten = new Set(config.forgotten);
        for (const project of projects) {
            if (forgotten.has(folderKey(project.canonical, config.home))) continue;
            const existing = folders.get(project.canonical);
            if (!existing || (!existing.vcs && project.vcs)) folders.set(project.canonical, project);
        }
        const rank = new Map(config.order.map((path, index) => [path, index]));
        const priority = (project) => rank.get(folderKey(project.canonical, config.home)) ?? rank.size;
        const sorted = [...folders.values()].sort((a, b) =>
            priority(a) - priority(b)
            || a.canonical.localeCompare(b.canonical)
        );
        tiles.replaceChildren();
        for (const project of sorted) {
            const button = document.createElement('button');
            button.className = 'tile';
            button.dataset.path = folderKey(project.canonical, config.home);
            button.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown');
            button.innerHTML = cubes + '<span></span>';
            const src = (config.icons[button.dataset.path] ?? project.icon?.override) || project.icon?.url;
            if (src) {
                const fallback = button.firstChild;
                const icon = new Image();
                icon.draggable = false;
                icon.alt = '';
                icon.onerror = () => icon.replaceWith(fallback);
                fallback.replaceWith(icon);
                icon.src = src;
            }
            const name = project.name || project.canonical.split(/[/\\]/).pop() || project.canonical;
            button.lastChild.textContent = name;
            button.title = `${name} — ${project.canonical}`;
            button.onclick = (event) => showActions(ctx, root, event, project, dismiss);
            tiles.append(button);
        }
        createEffect(layout);
    });
    return root;
}

/** The settings list exposes the folder path, but the detail page only shows its name. */
function installProjectSettings(ctx) {
    const prefs = ctx.main(preferences);
    const controls = document.createElement('div');
    controls.dataset.openprojectsActions = '';
    controls.innerHTML = '<button type="button">Change icon</button><button type="button">Reset icon</button><button type="button">Forget project</button>';
    const [change, reset, forget] = controls.children;
    let selected;
    function select(event) {
        const row = event.target.closest('[data-component="settings-project-card"] button[title]');
        if (row) selected = row.title;
    }
    document.addEventListener('click', select, true);

    function sync() {
        document.querySelector('.settings-tab-body .project-settings-shared-trigger[aria-label][aria-expanded="false"]')?.click();
        const state = prefs.state();
        if (!state) return;
        const hidden = new Set(state.settings.forgotten);
        const detail = document.querySelector('.project-settings-general');
        if (detail && selected) {
            const key = folderKey(selected, state.home);
            if (hidden.has(key)) {
                selected = undefined;
                return controls.remove();
            }
            reset.hidden = !state.settings.icons[key];
            change.onclick = () => {
                const picker = document.createElement('input');
                picker.type = 'file';
                picker.accept = 'image/svg+xml,image/png,image/jpeg,image/webp';
                picker.onchange = () => {
                    if (picker.files.length) void saveIcon(ctx, key, picker.files[0]);
                };
                picker.click();
            };
            reset.onclick = () => saveIcon(ctx, key);
            forget.onclick = () => setVisibility(ctx, key, false);
            if (controls.parentNode !== detail) detail.prepend(controls);
            return;
        }
        if (controls.parentNode) {
            controls.remove();
            selected = undefined;
        }
        for (const card of document.querySelectorAll('[data-component="settings-project-card"]')) {
            const row = card.querySelector('button[title]');
            if (!row) continue;
            const key = folderKey(row.title, state.home);
            card.closest('.settings-project-row-shell')?.toggleAttribute('data-openprojects-forgotten', hidden.has(key));
        }
    }

    const relevant = '.settings-project-row-shell, .project-settings-shared-trigger, .project-settings-general';
    const observer = new MutationObserver((records) => {
        for (const record of records) {
            if (controls.parentNode && !controls.isConnected) return sync();
            for (const node of record.addedNodes) {
                if (node.nodeType === 1 && (node.matches(relevant) || node.querySelector(relevant))) return sync();
            }
        }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    createEffect(sync);
    onCleanup(() => {
        observer.disconnect();
        document.removeEventListener('click', select, true);
        controls.remove();
        document.querySelectorAll('[data-openprojects-forgotten]').forEach((row) => row.removeAttribute('data-openprojects-forgotten'));
    });
}

/** Desktop has no sidebar registry. Anchor to the shell's action IDs, independent of locale. */
function installProjects(ctx) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.titlebarTabAction = '';
    button.dataset.action = 'openprojects';
    button.innerHTML = cubes + '<span class="min-w-0 truncate">Projects</span>';
    button.firstChild.setAttribute('width', '16');
    button.firstChild.setAttribute('height', '16');

    let movedSession;
    const attach = () => {
        const home = document.querySelector('[data-action="vertical-tabs-home"]');
        if (!home) return;
        const session = document.querySelector('#vertical-tabs-sidebar [data-action="vertical-tabs-new-session"]');
        if (button.isConnected && session === movedSession) return;
        const header = document.querySelector('#vertical-tabs-sidebar [data-tauri-drag-region]:has(> div > [data-component="desktop-icon-button"])');
        const slot = header?.querySelector(':scope > .flex-1');
        button.className = home.className;
        if (session && slot && !slot.contains(session)) {
            session.replaceWith(button);
            slot.append(session);
            movedSession = session;
        } else if (home.nextElementSibling !== button) {
            home.after(button);
        }
    };
    attach();
    const observer = new MutationObserver((records) => {
        if (!button.isConnected || records.some((record) => record.target === button.parentNode)) attach();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    let close;
    const open = () => {
        if (close) return;
        const main = document.querySelector('main.contain-content');
        if (!main) return;
        createRoot((dispose) => {
            close = dispose;
            const view = projectsView(ctx, dispose);
            view.classList.add('full-map');
            view.tabIndex = -1;
            main.append(view);
            button.dataset.state = 'pressed';
            button.setAttribute('aria-current', 'page');
            view.focus();

            const leave = (event) => {
                if (!button.contains(event.target) && event.target.closest('#vertical-tabs-sidebar')) dispose();
            };
            document.addEventListener('click', leave, true);
            const path = ctx.router.path();
            createEffect(() => {
                if (ctx.router.path() !== path) dispose();
            });
            onCleanup(() => {
                document.removeEventListener('click', leave, true);
                if (view.contains(document.activeElement)) button.focus();
                view.remove();
                delete button.dataset.state;
                button.removeAttribute('aria-current');
                close = undefined;
            });
        });
    };
    button.onclick = () => close ? close() : open();
    ctx.add(Command, { id: 'open', title: 'Open projects', keywords: 'openprojects', run: open });
    return () => {
        observer.disconnect();
        close?.();
        if (movedSession?.isConnected) button.replaceWith(movedSession);
        else button.remove();
    };
}

exports.default = Plugin.define({
    main,
    setup(ctx) {
        const tab = { id: 'map', title: 'Projects', closable: 'compact' };
        const key = `${ctx.id}:${tab.id}`;
        ctx.add(Style, styles);
        installProjectSettings(ctx);
        const prefs = ctx.main(preferences);
        ctx.add(Command, () => ({
            id: 'restore',
            title: 'Restore forgotten project',
            enabled: !!prefs.state()?.settings.forgotten?.length,
            async run() {
                const paths = prefs.state()?.settings.forgotten ?? [];
                const path = await ctx.dialogs.select({
                    title: 'Restore forgotten project',
                    options: paths.map((value) => ({ title: value, value }))
                });
                if (path) await setVisibility(ctx, path, true);
            }
        }));
        ctx.add(Panel, {
            id: tab.id,
            region: 'side',
            list: ({ open }) => open.includes(tab.id) ? [tab] : [],
            render: () => projectsView(ctx)
        });
        ctx.add(MenuItem, () => {
            const session = ctx.sessions.current();
            return {
                menu: 'session.panel', id: 'open', title: tab.title, icon: 'folder',
                opened: !!session && ctx.layout.state(key, session) !== 'closed',
                run: () => {
                    if (session) ctx.layout.open(key, session);
                }
            };
        });
        return installProjects(ctx);
    }
});
