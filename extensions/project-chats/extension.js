const vscode = require('vscode')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { promisify } = require('node:util')
const exec = promisify(require('node:child_process').execFile)
const { service } = require('./service')
const { registerPanel } = require('./panel')
const { registerWindows } = require('./windows')
const { registerProjects } = require('./projects')
const { window, commands, workspace, Uri } = vscode

/** Keep one event stream for the focused window, only while a view needs it. */
async function activate(context) {
    if (vscode.env.remoteName || !workspace.isTrusted) return
    const store = context.globalState
    const root = workspace.workspaceFile ? undefined : workspace.workspaceFolders?.[0]?.uri.fsPath
    const since = store.get('since', Date.now())
    if (!store.get('since')) await store.update('since', since)
    const client = service(onEvent)
    const windows = registerWindows(context, root, () => projects.selection(), folder => projects.gitChanged(folder))
    const panel = registerPanel(context, {
        unread, request: client.request, watch,
        open: (action, folder) => {
            if (action === 'github') return github(folder)
            return action === 'changes' ? changes(Uri.file(folder)) : showEditor(Uri.file(folder))
        }
    })
    const projects = registerProjects(context, {
        root, windows, since, unread, watch, github, showEditor, api: client.request
    })
    let timer
    function unread(chat) {
        const t = chat.time
        return chat.outcome === 'succeeded' && !t.archived && t.idle > Math.max(since, t.viewed || 0, t.busy || 0)
    }

    function onEvent(event) {
        if (event.type === 'filesystem.changed' || event.type === 'vcs.branch.updated') {
            projects.gitChanged(event.location?.directory)
            return
        }
        if (event.type === 'project.updated') return projects.refresh(true)
        if (event.type !== 'server.connected' && !event.type.startsWith('session.')) return
        clearTimeout(timer)
        timer = setTimeout(() => {
            panel.refresh()
            projects.refresh(false)
        }, 120)
    }

    function watch() {
        clearTimeout(timer)
        projects.selection()
        const focused = window.state.focused
        client.watch(focused && (projects.visible() || panel.tree.visible))
        if (focused) {
            if (panel.tree.visible) panel.refresh()
            projects.refresh(true)
        }
    }

    context.subscriptions.push(client, { dispose: () => clearTimeout(timer) },
        commands.registerCommand('projectChats.chat', () => panel.show()),
        window.onDidChangeWindowState(watch))
    handoff(context, root, panel.show)
    watch()
    if (!workspace.workspaceFile && !workspace.workspaceFolders?.length && !window.activeTextEditor && !window.terminals.length) {
        const last = windows.previous()
        if (last && !projects.hidden(last)) return windows.launch(last)
        await commands.executeCommand('projectChats.projects')
    }
}

/** Only consume a Desktop handoff addressed to this folder. */
function handoff(context, root, show) {
    if (!root) return
    const data = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share')
    const inbox = path.join(data, 'rune-opencode.stable', 'plugin-data', 'project-chats')
    const request = path.join(inbox, 'vscode.json')
    function resume() {
        try {
            if (Date.now() - fs.statSync(request).mtimeMs > 120000) return
            const { directory, sessionId } = JSON.parse(fs.readFileSync(request, 'utf8'))
            if (directory !== root || typeof sessionId !== 'string' || !/^ses_[a-zA-Z0-9]+$/.test(sessionId)) return
            fs.unlinkSync(request)
            show(directory, sessionId).catch(error => window.showErrorMessage(error.message))
        } catch (error) {
            if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) {
                window.showErrorMessage(`Could not resume OpenCode: ${error.message}`)
            }
        }
    }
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
    const { stdout } = await exec('git', ['config', '--local', '--get', 'remote.origin.url'], { cwd: folder })
    const repo = stdout.trim().match(/^(?:(?:https?|ssh|git):\/\/(?:[^/@]+@)?github\.com\/|git@github\.com:)([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/i)
    if (!repo) throw Error('No GitHub origin found')
    await vscode.env.openExternal(Uri.parse(`https://github.com/${repo[1]}`))
}

module.exports = { activate }
