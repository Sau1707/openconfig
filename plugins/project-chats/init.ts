import plugin from '@opencode/plugin';
import ui from '@opencode/ui';

type Project = {
    id: string;
    canonical: string;
    name?: string;
    icon?: { override?: string; url?: string };
    sandboxes: string[];
};
type Chat = { id: string; title?: string | null; time: { archived?: number } };
type Page = { data: Chat[]; cursor: { next?: string | null } };

export default plugin.defineWindow((ctx) => {
    const server = ctx.GetService('Server');
    const tabs = ctx.GetService('Tabs');
    const sessions = ctx.GetService('Sessions');
    const app = ctx.GetService('App');
    const store = ctx.GetService('Store');
    const version = store.Memory('history', 0);
    const catalog = store.Memory('projects', 0);
    const refresh = () => version.Set(version.Get() + 1);

    // Desktop 2.6.5: header and actions, project heading, and sidebar gutters.
    const sidebarChrome = 189 + 44 + 30;
    let historyHeight = 240;
    ctx.AddSlot({
        id: 'viewport',
        at: 'window.overlay',
        render(_view, { height }) {
            if (height) historyHeight = Math.max(30, height - sidebarChrome);
            return null;
        }
    });

    function projectDirectory() {
        const route = app.Route();
        if (route.kind === 'session') return sessions.Routed()?.directory || route.directory;
        if (route.kind === 'draft') return ctx.GetService('Composer').Directory() || route.directory;
    }

    for (const event of ['created', 'deleted', 'moved', 'renamed', 'archived', 'unarchived', 'execution.started']) {
        server.OnEvent(`session.${event}`).Connect(refresh);
    }
    server.OnEvent('project.').Connect(() => catalog.Set(catalog.Get() + 1));
    server.Connected.Connect(() => {
        catalog.Set(catalog.Get() + 1);
        refresh();
    });

    function history(scope: string, active?: string) {
        const chats: Chat[] = [];
        const known = sessions.List();
        const busy = new Set(known.filter((session) => session.busy).map((session) => session.id));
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
            const next = page.json.cursor.next;
            path = next ? `/api/session?cursor=${server.EncodeUri(next)}` : '';
        }
        if (!chats.length) return ui.col({ h: historyHeight, w: 'full' }, [
            footer ?? ui.text('No chats yet', { px: 8, color: 'text-weak', size: 13 })
        ]);
        const count = chats.length + Number(!!footer);
        return ui.virtualList({
            key: scope, w: 'full', h: historyHeight, gap: 2, estimatedRowHeight: 28, count,
            version: JSON.stringify([scope, version.Get(), active, chats.length, ...busy]),
            rowKey: (index) => chats[index]?.id ?? 'footer',
            renderRow(index) {
                const chat = chats[index];
                if (!chat && footer) return footer;
                const title = chat.title || 'Untitled chat';
                return ui.row({
                    key: chat.id, w: 'full', h: 28, px: 8, gap: 6, align: 'center', radius: 6,
                    role: 'button', label: title, help: title, focusable: true,
                    fill: active === chat.id ? 'surface-selected' : undefined, hover: 'surface-hover',
                    onPress: () => tabs.Open({ sessionId: chat.id })
                }, [
                    ui.text(title, { grow: 1, minW: 0, truncate: true, size: 13 }),
                    !!chat.time.archived && ui.text('Archived', { size: 11, color: 'text-weak' }),
                    busy.has(chat.id) && ui.loader({ size: 14, label: 'Running' })
                ]);
            }
        });
    }

    ctx.AddSlot({
        id: 'history',
        at: 'sidebar.section',
        render() {
            const directory = projectDirectory();
            if (!directory) return null;
            const session = app.Route().kind === 'session' ? sessions.Routed() : null;
            const projects = server.Resource<Project[]>('/api/project', catalog.Get()).json ?? [];
            const project = projects.find((item) => item.id === session?.projectId)
                ?? projects.find((item) => item.canonical === directory || item.sandboxes.includes(directory));
            const id = session?.projectId || project?.id;
            const scope = id && id !== 'global'
                ? `project=${server.EncodeUri(id)}`
                : `directory=${server.EncodeUri(directory)}`;
            const name = project?.name || (project?.canonical || directory).split('/').pop() || directory;
            const icon = project?.icon?.override || project?.icon?.url;
            return ui.col({ w: 'full', gap: 4, py: 6 }, [
                ui.row({ w: 'full', pl: 8, gap: 6, align: 'center' }, [
                    icon ? ui.image({ src: icon, w: 16, h: 16 }, ui.icon('folder')) : ui.icon('folder'),
                    ui.text(name, { size: 13, weight: 'semibold', grow: 1, truncate: true, help: directory }),
                    ui.iconButton({ icon: 'plus', label: `New chat in ${name}`, onPress: () => tabs.Open({ directory }) })
                ]),
                history(scope, session?.id)
            ]);
        }
    });
});
