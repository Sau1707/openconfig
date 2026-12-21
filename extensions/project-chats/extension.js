const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');

/** @param {import('vscode').ExtensionContext} context */
function activate(context) {
    if (vscode.env.remoteName || !vscode.workspace.workspaceFolders) return;

    const data = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
    const folder = path.join(data, 'rune-opencode.stable', 'plugin-data', 'project-chats');
    const filename = vscode.env.appName === 'RSCode' ? 'rscode.json' : 'vscode.json';
    const request = path.join(folder, filename);
    const terminals = new Map();

    /** Consume only recent requests addressed to this window. */
    function resume() {
        try {
            if (Date.now() - fs.statSync(request).mtimeMs > 120000) return;
            const { directory, sessionId } = JSON.parse(fs.readFileSync(request, 'utf8'));
            if (typeof sessionId !== 'string' || !/^ses_[a-zA-Z0-9]+$/.test(sessionId)) return;
            const workspace = vscode.workspace.workspaceFolders?.find(
                ({ uri }) => uri.scheme === 'file' && uri.fsPath === directory
            );
            if (!workspace) return;
            fs.unlinkSync(request);

            let terminal = terminals.get(sessionId);
            if (!terminal || terminal.exitStatus) {
                terminal = vscode.window.createTerminal({
                    name: 'OpenCode',
                    cwd: workspace.uri,
                    shellPath: path.join(os.homedir(), '.opencode', 'bin', 'opencode'),
                    shellArgs: ['--session', sessionId]
                });
                terminals.set(sessionId, terminal);
            }
            terminal.show();
        } catch (error) {
            if (error.code !== 'ENOENT') vscode.window.showErrorMessage(`Could not resume OpenCode: ${error.message}`);
        }
    }

    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const watcher = fs.watch(folder, (_, name) => {
        if (name === filename) resume();
    });
    context.subscriptions.push({ dispose: () => watcher.close() });
    resume();
}

module.exports = { activate };
