const fs = require('node:fs')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { window, workspace, commands, Uri } = require('vscode')

/** Match the process start time as well as the PID after a crash or reboot. */
function started(pid) {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]
}

function registerWindows(context, root, changed, gitChanged) {
    const storage = context.globalStorageUri.fsPath
    const directory = path.join(storage, 'windows')
    const last = path.join(storage, 'last')
    const pending = new Map()
    const open = new Map()
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
    const id = root && process.platform === 'linux' && `${process.pid}-${started(process.pid)}`
    if (id) {
        const file = path.join(directory, id)
        fs.writeFileSync(`${file}.tmp`, root, { mode: 0o600 })
        fs.renameSync(`${file}.tmp`, file)
    }

    function scan() {
        open.clear()
        for (const name of fs.readdirSync(directory)) {
            if (!/^\d+-\d+$/.test(name)) continue
            const [pid, time] = name.split('-')
            const file = path.join(directory, name)
            try {
                if (started(pid) === time) {
                    const folder = fs.readFileSync(file, 'utf8')
                    open.set(folder, name)
                    pending.delete(folder)
                    continue
                }
            } catch (error) {
                if (error.code !== 'ENOENT') continue
            }
            fs.rmSync(file, { force: true })
        }
    }

    const closeFile = id && path.join(directory, `${id}.close`)
    function update(event, name) {
        if (closeFile && (!name || name === `${id}.close`) && fs.existsSync(closeFile)) {
            fs.unlinkSync(closeFile)
            commands.executeCommand('workbench.action.closeWindow')
        } else if (event === 'change' && name) {
            const folder = [...open].find(([, key]) => key === name)?.[0]
            if (folder) gitChanged(folder)
        } else if (!name || /^\d+-\d+$/.test(name)) {
            scan()
            changed()
        }
    }
    let watcher
    try {
        watcher = fs.watch(directory, update)
    } catch (error) {
        if (!['EMFILE', 'ENOSPC'].includes(error.code)) throw error
        // Directory changes still arrive when the desktop runs out of inotify instances.
        const fallback = () => update()
        fs.watchFile(directory, { interval: 1500 }, fallback)
        watcher = { close: () => fs.unwatchFile(directory, fallback) }
    }
    scan()

    // A string glob reuses VS Code's workspace watcher. External recursive globs exhaust inotify.
    let changeTimer
    if (id) {
        const files = workspace.createFileSystemWatcher('**/*')
        const notify = uri => {
            const relative = path.relative(root, uri.fsPath)
            if (changeTimer || /^(?:\.git\/(?!HEAD$|index$)|node_modules\/)/.test(relative)) return
            changeTimer = setTimeout(() => {
                changeTimer = undefined
                const now = new Date()
                fs.utimesSync(path.join(directory, id), now, now)
            }, 250)
        }
        context.subscriptions.push(files, files.onDidChange(notify), files.onDidCreate(notify), files.onDidDelete(notify))
    }

    function remember() {
        if (root && window.state.focused) fs.writeFileSync(last, root, { mode: 0o600 })
    }
    remember()
    context.subscriptions.push(window.onDidChangeWindowState(remember), { dispose() {
        watcher.close()
        clearTimeout(changeTimer)
        if (id) {
            fs.rmSync(path.join(directory, id), { force: true })
            fs.rmSync(closeFile, { force: true })
        }
    } })

    async function launch(folder) {
        if (pending.get(folder) > Date.now()) return
        pending.set(folder, Date.now() + (open.has(folder) ? 500 : 10000))
        try {
            if (!(await fs.promises.stat(folder)).isDirectory()) throw Error('Project folder unavailable')
            if (root && window.state.focused && process.env.XDG_CURRENT_DESKTOP?.includes('GNOME')) {
                await new Promise(resolve => execFile('gdbus', [
                    'emit', '--session', '--object-path', '/org/openconfig/Projects',
                    '--signal', 'org.openconfig.Projects.Switching', JSON.stringify(path.basename(folder))
                ], { timeout: 500 }, resolve))
            }
            const occupied = workspace.workspaceFile || workspace.workspaceFolders?.length || window.activeTextEditor || window.terminals.length
            await commands.executeCommand('vscode.openFolder', Uri.file(folder),
                occupied ? { forceNewWindow: true } : { forceReuseWindow: true })
        } catch (error) {
            pending.delete(folder)
            throw error
        }
    }

    function close(folder) {
        const target = open.get(folder)
        if (!target) return
        if (target === id) return commands.executeCommand('workbench.action.closeWindow')
        fs.writeFileSync(path.join(directory, `${target}.close`), '')
    }

    function previous() {
        if (open.size || !fs.existsSync(last)) return
        const folder = fs.readFileSync(last, 'utf8')
        if (fs.existsSync(folder)) return folder
    }

    return { launch, close, previous, folders: () => [...open.keys()] }
}

module.exports = { registerWindows }
