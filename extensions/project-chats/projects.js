const { window, commands, Uri } = require('vscode')
const fs = require('node:fs')
const path = require('node:path')
const { randomBytes } = require('node:crypto')
const { list, locationQuery } = require('./service')

function read(file, fallback) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (error) {
        if (error.code !== 'ENOENT') throw error
        return fallback
    }
}

/** Other windows can read this file while a project is being reordered. */
function save(file, data) {
    const tmp = `${file}.${process.pid}`
    fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 })
    fs.renameSync(tmp, file)
}

function registerProjects(context, { root, windows, since, unread, watch, github, showEditor, api }) {
    const storage = context.globalStorageUri.fsPath
    const prefs = path.join(storage, 'projects.json')
    const cache = path.join(storage, 'tiles.json')
    const preferences = () => read(prefs, { order: context.globalState.get('order', []), hidden: [] })
    const visible = () => !!sidebar?.visible
    const running = new Map()
    const dirty = new Map()
    let sidebar, timer, refreshing, reload = false, again = false
    let projects = []

    function ordered(items) {
        const { order, hidden } = preferences()
        const byPath = new Map()
        for (const item of items) {
            if (hidden.includes(item.folder) || byPath.has(item.folder)) continue
            if (!item.git && !order.includes(item.folder)) continue
            if (fs.existsSync(item.git ? path.join(item.folder, '.git') : item.folder)) byPath.set(item.folder, item)
        }
        const result = [...new Set([...order, ...byPath.keys()])].map(folder => byPath.get(folder)).filter(Boolean)
        if (result.length && !fs.existsSync(prefs)) save(prefs, { order: result.map(p => p.folder), hidden })
        return result
    }

    async function catalog() {
        const all = await api('project')
        const items = all.filter(p => p.id !== 'global').sort((a, b) => (b.time.active || 0) - (a.time.active || 0))
            .map(p => ({
                id: p.id, folder: p.canonical, git: p.vcs === 'git',
                name: p.name || path.basename(p.canonical), icon: p.icon?.override || p.icon?.url
            }))
        projects = ordered(items)
        save(cache, items)
    }

    function selection() {
        if (visible()) sidebar.webview.postMessage({ active: window.state.focused ? root : null, open: windows.folders() })
    }

    function render() {
        if (!visible()) return
        const tiles = projects.map(p => ({ ...p, dirty: dirty.get(p.folder) }))
        const active = [...running.values()]
        const busy = projects.filter(p => active.some(c => c.id === p.id || c.folder === p.folder)).map(p => p.folder)
        sidebar.webview.postMessage({ data: { tiles, busy }, active: window.state.focused ? root : null, open: windows.folders() })
    }

    async function git(folder) {
        try {
            const status = await api(`vcs/status?${locationQuery(folder)}`)
            dirty.set(folder, !!status.data.length)
        } catch (error) {
            console.warn('Git status unavailable:', folder, error.message)
        }
    }

    async function refreshGit() {
        clearTimeout(timer)
        timer = undefined
        if (!visible() || !window.state.focused) return
        const missing = projects.filter(p => p.git && !dirty.has(p.folder))
        if (!missing.length) return
        await Promise.all(missing.map(p => git(p.folder)))
        render()
    }

    function gitChanged(folder) {
        if (!folder) return
        for (const p of projects) {
            if (p.git && (p.folder === folder || folder.startsWith(p.folder + path.sep))) dirty.delete(p.folder)
        }
        if (visible() && window.state.focused && !timer) timer = setTimeout(refreshGit, 350)
    }

    /** Active chats also include archived sessions and children outside recent history. */
    async function activity() {
        const active = (await api('session/active')).data
        for (const id of running.keys()) {
            if (!active[id]) running.delete(id)
        }
        await Promise.all(Object.keys(active).map(async id => {
            if (running.has(id)) return
            try {
                const { data } = await api(`session/${encodeURIComponent(id)}`)
                running.set(id, { id: data.projectID, folder: data.location.directory })
            } catch (error) {
                if (error.status !== 404) throw error
            }
        }))
    }

    function refresh(full) {
        if (!visible() || !window.state.focused) return
        reload ||= full
        if (refreshing) {
            again = true
            return refreshing
        }
        const update = async () => {
            do {
                again = false
                const load = reload || !projects.length
                reload = false
                const [recent] = await Promise.all([list(api, 'archived=false', since), activity(), load && catalog()])
                if (!visible() || !window.state.focused) return
                const counts = recent.filter(unread)
                for (const p of projects) {
                    p.count = counts.filter(c => c.projectID === p.id || c.location.directory === p.folder).length
                }
                render()
                await refreshGit()
            } while (again)
        }
        refreshing = update().catch(error => sidebar?.webview.postMessage({ error: error.message }))
            .finally(() => { refreshing = undefined })
        return refreshing
    }

    async function handle(msg) {
        if (!visible()) return
        if (msg.action === 'ready') {
            projects = ordered(read(cache, []))
            if (projects.length) render()
            watch()
            return
        }
        if (msg.action === 'refresh') return refresh(true)
        const order = projects.map(p => p.folder)
        const settings = preferences()
        if (msg.action === 'move') {
            const from = order.indexOf(msg.from), to = order.indexOf(msg.to)
            if (from < 0 || to < 0) return
            order.splice(to, 0, ...order.splice(from, 1))
            save(prefs, { ...settings, order })
            projects = ordered(projects)
            return render()
        }
        if (msg.action === 'open') {
            const folders = await window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false })
            if (!folders?.length) return
            const folder = folders[0].fsPath
            await api(`location?${locationQuery(folder)}`)
            const latest = preferences()
            latest.hidden = latest.hidden.filter(p => p !== folder)
            if (!latest.order.includes(folder)) latest.order.push(folder)
            save(prefs, latest)
            await catalog()
            render()
            msg = { action: 'project', folder }
        }
        const { folder } = msg
        if (!projects.some(p => p.folder === folder)) throw Error('Project unavailable')
        switch (msg.action) {
            case 'project': return folder === root ? showEditor(Uri.file(folder)) : windows.launch(folder)
            case 'close': return windows.close(folder)
            case 'github': return github(folder)
            case 'remove':
                settings.hidden.push(folder)
                save(prefs, settings)
                projects = projects.filter(p => p.folder !== folder)
                render()
        }
    }

    function dispatch(msg) {
        return handle(msg).catch(error => window.showErrorMessage(error.message))
    }

    function attach(owner) {
        sidebar = owner
        const view = owner.webview
        view.options = { enableScripts: true, localResourceRoots: [context.extensionUri] }
        const nonce = randomBytes(18).toString('base64')
        const asset = name => view.asWebviewUri(Uri.joinPath(context.extensionUri, name))
        owner.onDidDispose(() => {
            sidebar = undefined
            watch()
        })
        owner.onDidChangeVisibility(watch)
        view.onDidReceiveMessage(dispatch)
        view.html = fs.readFileSync(context.asAbsolutePath('view.html'), 'utf8')
            .replaceAll('$NONCE', nonce).replace('$SOURCE', view.cspSource)
            .replace('$CSS', asset('view.css')).replace('$SCRIPT', asset('view.js'))
    }

    const menu = { openProject: 'project', closeProject: 'close', removeProject: 'remove', projectGithub: 'github' }
    context.subscriptions.push(
        window.registerWebviewViewProvider('projectChats.sidebar', { resolveWebviewView: attach },
            { webviewOptions: { retainContextWhenHidden: true } }),
        commands.registerCommand('projectChats.projects', () => commands.executeCommand('projectChats.sidebar.focus')),
        ...Object.entries(menu).map(([name, action]) => commands.registerCommand(`projectChats.${name}`,
            item => dispatch({ action, folder: item?.folder }))),
        { dispose: () => clearTimeout(timer) })
    return { visible, refresh, selection, gitChanged, hidden: folder => preferences().hidden.includes(folder) }
}

module.exports = { registerProjects }
