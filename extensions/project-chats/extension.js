const vscode = require('vscode')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { randomBytes } = require('node:crypto')
const { connect, list, locationQuery } = require('./service')
const { registerPanel } = require('./panel')
const { registerShell } = require('./shell')

const favorites = ['longlink', 'linklong', 'videos', 'core', 'openconfig', 'ezstorage', 'ch', 'swisstenders', 'swissarch', 'swissimmo']
const { window, commands, workspace, Uri } = vscode

/** Keep one project dashboard per local window. */
async function activate(context) {
    if (vscode.env.remoteName || !workspace.isTrusted) return
    const store = context.globalState
    const root = !workspace.workspaceFile && workspace.workspaceFolders?.[0]?.uri.fsPath
    const since = store.get('since', Date.now())
    if (!store.get('since')) await store.update('since', since)
    let sidebar, timer, api, cached
    let projects = []
    let queue = Promise.resolve()
    registerShell(context, root)

    const terminal = registerPanel(context, {
        unread,
        open: (action, folder, id) => action === 'github' ? github(folder) : code(folder, id, action === 'changes')
    })

    const data = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share')
    const inbox = path.join(data, 'rune-opencode.stable', 'plugin-data', 'project-chats')
    const request = path.join(inbox, 'vscode.json')

    function resume() {
        try {
            if (Date.now() - fs.statSync(request).mtimeMs > 120000) return
            const { directory, sessionId } = JSON.parse(fs.readFileSync(request, 'utf8'))
            if (directory !== root || typeof sessionId !== 'string' || !/^ses_[a-zA-Z0-9]+$/.test(sessionId)) return
            fs.unlinkSync(request)
            terminal(directory, sessionId).catch(error => window.showErrorMessage(error.message))
        } catch (error) {
            if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) {
                window.showErrorMessage(`Could not resume OpenCode: ${error.message}`)
            }
        }
    }

    async function code(folder, id, diff) {
        const state = { folder, id, diff }
        if (folder === root) return reveal(state)
        if (!(await fs.promises.stat(folder)).isDirectory()) throw Error('Project folder unavailable')
        await store.update(`open:${folder}`, { ...state, time: Date.now() })
        try {
            await commands.executeCommand('vscode.openFolder', Uri.file(folder), { forceReuseWindow: true })
        } catch (error) {
            await store.update(`open:${folder}`, undefined)
            throw error
        }
    }

    async function reveal(state) {
        const uri = Uri.file(state.folder)
        await Promise.all([state.diff ? changes(uri) : showEditor(uri), terminal(state.folder, state.id)])
    }

    async function showEditor(root) {
        const tabs = window.tabGroups.all.flatMap(group => group.tabs)
        const matches = tabs.filter(tab => tab.input instanceof vscode.TabInputText &&
            workspace.getWorkspaceFolder(tab.input.uri)?.uri.fsPath === root.fsPath)
        const tab = matches.find(item => item.isActive) || matches[0]
        let file = tab?.input.uri
        if (!file) {
            const entries = await workspace.fs.readDirectory(root)
            const readme = entries.find(([name, type]) => type === vscode.FileType.File && /^readme(?:\.md|\.txt|\.rst)?$/i.test(name))
            if (readme) file = Uri.joinPath(root, readme[0])
        }
        if (file) await window.showTextDocument(file, { viewColumn: tab?.group.viewColumn, preview: false })
        await commands.executeCommand('workbench.view.explorer')
        await commands.executeCommand('revealInExplorer', file || root)
    }

    async function changes(uri) {
        await commands.executeCommand('workbench.view.scm')
        const git = await vscode.extensions.getExtension('vscode.git')?.activate()
        if (!git?.enabled) return
        const repo = await git.getAPI(1).openRepository(uri)
        if (!repo) return
        await repo.status()
        if (repo.state.workingTreeChanges.length) await commands.executeCommand('git.viewChanges', uri)
        else if (repo.state.indexChanges.length) await commands.executeCommand('git.viewStagedChanges', uri)
        else if (repo.state.untrackedChanges.length) await commands.executeCommand('git.viewUntrackedChanges', uri)
    }

    async function github(folder) {
        const { stdout } = await require('node:util').promisify(require('node:child_process').execFile)(
            'git', ['config', '--local', '--get', 'remote.origin.url'], { cwd: folder }
        )
        const repo = stdout.trim().match(/^(?:(?:https?|ssh|git):\/\/(?:[^/@]+@)?github\.com\/|git@github\.com:)([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/i)
        if (!repo) throw Error('No GitHub origin found')
        await vscode.env.openExternal(Uri.parse(`https://github.com/${repo[1]}`))
    }

    async function catalog() {
        const all = await api('project')
        const byPath = new Map()
        const defaults = favorites.map(name => path.join(os.homedir(), 'Documents', name))
        const order = store.get('order', defaults)
        for (const entry of all.sort((a, b) => (b.time.active || 0) - (a.time.active || 0))) {
            if (entry.canonical === path.join(os.homedir(), 'Documents/Lands/sia')) continue
            if (!entry.vcs && !order.includes(entry.canonical)) continue
            const localPath = entry.vcs === 'git' ? path.join(entry.canonical, '.git') : entry.canonical
            if (!defaults.includes(entry.canonical) && !fs.existsSync(localPath)) continue
            if (!byPath.has(entry.canonical) && entry.id !== 'global') byPath.set(entry.canonical, entry)
        }
        projects = [...new Set([...order, ...byPath.keys()])].map(folder => byPath.get(folder)).filter(Boolean)
    }

    function unread(chat) {
        const t = chat.time
        return chat.outcome === 'succeeded' && !t.archived && t.idle > Math.max(since, t.viewed || 0, t.busy || 0)
    }

    async function dashboard(active) {
        const [recent] = await Promise.all([list(api, 'archived=false', since), catalog()])
        const tiles = await Promise.all(projects.map(async item => {
            const folder = item.canonical
            const sessions = recent.filter(chat => chat.projectID === item.id || chat.location.directory === folder)
            const git = await api(`vcs/status?${locationQuery(folder)}`).catch(() => undefined)
            return {
                folder, name: item.name || path.basename(folder), icon: item.icon?.override || item.icon?.url,
                dirty: !!git?.data.length, busy: sessions.some(chat => active[chat.id]),
                count: sessions.filter(unread).length
            }
        }))
        return { tiles }
    }

    async function handle(msg) {
        switch (msg.action) {
            case 'project':
                if (!projects.some(p => p.canonical === msg.folder)) throw Error('Project unavailable')
                await code(msg.folder)
                break
            case 'move': {
                const order = projects.map(p => p.canonical)
                const from = order.indexOf(msg.from), to = order.indexOf(msg.to)
                if (from >= 0 && to >= 0) {
                    order.splice(to, 0, ...order.splice(from, 1))
                    await store.update('order', order)
                }
                break
            }
            case 'open': {
                const folders = await window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false })
                if (folders?.length) {
                    const folder = folders[0].fsPath
                    await api(`location?${locationQuery(folder)}`)
                    if (!projects.some(p => p.canonical === folder)) {
                        await store.update('order', [...projects.map(p => p.canonical), folder])
                    }
                    await catalog()
                    await handle({ action: 'project', folder })
                }
                break
            }
        }
    }

    function dispatch(msg = {}) {
        if (msg.action === 'ready' && cached) sidebar?.webview.postMessage({ data: cached })
        if (msg.action === 'project' && sidebar?.visible) {
            return handle(msg).catch(error => window.showErrorMessage(error.message))
        }
        queue = queue.then(async () => {
            if (!sidebar?.visible) return
            clearTimeout(timer)
            try {
                api ??= await connect()
                await handle(msg)
                if (!sidebar?.visible) return
                const active = (await api('session/active')).data
                cached = await dashboard(active)
                if (!sidebar?.visible) return
                sidebar.webview.postMessage({ data: cached })
                timer = setTimeout(dispatch, 15000)
            } catch (error) {
                api = undefined
                if (sidebar?.visible) sidebar.webview.postMessage({ error: error.message })
                else window.showErrorMessage(error.message)
            }
        })
    }

    function show() {
        return commands.executeCommand('projectChats.sidebar.focus')
    }

    function attach(owner) {
        sidebar = owner
        const view = owner.webview
        const root = context.extensionUri
        view.options = { enableScripts: true, localResourceRoots: [root] }
        const nonce = randomBytes(18).toString('base64')
        const asset = name => view.asWebviewUri(Uri.joinPath(root, name))
        owner.onDidDispose(() => {
            sidebar = undefined
            clearTimeout(timer)
        })
        owner.onDidChangeVisibility(() => { if (owner.visible) dispatch() })
        view.onDidReceiveMessage(dispatch)
        view.html = fs.readFileSync(context.asAbsolutePath('view.html'), 'utf8')
            .replaceAll('$NONCE', nonce).replace('$SOURCE', view.cspSource)
            .replace('$CSS', asset('view.css')).replace('$SCRIPT', asset('view.js'))
    }

    context.subscriptions.push(
        window.registerWebviewViewProvider('projectChats.sidebar', { resolveWebviewView: attach },
            { webviewOptions: { retainContextWhenHidden: true } }),
        commands.registerCommand('projectChats.projects', show),
        commands.registerCommand('projectChats.chat', () => terminal()),
        { dispose: () => clearTimeout(timer) })
    try {
        fs.mkdirSync(inbox, { recursive: true, mode: 0o700 })
        const watcher = fs.watch(inbox, (_, name) => {
            if (name === 'vscode.json') resume()
        })
        context.subscriptions.push({ dispose: () => watcher.close() })
        resume()
    } catch (error) {
        window.showErrorMessage(`Could not watch for OpenCode chats: ${error.message}`)
    }
    const pending = root && store.get(`open:${root}`)
    if (pending) {
        await Promise.all([
            store.update(`open:${root}`, undefined),
            Date.now() - pending.time < 120000 && reveal(pending)
        ])
    } else if (!workspace.workspaceFolders?.length && !window.activeTextEditor) show()
}

module.exports = { activate }
