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
    location: { directory: string };
    projectID: string;
    title?: string | null;
    outcome?: string;
    time: { updated: number; archived?: number; idle?: number; busy?: number; viewed?: number };
};
type Page = { data: Chat[]; cursor: { next?: string | null } };
type HomeView = 'grid' | 'native';
type Agent = { id: string; mode: string; hidden?: boolean };

const homeFolders = [
    'longlink', 'linklong', 'videos', 'core', 'openconfig',
    'ezstorage', 'ch', 'swisstenders', 'swissarch', 'swissimmo'
];

export default plugin.defineWindow((ctx) => {
    const server = ctx.GetService('Server');
    const servers = ctx.GetService('Servers');
    const tabs = ctx.GetService('Tabs');
    const sessions = ctx.GetService('Sessions');
    const app = ctx.GetService('App');
    const composer = ctx.GetService('Composer');
    const workspace = ctx.GetService('Workspace');
    const store = ctx.GetService('Store');
    const version = store.Memory('history', 0);
    const catalog = store.Memory('projects', 0);
    const gitVersion = store.Memory('git-status', 0);
    const homeView = store.Memory<HomeView>('home-view', 'grid');
    const projectOrder = store.Value<string[]>('project-order', []);
    const drag = store.Memory('grid-drag', { from: -1, to: -1 });
    let start: { index: number; x: number; y: number } | undefined;
    const archiveScope = store.Memory('archive-scope', '');
    const since = store.Value('notifications-since', 0);
    if (!since.Get()) since.Set(ctx.GetService('System').Now());

    function unread({ time, outcome }: Chat) {
        return outcome === 'succeeded' && !time.archived &&
            (time.idle ?? 0) > Math.max(since.Get(), time.viewed ?? 0, time.busy ?? 0);
    }
    app.RouteChanged.Connect(() => {
        if (app.Route().kind !== 'home') homeView.Set('grid');
        else refreshGit();
    });
    let visible = true;
    function refreshGit() {
        if (visible && app.Route().kind === 'home' && homeView.Get() === 'grid') {
            gitVersion.Set(gitVersion.Get() + 1);
        }
    }
    app.VisibilityChanged.Connect(shown => {
        visible = shown;
        refreshGit();
    });
    setInterval(refreshGit, 20000);
    const refresh = () => version.Set(version.Get() + 1);

    function openProject(directory: string) {
        const current = servers.Current();
        const draft = tabs.List().find(tab =>
            tab.kind === 'draft' && tab.server === current && tab.directory === directory
        );
        if (draft) tabs.Focus(draft.id);
        else tabs.Open({ directory });
    }

    let cleaning = false;
    ctx.AddCommand({
        id: 'close-empty-drafts',
        title: 'Close empty drafts',
        async run() {
            const current = servers.Current();
            if (cleaning || !current) return;
            const open = tabs.List();
            const previous = open.find(tab => tab.active);
            let closed = 0;
            cleaning = true;
            try {
                for (const tab of open) {
                    if (tab.server !== current || tab.kind !== 'draft' || tab.sessionId) continue;
                    tabs.Focus(tab.id);
                    await task.wait();
                    const active = tabs.List().find(item => item.active);
                    if (active?.id !== tab.id || servers.Current() !== current) return;
                    if (active.kind !== 'draft' || active.sessionId || app.Route().kind !== 'draft') continue;
                    if (!composer.Active() || composer.Directory() !== tab.directory || !composer.IsEmpty()) continue;
                    tabs.Close(tab.id);
                    closed++;
                }
                if (previous && tabs.List().some(tab => tab.id === previous.id)) tabs.Focus(previous.id);
                ctx.GetService('Toast').Success(`Closed ${closed} empty ${closed === 1 ? 'draft' : 'drafts'}`);
            } finally {
                cleaning = false;
            }
        }
    });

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
            return view === 'native' ? null : home(width, height);
        }
    });

    function cycleAgent() {
        const path = `/api/agent?location%5Bdirectory%5D=${server.EncodeUri(composer.Directory())}`;
        const data = server.Resource<{ data: Agent[] }>(path, catalog.Get()).json?.data ?? [];
        const agents = data.filter(agent => !agent.hidden && agent.mode !== 'subagent');
        const current = composer.Agent()?.toLowerCase();
        const index = agents.findIndex(agent => agent.id === current);
        if (agents.length) composer.SetAgent(agents[(index + 1) % agents.length].id);
        else ctx.GetService('Commands').Run('agent.cycle');
        composer.Focus();
    }

    ctx.AddCommand({
        id: 'cycle-agent', title: 'Cycle composer agent', section: 'model', bind: 'shift+tab', editable: true,
        enabled: () => composer.Focused() && !composer.Composing() && !composer.Picker(),
        run: cycleAgent
    });

    ctx.AddSlot({
        id: 'project-links',
        at: 'composer.before',
        render() {
            const directory = composer.Directory();
            if (!server.IsLocal() || !directory) return null;
            const root = projects().find(project => project.sandboxes.includes(directory))?.canonical ?? directory;
            async function openGitHub() {
                const { text } = await workspace.ReadFileAsync(`${root}/.git/config`);
                const origin = text?.split(/^\s*\[/m).find(section => /^remote\s+"origin"\]/i.test(section));
                const url = origin?.match(/^\s*url\s*=\s*"?([^"\s]+)"?/im)?.[1];
                const repo = url?.match(/^(?:(?:https?|ssh|git):\/\/(?:[^/@]+@)?github\.com\/|git@github\.com:)([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/i);
                if (!repo) {
                    ctx.GetService('Toast').Error('No GitHub origin found for this project');
                    return;
                }
                ctx.GetService('System').OpenExternal(`https://github.com/${repo[1]}`);
            }
            async function openInVSCode() {
                const route = app.Route();
                if (route.kind === 'session' && route.sessionId) {
                    const result = await app.WriteDataFileAsync('vscode.json', JSON.stringify({
                        directory, sessionId: route.sessionId
                    }));
                    if (!result.ok) ctx.GetService('Toast').Error('Could not send chat to VS Code', result.error);
                }
                const launch = await ctx.GetService('Process').RunAsync({ program: 'code', args: [directory] });
                if (!launch.ok) ctx.GetService('Toast').Error('Could not open VS Code', launch.error || launch.stderr);
            }
            return ui.row({ w: 'full', justify: 'end', gap: 4 }, [
                ui.iconButton({
                    icon: 'github', label: 'Open on GitHub', help: 'Open on GitHub', onPress: openGitHub
                }),
                ui.iconButton({
                    icon: 'vscode', label: 'Open in VS Code', help: 'Open in VS Code', onPress: openInVSCode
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

    function home(width: number, height: number) {
        const available = projects();
        const saved = projectOrder.Get();
        const order = Array<string>(6 * 5 - 1).fill('');
        (saved.length ? saved : homeFolders).forEach((folder, i) => {
            const index = saved.length === order.length ? i : (Math.floor(i / 4) + 1) * 6 + i % 4 + 1;
            if (index < order.length && homeFolders.includes(folder)) order[index] = folder;
        });
        for (const folder of homeFolders) {
            if (!order.includes(folder)) order[order.indexOf('')] = folder;
        }
        const projectsBySlot = order.map(folder => folder ? available.find(item =>
            item.canonical.endsWith(`/Documents/${folder}`)) : undefined);
        if (!projectsBySlot.some(Boolean)) return null;

        function activateSlot(index: number) {
            if (index === order.length) {
                ctx.GetService('Layout').OpenProject(server.IsLocal() ? 'local' : app.Route().server || 'local');
                return;
            }
            const project = projectsBySlot[index];
            if (project) openProject(project.canonical);
        }

        const compact = height < 660 || width < 700;
        const size = compact ? 32 : 40;
        const gap = compact ? 16 : 22;
        const square = compact ? 62 : Math.min(96, Math.floor((height - 120 - gap * 4) / 5) - 28);
        const cols = Math.max(1, Math.min(6, Math.floor((width - 32 + gap) / (square + 12 + gap))));
        const cellWidth = Math.min(square + (compact ? 32 : 16), (width - 32 + gap) / cols - gap);
        const gridWidth = cols * (cellWidth + gap) - gap;
        const rowHeight = square + 28;
        const { chats } = loadChats('archived=false', since.Get());
        const running = new Set(sessions.List().filter(session => session.busy).map(session => session.projectId));
        const counts = new Map<string, number>();
        for (const chat of chats) {
            if (unread(chat)) counts.set(chat.projectID, (counts.get(chat.projectID) ?? 0) + 1);
        }
        const tiles: UiNode[] = [];
        const { from, to } = drag.Get();
        function tile(key: string, name: string, icon: UiNode, directory?: string) {
            const index = tiles.length;
            const onPress = () => activateSlot(index);
            const count = counts.get(key) ?? 0;
            const busy = running.has(key);
            const status = directory && server.IsLocal() ? server.Resource<{ data: unknown[] }>(
                `/api/vcs/status?location%5Bdirectory%5D=${server.EncodeUri(directory)}`, gitVersion.Get()
            ) : undefined;
            const dirty = !!status?.json?.data?.length;
            const changes = dirty ? ', uncommitted changes' : '';
            const label = name + changes + (count ? `, ${count} unread` : '') + (busy ? ', running' : '');
            const help = (directory ?? name) + changes;
            const active = index === to;
            return ui.col({ key, h: rowHeight, align: 'center', gap: 8, opacity: index === from ? 0.45 : 1 }, [
                ui.col({
                    role: 'button', label, help, focusable: true, cursor: 'pointer', onPress,
                    w: square, h: square, center: true, radius: 14,
                    borderWidth: active ? 3 : 1, border: active ? '#649fff' : 'border-weak',
                    fill: directory ? 'surface-2' : undefined, hover: 'surface-3', press: 'surface-press'
                }, [
                    icon,
                    dirty && ui.col({
                        pin: { bottom: 7, right: 7 }, w: 10, h: 10, radius: 5, fill: '#f5b942'
                    }),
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
                directory && ui.row({ cursor: 'pointer', onPress }, [ui.text(name, { size: 14, truncate: true })])
            ]);
        }
        for (const [index, project] of projectsBySlot.entries()) {
            if (!project) {
                tiles.push(ui.col({ key: `empty-${index}`, h: rowHeight, align: 'center' }, [
                    ui.col({
                        w: square, h: square, radius: 14, borderWidth: index === to ? 2 : 1,
                        border: index === to ? '#649fff' : 'border-weak', opacity: from < 0 ? 0.45 : 1
                    }, [])
                ]));
                continue;
            }
            tiles.push(tile(project.id, project.name || order[index], projectIcon(project, size), project.canonical));
        }
        tiles.push(tile('open', 'Open folder', ui.icon('plus', { size: 24, color: 'text-weak' })));
        const gridHeight = Math.ceil((order.length + 1) / cols) * (rowHeight + gap) - gap;
        function onDrag({ phase, fx, fy, cancelled }: UiEvent) {
            if (cancelled) {
                start = undefined;
                drag.Set({ from: -1, to: -1 });
                return;
            }
            if (fx === undefined || fy === undefined) return;
            const x = fx * gridWidth;
            const y = fy * gridHeight;
            const col = Math.floor((x + gap / 2) / (cellWidth + gap));
            const row = Math.floor((y + gap / 2) / (rowHeight + gap));
            const index = row * cols + col;
            if (phase === 'down') {
                const inside = Math.abs(x - col * (cellWidth + gap) - cellWidth / 2) <= square / 2 &&
                    y - row * (rowHeight + gap) >= 0 && y - row * (rowHeight + gap) <= rowHeight;
                start = inside && (projectsBySlot[index] || index === order.length) ? { index, x, y } : undefined;
                return;
            }
            if (!start) return;
            const source = start.index;
            const target = index < order.length && fx > 0 && fx < 1 && fy > 0 && fy < 1 ? index : -1;
            const current = drag.Get();
            const moved = current.from === source || Math.hypot(x - start.x, y - start.y) >= 6;
            if (phase === 'move') {
                if (!moved || source === order.length) return;
                if (current.to !== target || current.from !== source) drag.Set({ from: source, to: target });
                return;
            }
            start = undefined;
            if (!moved && source === index) return activateSlot(source);
            drag.Set({ from: -1, to: -1 });
            if (source === order.length || target < 0 || source === target) return;
            [order[source], order[target]] = [order[target], order[source]];
            projectOrder.Set(order);
        }
        const area = height - 44;
        return ui.col({
            key: 'project-home', w: width, h: area, mt: 44, fill: 'bg-base', onPress: () => {}
        }, [
            ui.col({
                mt: 52, h: area - 52, align: 'center', scrollY: true,
                pt: Math.max(10, (area - 52 - gridHeight) / 2), pb: 12
            }, [
                ui.col({ w: gridWidth, h: gridHeight }, [
                    ui.row({ w: gridWidth, cols, gap }, tiles),
                    ui.col({ pin: { top: 0, left: 0 }, w: gridWidth, h: gridHeight, onDrag,
                        cursor: from < 0 ? 'grab' : 'grabbing' }, [])
                ])
            ]),
            ui.button({ pin: { top: 12, right: 16 }, text: 'Native Home', onPress: () => homeView.Set('native') })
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
        let footer: (() => UiNode) | undefined;
        let path = `/api/session?${scope}&parentID=null&order=desc&limit=200`;
        while (path) {
            const page: Resource<Page> = server.Resource<Page>(path, version.Get());
            if (page.status === 'loading') {
                footer = () => ui.shimmer('Loading chats…', { px: 8 });
                break;
            }
            if (!page.json?.data) {
                footer = () => ui.button({ text: 'Retry loading chats', onPress: refresh });
                break;
            }
            chats.push(...page.json.data);
            if (after && chats.length && chats[chats.length - 1].time.updated < after) break;
            const next = page.json.cursor.next;
            path = next ? `/api/session?cursor=${server.EncodeUri(next)}` : '';
        }
        return { chats, footer };
    }

    const updating = new Set<string>();
    async function setArchived(chat: Chat, archived: boolean) {
        const target = servers.Current();
        if (!target || updating.has(chat.id)) return;
        const id = server.EncodeUri(chat.id);
        const options = { server: target, timeout: 30 };
        async function request<T>(method: HttpMethod, path: string, body?: object) {
            const result = await server.RequestAsync<T>(method, path, body, options);
            if (!result.ok && !(method === 'DELETE' && result.status === 404)) {
                throw new Error(result.error || `HTTP ${result.status}`);
            }
            return result.json;
        }

        updating.add(chat.id);
        try {
            if (archived) {
                await request('POST', `/api/session/${id}/interrupt?resume=false`);
                await request('POST', `/api/experimental/session/${id}/wait`);
                const runningJobs = async () => {
                    const path = `/api/experimental/job?sessionID=${id}&descendants=true&status=running`;
                    const jobs = await request<{ data: { id: string }[] }>('GET', path);
                    if (!jobs?.data) throw new Error('Could not check background jobs');
                    return jobs.data;
                };
                const jobs = await runningJobs();
                for (const job of jobs) {
                    await request('POST', `/api/experimental/job/${server.EncodeUri(job.id)}/cancel?quiet=true`);
                }
                if (jobs.length && (await runningJobs()).length) throw new Error('Background jobs are still running');

                // Direct shell commands are separate from background jobs and share the project directory.
                const location = `location%5Bdirectory%5D=${server.EncodeUri(chat.location.directory)}`;
                type Shell = { id: string; status: string; metadata?: { sessionID?: string } };
                const shells = await request<{ data: Shell[] }>('GET', `/api/shell?${location}`);
                if (!shells?.data) throw new Error('Could not check shell commands');
                for (const shell of shells.data) {
                    if (shell.status !== 'running' || shell.metadata?.sessionID !== chat.id) continue;
                    await request('DELETE', `/api/shell/${server.EncodeUri(shell.id)}?${location}`);
                }
            }
            await request('PATCH', `/api/session/${id}`, { archived });
            refresh();
        } catch (error) {
            ctx.GetService('Toast').Error(archived ? 'Could not stop and archive chat' : 'Could not restore chat',
                error instanceof Error ? error.message : String(error));
        } finally {
            updating.delete(chat.id);
        }
    }

    function history(scope: string, archived: boolean, active?: string) {
        const { chats, footer } = loadChats(`${scope}&archived=${archived}`);
        const busy = new Set(sessions.List().filter((session) => session.busy).map((session) => session.id));
        if (!chats.length) return ui.col({ h: historyHeight, w: 'full' }, [
            footer?.() ?? ui.text(archived ? 'No archived chats' : 'No chats yet', { px: 8, color: 'text-weak', size: 13 })
        ]);
        const count = chats.length + Number(!!footer);
        return ui.virtualList({
            key: `${scope}:${archived}`, w: 'full', h: historyHeight, gap: 2, estimatedRowHeight: 28, count,
            version: JSON.stringify([scope, archived, version.Get(), active, chats.length, ...busy]),
            rowKey: (index) => chats[index]?.id ?? 'footer',
            renderRow(index) {
                const chat = chats[index];
                if (!chat && footer) return footer();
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
                        label: `${archived ? 'Restore' : 'Stop and archive'} ${title}`,
                        help: archived ? 'Restore chat' : 'Stop and archive chat',
                        onPress: () => setArchived(chat, !archived)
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
                            if (route.kind === 'draft' && composer.IsEmpty()) composer.Focus();
                            else tabs.Open({ directory });
                        }
                    })
                ]),
                history(scope, archived, session?.id)
            ]);
        }
    });
});
