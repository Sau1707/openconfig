import plugin from '@opencode/plugin';
import ui from '@opencode/ui';

type Project = {
    id: string;
    canonical: string;
    name?: string;
    icon?: { override?: string; url?: string };
    sandboxes: string[];
};
type Chat = {
    id: string;
    projectID: string;
    title?: string | null;
    outcome?: string;
    time: { updated: number; archived?: number; idle?: number; busy?: number; viewed?: number };
};
type Page = { data: Chat[]; cursor: { next?: string | null } };
type HomeView = 'grid' | 'native' | { moving: string };

const homeFolders = [
    'longlink', 'linklong', 'videos', 'core', 'openconfig',
    'ezstorage', 'ch', 'swisstenders', 'swissarch', 'swissimmo'
];

export default plugin.defineWindow((ctx) => {
    const server = ctx.GetService('Server');
    const tabs = ctx.GetService('Tabs');
    const sessions = ctx.GetService('Sessions');
    const app = ctx.GetService('App');
    const composer = ctx.GetService('Composer');
    const workspace = ctx.GetService('Workspace');
    const store = ctx.GetService('Store');
    const version = store.Memory('history', 0);
    const catalog = store.Memory('projects', 0);
    const homeView = store.Memory<HomeView>('home-view', 'grid');
    const projectOrder = store.Value<string[]>('project-order', []);
    const archiveScope = store.Memory('archive-scope', '');
    const since = store.Value('notifications-since', 0);
    if (!since.Get()) since.Set(ctx.GetService('System').Now());

    function unread({ time, outcome }: Chat) {
        return outcome === 'succeeded' && !time.archived &&
            (time.idle ?? 0) > Math.max(since.Get(), time.viewed ?? 0, time.busy ?? 0);
    }
    app.RouteChanged.Connect(() => {
        if (app.Route().kind !== 'home') homeView.Set('grid');
    });
    const refresh = () => version.Set(version.Get() + 1);

    // Desktop 2.6.5: header and actions, project heading, and sidebar gutters.
    const sidebarChrome = 189 + 44 + 30;
    let historyHeight = 240;
    ctx.AddSlot({
        id: 'viewport',
        at: 'window.overlay',
        render(_view, { width, height }) {
            if (height) historyHeight = Math.max(30, height - sidebarChrome);
            if (app.Route().kind !== 'home' || !width || !height) return null;
            const view = homeView.Get();
            return view === 'native' ? null : home(width, height, view);
        }
    });

    const shortcuts = [
        { title: 'Commit', prompt: 'Commit the changes from this chat. Preserve unrelated work and do not push.' },
        { title: 'Merge', prompt: '/merge', help: 'Publish a pull request without merging it' },
        { title: 'Cleanup', prompt: 'Use the cleanup skill on the changes from this chat.' }
    ];

    function prepare(prompt: string) {
        const text = composer.Text();
        const previous = shortcuts.find(item => text.startsWith(`${item.prompt} `));
        const draft = previous ? text.slice(previous.prompt.length + 1) : text;
        composer.SetText(`${prompt} ${draft}`);
        composer.Focus();
    }

    ctx.AddSlot({
        id: 'quick-commands',
        at: 'composer.before',
        render() {
            const directory = composer.Directory();
            const path = `/api/command?location%5Bdirectory%5D=${server.EncodeUri(directory)}`;
            const commands = server.Resource<{ data: { name: string }[] }>(path, catalog.Get()).json?.data ?? [];
            async function showAll() {
                const session = app.Route().sessionId;
                const items = shortcuts.map(({ title, prompt }) => ({ title, id: prompt }));
                for (const { name } of commands) {
                    const id = `/${name}`;
                    if (!items.some(item => item.id === id)) items.push({ id, title: id });
                }
                const choice = await ctx.GetService('Menu').OpenAsync({
                    anchorKey: 'all-commands', side: 'top', label: 'All commands', items
                });
                if (choice && composer.Active() && app.Route().sessionId === session && composer.Directory() === directory) {
                    prepare(choice);
                }
            }
            async function openInCode() {
                const code = workspace.OpenInApps().find(app =>
                    app.id === 'vscode' || app.name === 'Visual Studio Code' || app.name === 'VS Code'
                );
                if (!code) {
                    ctx.GetService('Toast').Error('VS Code was not found');
                    return;
                }
                const route = app.Route();
                if (route.kind === 'session' && route.sessionId) {
                    const result = await app.WriteDataFileAsync('vscode.json', JSON.stringify({
                        directory, sessionId: route.sessionId
                    }));
                    if (!result.ok) ctx.GetService('Toast').Error('Could not send chat to VS Code', result.error);
                }
                workspace.OpenIn(code.id, directory);
            }
            return ui.row({ gap: 6 }, [
                ...shortcuts.map(({ title, prompt, help }) => ui.button({
                    text: title, size: 'small', help, onPress: () => prepare(prompt)
                })),
                ui.button({ key: 'all-commands', text: 'All', size: 'small', menuTrigger: true, onPress: showAll }),
                server.IsLocal() && !!directory && ui.button({
                    text: 'VS Code', size: 'small', help: 'Open project and chat in VS Code', onPress: openInCode
                })
            ]);
        }
    });

    for (const event of ['created', 'deleted', 'moved', 'renamed', 'archived', 'unarchived', 'execution.', 'viewed']) {
        server.OnEvent(`session.${event}`).Connect(refresh);
    }
    server.OnEvent('project.').Connect(() => catalog.Set(catalog.Get() + 1));
    server.Connected.Connect(() => {
        catalog.Set(catalog.Get() + 1);
        refresh();
    });

    function projects() {
        return server.Resource<Project[]>('/api/project', catalog.Get()).json ?? [];
    }

    function projectIcon(project: Project | undefined, size: number) {
        const src = project?.icon?.override || project?.icon?.url;
        const fallback = ui.icon('folder', { size });
        return src ? ui.image({ src, w: size, h: size, fit: 'contain' }, fallback) : fallback;
    }

    function home(width: number, height: number, view: Exclude<HomeView, 'native'>) {
        const available = projects();
        const compact = height < 600 || width < 620;
        const size = compact ? 32 : 40;
        const square = compact ? 62 : 96;
        const gap = compact ? 16 : 26;
        const cols = width >= 620 ? 4 : width >= 420 ? 3 : width >= 216 ? 2 : 1;
        const gridWidth = Math.min(width - 32, cols * (square + 16 + gap) - gap);
        const rowHeight = square + 28;
        const { chats } = loadChats('archived=false', since.Get());
        const running = new Set(sessions.List().filter(session => session.busy).map(session => session.projectId));
        const counts = new Map<string, number>();
        for (const chat of chats) {
            if (unread(chat)) counts.set(chat.projectID, (counts.get(chat.projectID) ?? 0) + 1);
        }
        const tiles: UiNode[] = [];
        const editing = view !== 'grid';
        const selected = editing ? view.moving : '';
        function tile(key: string, name: string, icon: UiNode, onPress: () => void, help = name, folder?: string) {
            const count = counts.get(key) ?? 0;
            const busy = running.has(key);
            const label = name + (count ? `, ${count} unread` : '') + (busy ? ', running' : '');
            const active = folder === selected;
            return ui.col({ key, h: rowHeight, align: 'center', gap: 8 }, [
                ui.col({
                    role: 'button', label, help, focusable: true, cursor: 'pointer', onPress,
                    w: square, h: square, center: true, radius: 14,
                    borderWidth: active ? 3 : 1, border: active ? '#649fff' : 'border-weak',
                    fill: folder ? 'surface-2' : undefined, hover: 'surface-3', press: 'surface-press'
                }, [
                    icon,
                    busy && ui.row({
                        pin: { top: -8, left: compact ? 0 : -10 }, w: 24, h: 24, center: true, radius: 12,
                        fill: 'surface-2', border: 'bg-base', borderWidth: 2
                    }, [
                        ui.loader({ size: 16, label: 'Running' })
                    ]),
                    count > 0 && ui.row({
                        pin: { top: -8, right: -10 }, minW: 24, h: 24, px: 5, center: true,
                        radius: 12, fill: '#dc3545', border: 'bg-base', borderWidth: 2
                    }, [ui.text(count > 99 ? '99+' : String(count), { size: 12, weight: 'semibold', color: '#ffffff' })])
                ]),
                folder && ui.row({ cursor: 'pointer', onPress }, [ui.text(name, { size: 14, truncate: true })])
            ]);
        }
        const order = projectOrder.Get().map(folder => homeFolders.includes(folder) ? folder : '');
        for (const folder of homeFolders) {
            if (!order.includes(folder)) order.push(folder);
        }
        while (order.length < 15) order.push('');
        let hasProject = false;
        for (const [index, folder] of order.entries()) {
            const project = folder && available.find(item => item.canonical.endsWith(`/Documents/${folder}`));
            function moveHere() {
                const source = order.indexOf(selected);
                if (source >= 0 && source !== index) {
                    const next = [...order];
                    next[source] = folder;
                    next[index] = selected;
                    projectOrder.Set(next);
                }
                homeView.Set({ moving: '' });
            }
            if (!project) {
                tiles.push(ui.col({ key: `empty-${index}`, h: rowHeight, align: 'center' }, [
                    ui.col({
                        w: square, h: square, radius: 14, borderWidth: 1, border: 'border-weak',
                        opacity: selected ? 1 : 0.45,
                        ...(selected ? {
                            role: 'button', label: 'Move here', focusable: true, cursor: 'pointer',
                            hover: 'surface-3', onPress: moveHere
                        } as const : {})
                    }, [])
                ]));
                continue;
            }
            hasProject = true;
            const press = () => {
                if (!editing) return tabs.Open({ directory: project.canonical });
                if (!selected) return homeView.Set({ moving: folder });
                moveHere();
            };
            const action = !selected ? 'Select project to move' : selected === folder ? 'Cancel move' : 'Swap projects';
            tiles.push(tile(project.id, project.name || folder, projectIcon(project, size),
                press, editing ? action : project.canonical, folder));
        }
        if (!hasProject) return null;
        if (!editing) tiles.push(tile('open', 'Open folder', ui.icon('plus', { size: 24, color: 'text-weak' }),
            () => ctx.GetService('Layout').OpenProject(server.IsLocal() ? 'local' : app.Route().server || 'local')));
        const gridHeight = Math.ceil((order.length + 1) / cols) * (rowHeight + gap) - gap;
        const area = height - 44;
        return ui.col({
            key: 'project-home', w: width, h: area, mt: 44, fill: 'bg-base', onPress: () => {}
        }, [
            ui.col({
                mt: 52, h: area - 52, align: 'center', scrollY: true,
                pt: Math.max(0, (area - gridHeight) / 2 - 52), pb: 12
            }, [ui.row({ w: gridWidth, cols, gap }, tiles)]),
            ui.row({ pin: { top: 12, right: 16 }, gap: 8 }, [
                ui.button({
                    text: editing ? 'Done' : 'Reorder',
                    onPress: () => homeView.Set(editing ? 'grid' : { moving: '' })
                }),
                !editing && ui.button({ text: 'Native Home', onPress: () => homeView.Set('native') })
            ])
        ]);
    }

    ctx.AddSlot({
        id: 'show-grid',
        at: 'home.main',
        render: () => homeView.Get() === 'native'
            ? ui.button({ text: 'Project grid', onPress: () => homeView.Set('grid') })
            : null
    });

    function loadChats(scope: string, after?: number) {
        const chats: Chat[] = [];
        let footer: UiNode | undefined;
        let path = `/api/session?${scope}&parentID=null&order=desc&limit=200`;
        while (path) {
            const page: Resource<Page> = server.Resource<Page>(path, version.Get());
            if (page.status === 'loading') {
                footer = ui.shimmer('Loading chats…', { px: 8 });
                break;
            }
            if (!page.json?.data) {
                footer = ui.button({ text: 'Retry loading chats', onPress: refresh });
                break;
            }
            chats.push(...page.json.data);
            if (after && chats.length && chats[chats.length - 1].time.updated < after) break;
            const next = page.json.cursor.next;
            path = next ? `/api/session?cursor=${server.EncodeUri(next)}` : '';
        }
        return { chats, footer };
    }

    async function setArchived(id: string, archived: boolean) {
        const result = await server.RequestAsync('PATCH', `/api/session/${server.EncodeUri(id)}`, { archived });
        if (!result.ok) {
            ctx.GetService('Toast').Error(archived ? 'Could not archive chat' : 'Could not restore chat', result.error);
            return;
        }
        refresh();
    }

    function history(scope: string, archived: boolean, active?: string) {
        const { chats, footer } = loadChats(`${scope}&archived=${archived}`);
        const busy = new Set(sessions.List().filter((session) => session.busy).map((session) => session.id));
        if (!chats.length) return ui.col({ h: historyHeight, w: 'full' }, [
            footer ?? ui.text(archived ? 'No archived chats' : 'No chats yet', { px: 8, color: 'text-weak', size: 13 })
        ]);
        const count = chats.length + Number(!!footer);
        return ui.virtualList({
            key: `${scope}:${archived}`, w: 'full', h: historyHeight, gap: 2, estimatedRowHeight: 28, count,
            version: JSON.stringify([scope, archived, version.Get(), active, chats.length, ...busy]),
            rowKey: (index) => chats[index]?.id ?? 'footer',
            renderRow(index) {
                const chat = chats[index];
                if (!chat && footer) return footer;
                const title = chat.title || 'Untitled chat';
                const pending = active !== chat.id && !busy.has(chat.id) && unread(chat);
                return ui.row({
                    key: chat.id, w: 'full', h: 28, align: 'center', radius: 6,
                    fill: active === chat.id ? 'surface-selected' : undefined, hover: 'surface-hover'
                }, [
                    ui.row({
                        grow: 1, minW: 0, h: 28, px: 8, gap: 6, align: 'center',
                        role: 'button', label: pending ? `${title}, unread` : title, help: title, focusable: true,
                        onPress: () => tabs.Open({ sessionId: chat.id })
                    }, [
                        ui.text(title, { grow: 1, minW: 0, truncate: true, size: 13 }),
                        pending && ui.col({ w: 8, h: 8, radius: 4, fill: '#dc3545' }),
                        busy.has(chat.id) && ui.loader({ size: 14, label: 'Running' })
                    ]),
                    ui.iconButton({
                        icon: archived ? 'arrow-undo-down' : 'archive', size: 'small',
                        label: `${archived ? 'Restore' : 'Archive'} ${title}`,
                        help: archived ? 'Restore chat' : 'Archive chat',
                        onPress: () => setArchived(chat.id, !archived)
                    })
                ]);
            }
        });
    }

    ctx.AddSlot({
        id: 'history',
        at: 'sidebar.section',
        render() {
            const route = app.Route();
            if (route.kind !== 'session' && route.kind !== 'draft') return null;
            const session = route.kind === 'session' ? sessions.Routed() : null;
            const directory = (route.kind === 'draft' ? composer.Directory() : session?.directory) || route.directory;
            if (!directory) return null;
            const available = projects();
            const project = available.find((item) => item.id === session?.projectId)
                ?? available.find((item) => item.canonical === directory || item.sandboxes.includes(directory));
            const id = session?.projectId || project?.id;
            const scope = id && id !== 'global'
                ? `project=${server.EncodeUri(id)}`
                : `directory=${server.EncodeUri(directory)}`;
            const name = project?.name || (project?.canonical || directory).split('/').pop() || directory;
            const archived = archiveScope.Get() === scope;
            const toggleLabel = archived ? 'Back to chats' : 'Show archived chats';
            return ui.col({ w: 'full', gap: 4, py: 6 }, [
                ui.row({ w: 'full', pl: 8, gap: 6, align: 'center' }, [
                    projectIcon(project, 16),
                    ui.text(name, { size: 13, weight: 'semibold', grow: 1, minW: 0, truncate: true, help: directory }),
                    ui.iconButton({
                        icon: archived ? 'arrow-left' : 'archive', label: toggleLabel, help: toggleLabel,
                        onPress: () => archiveScope.Set(archived ? '' : scope)
                    }),
                    ui.iconButton({
                        icon: 'plus', label: `New chat in ${name}`,
                        onPress() {
                            archiveScope.Set('');
                            tabs.Open({ directory });
                        }
                    })
                ]),
                history(scope, archived, session?.id)
            ]);
        }
    });
});
