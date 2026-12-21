const fs = require('node:fs/promises')
const path = require('node:path')
const vscode = require('vscode')
const { connect, executable, list, archive } = require('./service')

/** A reconnected Linux terminal keeps its process, but can lose its launch options. */
async function processKey(tab) {
    const pid = await tab.processId
    if (!pid) return
    try {
        const stat = await fs.readFile(`/proc/${pid}/stat`, 'utf8')
        const started = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]
        return `terminal:${pid}:${started}`
    } catch {
        return undefined
    }
}

function registerPanel(context, actions) {
    const { workspace, window, commands } = vscode
    const state = context.workspaceState
    const tabs = new Map()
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

    function track(tab, chat) {
        tabs.set(tab, chat)
        processKey(tab).then(key => {
            if (key && tabs.has(tab)) {
                chat.key = key
                return state.update(key, { id: chat.id, location: { directory: chat.location.directory } })
            }
        })
    }

    /** VS Code can relaunch a terminal with a new PID when returning to a folder. */
    async function revived(tab) {
        if (!root || !tab.name.startsWith(`${path.basename(root)} · `)) return
        const pid = await tab.processId
        const args = await fs.readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')
        const [, flag, id] = args.split('\0')
        if (flag !== '--session' || !id) return
        return state.keys().find(key => key.startsWith('terminal:') && state.get(key)?.id === id)
    }

    async function reconnect(tab) {
        if (tabs.has(tab)) return
        const key = await processKey(tab)
        if (!key || tabs.has(tab)) return
        const previous = state.get(key) ? key : await revived(tab)
        const chat = previous && state.get(previous)
        if (!chat || chat.location.directory !== root || tab.exitStatus || tabs.has(tab)) return
        tabs.set(tab, { ...chat, key })
        if (previous !== key) {
            await state.update(key, chat)
            await state.update(previous, undefined)
        }
        if (tab === window.activeTerminal) await activate(chat)
    }

    function find(id) {
        return [...tabs].find(([tab, chat]) => chat.id === id && !tab.exitStatus)?.[0]
    }

    async function open(chat) {
        let tab = find(chat.id)
        if (!tab) {
            const folder = chat.location.directory
            tab = window.createTerminal({
                name: `${path.basename(folder)} · ${chat.title || 'OpenCode'}`,
                cwd: folder, shellPath: executable, shellArgs: ['--session', chat.id],
                location: vscode.TerminalLocation.Panel, isTransient: false
            })
            track(tab, chat)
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
        if (tab.exitStatus?.reason === vscode.TerminalExitReason.Shutdown) return
        if (chat.key) await state.update(chat.key, undefined)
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
        if (tree.visible) timer = setInterval(refresh, 5000)
    }

    context.subscriptions.push(tree, changed, tree.onDidChangeVisibility(watch),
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
            current.folder ? actions.open(action, current.folder, current.id) : commands.executeCommand('projectChats.projects')))
    )
    const restored = Promise.all(window.terminals.map(reconnect))
    watch()

    return async function show(folder = current.folder, id) {
        if (!folder) return commands.executeCommand('projectChats.projects')
        await restored
        const target = id || (folder === current.folder && current.id)
        const chats = await history(folder, false)
        const chat = chats.find(c => c.id === target) || chats.find(c => find(c.id)) || chats[0]
        if (id && chat?.id !== id) throw Error('This session is unavailable. Check Archived sessions in OpenCode.')
        if (chat) await open(chat)
        else await create(folder)
    }
}

module.exports = { registerPanel }
