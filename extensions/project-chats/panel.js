const fs = require('node:fs/promises')
const path = require('node:path')
const vscode = require('vscode')
const { connect, executable, list, archive } = require('./service')

/** VS Code can revive a terminal with a new PID and omit its original launch options. */
async function sessionId(tab) {
    const pid = await tab.processId
    if (!pid) return
    const args = await fs.readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')
    const [program, flag, id] = args.split('\0')
    if (program === executable && flag === '--session' && /^ses_[a-zA-Z0-9]+$/.test(id)) return id
}

function registerPanel(context, actions) {
    const { workspace, window, commands } = vscode
    const state = context.workspaceState
    const tabs = new Map()
    const restoring = new Map()
    const changed = new vscode.EventEmitter()
    const archived = new vscode.TreeItem('Archived sessions', vscode.TreeItemCollapsibleState.Collapsed)
    archived.id = 'archives'
    const root = workspace.workspaceFolders?.[0]?.uri.fsPath
    const saved = state.get('lastChat')
    let current = saved && saved.folder === root ? saved : { folder: root }
    let connection, timer

    async function request(...args) {
        try {
            connection ??= connect()
            return await (await connection)(...args)
        } catch (error) {
            connection = undefined
            throw error
        }
    }

    async function history(folder, archived) {
        return list(request, `directory=${encodeURIComponent(folder)}&archived=${archived}`)
    }

    function refresh() {
        tree.description = current.folder && path.basename(current.folder)
        if (tree.visible) changed.fire()
    }

    function activate(chat) {
        if (!chat) return
        current = { id: chat.id, folder: chat.location.directory }
        refresh()
        return state.update('lastChat', current)
    }

    function item(chat, busy) {
        const row = new vscode.TreeItem(chat.title || 'Untitled session')
        row.id = chat.id
        row.chat = chat
        row.contextValue = chat.time.archived ? 'archived' : 'session'
        row.iconPath = new vscode.ThemeIcon(busy ? 'loading~spin' : actions.unread(chat) ? 'circle-filled' : 'terminal')
        if (!chat.time.archived) {
            row.command = { command: 'projectChats.select', title: 'Open session', arguments: [chat] }
            if (chat.id === current.id) row.description = 'Current'
        }
        return row
    }

    const tree = window.createTreeView('projectChats.sessions', {
        treeDataProvider: {
            onDidChangeTreeData: changed.event,
            getTreeItem: row => row,
            async getChildren(parent) {
                if (!current.folder) return []
                if (parent === archived) return (await history(current.folder, true)).map(chat => item(chat))
                const [chats, active] = await Promise.all([history(current.folder, false), request('session/active')])
                return [...chats.map(chat => item(chat, active.data[chat.id])), archived]
            }
        }
    })

    function find(id) {
        return [...tabs].find(([tab, chat]) => chat.id === id && !tab.exitStatus)?.[0]
    }

    function reconnect(tab) {
        if (!root || tabs.has(tab) || restoring.has(tab) || !tab.name.startsWith(`${path.basename(root)} · `)) return
        const pending = sessionId(tab).then(async id => {
            if (!id || tab.exitStatus || tabs.has(tab)) return
            const existing = find(id)
            if (existing) {
                const duplicate = tab === window.activeTerminal ? existing : tab
                tabs.delete(duplicate)
                duplicate.dispose()
                if (duplicate === tab) return
            }
            const chat = { id, location: { directory: root } }
            tabs.set(tab, chat)
            if (tab === window.activeTerminal) await activate(chat)
        }).finally(() => restoring.delete(tab))
        restoring.set(tab, pending)
    }

    function restore() {
        window.terminals.forEach(reconnect)
        return Promise.all(restoring.values())
    }

    async function open(chat) {
        await restore()
        let tab = find(chat.id)
        if (!tab) {
            const folder = chat.location.directory
            tab = window.createTerminal({
                name: `${path.basename(folder)} · ${chat.title || 'OpenCode'}`,
                cwd: folder, shellPath: executable, shellArgs: ['--session', chat.id],
                location: vscode.TerminalLocation.Panel, isTransient: false
            })
            tabs.set(tab, chat)
        }
        tab.show()
        await activate(chat)
    }

    async function create(folder) {
        if (!folder) return commands.executeCommand('projectChats.projects')
        const { data } = await request('session', { location: { directory: folder } })
        await open(data)
    }

    async function close(chat) {
        await archive(request, chat, true)
        find(chat.id)?.dispose()
        if (current.id === chat.id) {
            current = { folder: current.folder }
            await state.update('lastChat', current)
        }
        refresh()
    }

    async function closed(tab) {
        const chat = tabs.get(tab)
        if (!chat) return
        tabs.delete(tab)
        if (tab.exitStatus?.reason !== vscode.TerminalExitReason.User || find(chat.id)) return
        try {
            await close(chat)
        } catch (error) {
            window.showErrorMessage(`Could not archive the closed OpenCode session: ${error.message}`)
        }
    }

    function watch() {
        clearInterval(timer)
        refresh()
        if (tree.visible && window.state.focused) timer = setInterval(refresh, 5000)
    }

    context.subscriptions.push(tree, changed, tree.onDidChangeVisibility(watch),
        window.onDidChangeWindowState(watch),
        { dispose: () => clearInterval(timer) },
        window.onDidOpenTerminal(reconnect), window.onDidCloseTerminal(closed),
        window.onDidChangeActiveTerminal(tab => activate(tabs.get(tab))),
        commands.registerCommand('projectChats.select', open),
        commands.registerCommand('projectChats.new', () => create(current.folder)),
        commands.registerCommand('projectChats.archive', row => close(row.chat)),
        commands.registerCommand('projectChats.restore', async row => {
            await archive(request, row.chat, false)
            await open(row.chat)
        }),
        ...['code', 'changes', 'github'].map(action => commands.registerCommand(`projectChats.${action}`, () =>
            current.folder ? actions.open(action, current.folder) : commands.executeCommand('projectChats.projects')))
    )
    window.terminals.forEach(reconnect)
    watch()

    return async function show(folder = current.folder, id) {
        if (!folder) return commands.executeCommand('projectChats.projects')
        await restore()
        const target = id || (folder === current.folder && current.id)
        if (target && find(target)) return open({ id: target, location: { directory: folder } })
        if (target) {
            const result = await request(`session/${encodeURIComponent(target)}`).catch(error => {
                if (error.status !== 404) throw error
            })
            const chat = result?.data
            if (chat?.location.directory === folder && !chat.time.archived) return open(chat)
            if (id) throw Error('This session is unavailable. Check Archived sessions in OpenCode.')
        }
        const query = `directory=${encodeURIComponent(folder)}&parentID=null&archived=false&order=desc&limit=1`
        const [chat] = (await request(`session?${query}`)).data
        if (chat) await open(chat)
        else await create(folder)
    }
}

module.exports = { registerPanel }
