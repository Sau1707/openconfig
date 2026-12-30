const { window, commands, workspace, env, Uri } = require('vscode')
const fs = require('node:fs')
const path = require('node:path')
const { randomBytes } = require('node:crypto')
const { registerWindows } = require('./windows')

function read(file, fallback) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (error) {
        if (error.code !== 'ENOENT') throw error
        return fallback
    }
}

function activate(context) {
    if (env.remoteName || !workspace.isTrusted) return
    const root = workspace.workspaceFile ? undefined : workspace.workspaceFolders?.[0]?.uri.fsPath
    const storage = context.globalStorageUri.fsPath
    const prefs = path.join(storage, 'projects.json')
    const cached = new Map(read(path.join(storage, 'tiles.json'), []).map(tile => [tile.folder, tile]))
    let sidebar
    const windows = registerWindows(context, root, render)

    function preferences() {
        return read(prefs, { order: context.globalState.get('order', []), hidden: [] })
    }

    function folders({ order, hidden }) {
        const all = new Set(order)
        for (const tile of cached.values()) {
            if (tile.git && fs.existsSync(path.join(tile.folder, '.git'))) all.add(tile.folder)
        }
        for (const folder of windows.folders()) all.add(folder)
        if (root) all.add(root)
        return [...all].filter(folder => !hidden.includes(folder) && fs.existsSync(folder))
    }

    function save(settings) {
        const tmp = `${prefs}.${process.pid}`
        fs.writeFileSync(tmp, JSON.stringify(settings), { mode: 0o600 })
        fs.renameSync(tmp, prefs)
        render()
    }

    function render() {
        if (!sidebar?.visible) return
        const tiles = folders(preferences()).map(folder => {
            const tile = cached.get(folder)
            return { folder, name: tile?.name || path.basename(folder) || folder, icon: tile?.icon }
        })
        sidebar.webview.postMessage({ tiles, active: window.state.focused ? root : null, open: windows.folders() })
    }

    async function handle(msg) {
        if (!sidebar?.visible) return
        if (msg.action === 'ready') return render()
        if (msg.action === 'open') {
            const selected = await window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false })
            if (!selected?.length) return
            const folder = selected[0].fsPath
            const settings = preferences()
            settings.hidden = settings.hidden.filter(item => item !== folder)
            if (!settings.order.includes(folder)) settings.order.push(folder)
            save(settings)
            if (folder !== root) return windows.launch(folder)
            return
        }
        const settings = preferences()
        const order = folders(settings)
        if (msg.action === 'move') {
            const from = order.indexOf(msg.from), to = order.indexOf(msg.to)
            if (from < 0 || to < 0) return
            order.splice(to, 0, ...order.splice(from, 1))
            return save({ ...settings, order })
        }
        const { folder } = msg
        if (!order.includes(folder)) throw Error('Project unavailable')
        switch (msg.action) {
            case 'project':
                if (folder === root) return commands.executeCommand('workbench.view.explorer')
                return windows.launch(folder)
            case 'close': return windows.close(folder)
            case 'remove':
                settings.hidden.push(folder)
                save(settings)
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
        owner.onDidDispose(() => { sidebar = undefined })
        owner.onDidChangeVisibility(render)
        view.onDidReceiveMessage(dispatch)
        view.html = fs.readFileSync(context.asAbsolutePath('view.html'), 'utf8')
            .replaceAll('$NONCE', nonce).replace('$SOURCE', view.cspSource)
            .replace('$CSS', asset('view.css')).replace('$SCRIPT', asset('view.js'))
    }

    const menu = { openProject: 'project', closeProject: 'close', removeProject: 'remove' }
    context.subscriptions.push(
        window.onDidChangeWindowState(render),
        window.registerWebviewViewProvider('projectChats.sidebar', { resolveWebviewView: attach },
            { webviewOptions: { retainContextWhenHidden: true } }),
        commands.registerCommand('projectChats.projects', () => commands.executeCommand('projectChats.sidebar.focus')),
        ...Object.entries(menu).map(([name, action]) => commands.registerCommand(`projectChats.${name}`,
            item => dispatch({ action, folder: item?.folder }))))

    if (!workspace.workspaceFile && !workspace.workspaceFolders?.length && !window.activeTextEditor && !window.terminals.length) {
        const last = windows.previous()
        if (last && !preferences().hidden.includes(last)) return windows.launch(last)
        return commands.executeCommand('projectChats.projects')
    }
}

module.exports = { activate }
