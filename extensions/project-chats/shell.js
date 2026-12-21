const vscode = require('vscode')
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const { promisify } = require('node:util')
const exec = promisify(require('node:child_process').execFile)
const { environment } = require('./service')
const screen = '/usr/bin/screen'

/** A separate Screen server keeps the shell out of VS Code's terminal process tree. */
function registerShell(context, root) {
    const { window, TerminalProfile, TerminalExitReason } = vscode
    const state = context.workspaceState
    const linked = new Map()

    async function provideTerminalProfile() {
        if (!root || !fs.existsSync(screen)) return new TerminalProfile({ shellPath: process.env.SHELL || '/bin/bash' })
        const name = `oc-${randomUUID()}`
        await exec(screen, ['-U', '-e', '^]]', '-dmS', name, process.env.SHELL || '/bin/bash'], { cwd: root, env: environment })
        await state.update(name, root)
        return new TerminalProfile({
            name: 'Project Shell', cwd: root, shellPath: screen, shellArgs: ['-U', '-d', '-r', name],
            isTransient: false
        })
    }

    async function remember(tab) {
        const options = tab.creationOptions
        let name
        if (options.shellPath === screen) name = options.shellArgs?.at(-1)
        else if (root && state.keys().some(key => key.startsWith('oc-'))) {
            // Revived terminals report the default shell instead of the original command.
            const pid = await tab.processId
            if (!pid) return
            const args = await fs.promises.readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')
            if (!args.startsWith(`${screen}\0`)) return
            name = args.split('\0').at(-2)
        }
        if (root && /^oc-[a-f0-9-]{36}$/.test(name) && state.get(name) === root && !tab.exitStatus) {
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
        window.registerTerminalProfileProvider('projectChats.shell', { provideTerminalProfile }),
        window.onDidOpenTerminal(remember),
        window.onDidCloseTerminal(closed)
    )
    window.terminals.forEach(remember)
}

module.exports = { registerShell }
