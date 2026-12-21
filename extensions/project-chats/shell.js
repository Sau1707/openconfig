const vscode = require('vscode')
const fs = require('node:fs')
const { promisify } = require('node:util')
const exec = promisify(require('node:child_process').execFile)
const screen = '/usr/bin/screen'

/** Preserve trash-button cleanup for Project Shell tabs created before 0.8.2. */
function trackLegacyShells(context, root) {
    const { window, TerminalExitReason } = vscode
    const state = context.workspaceState
    if (!root || !state.keys().some(key => key.startsWith('oc-'))) return
    const linked = new Map()

    async function remember(tab) {
        const options = tab.creationOptions
        let name
        if (options.shellPath === screen) name = options.shellArgs?.at(-1)
        else {
            // Revived terminals report the default shell instead of the original command.
            const pid = await tab.processId
            if (!pid) return
            const args = await fs.promises.readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')
            if (!args.startsWith(`${screen}\0`)) return
            name = args.split('\0').at(-2)
        }
        if (/^oc-[a-f0-9-]{36}$/.test(name) && state.get(name) === root && !tab.exitStatus) {
            linked.set(tab, name)
        }
    }

    async function closed(tab) {
        const name = linked.get(tab)
        if (!name) return
        linked.delete(tab)
        const reason = tab.exitStatus?.reason
        if (reason !== TerminalExitReason.User && reason !== TerminalExitReason.Process) return
        if (reason === TerminalExitReason.User) {
            try {
                await exec(screen, ['-S', name, '-X', 'quit'])
            } catch {
                window.showWarningMessage(`Could not stop Project Shell ${name}. Check screen -ls.`)
                return
            }
        }
        await state.update(name, undefined)
    }

    context.subscriptions.push(
        window.onDidOpenTerminal(remember),
        window.onDidCloseTerminal(closed)
    )
    window.terminals.forEach(remember)
}

module.exports = { trackLegacyShells }
