const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { promisify } = require('node:util')
const exec = promisify(require('node:child_process').execFile)

const binary = path.join(os.homedir(), '.opencode/bin/opencode')
const executable = fs.existsSync(binary) ? binary : 'opencode'
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !key.startsWith('VSCODE_') && !['STY', 'ELECTRON_RUN_AS_NODE', 'WINDOW'].includes(key)))
const state = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local/state')

/** Keep local service credentials in the extension host. */
async function connect() {
    const registration = path.join(state, 'opencode/service.json')
    const read = async () => JSON.parse(await fs.promises.readFile(registration, 'utf8'))
    let service
    try {
        service = await read()
        process.kill(service.pid, 0)
    } catch {
        await exec(executable, ['api', 'get', '/api/info'], { timeout: 15000, env: environment })
        service = await read()
    }
    const { url, password } = service
    if (!/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(url) || !password) throw Error('Expected a local OpenCode service')
    const authorization = 'Basic ' + Buffer.from(`opencode:${password}`).toString('base64')
    return async function request(route, body, method = body === undefined ? 'GET' : 'POST') {
        const response = await fetch(new URL('/api/' + route, url), {
            method, redirect: 'error', signal: AbortSignal.timeout(30000),
            headers: { authorization, 'content-type': 'application/json' },
            body: JSON.stringify(body)
        })
        if (!response.ok) {
            const error = Error(`OpenCode ${method} ${route.split('?')[0]}: ${response.status}`)
            error.status = response.status
            throw error
        }
        if (method === 'GET' || route === 'session') return response.json()
        await response.body?.cancel()
    }
}

/** Follow session cursors until the requested history is covered. */
async function list(api, query, since = 0) {
    const chats = []
    let route = `session?parentID=null&order=desc&limit=200&${query}`
    while (route) {
        const page = await api(route)
        chats.push(...page.data)
        if (chats.at(-1)?.time.updated < since) break
        route = page.cursor.next && `session?cursor=${encodeURIComponent(page.cursor.next)}`
    }
    return chats
}

/** Stop the session and its outstanding jobs before archiving it. */
async function archive(api, chat, archived) {
    const id = encodeURIComponent(chat.id)
    if (archived) {
        await api(`session/${id}/interrupt?resume=false`, {})
        await api(`experimental/session/${id}/wait`, {})
        const jobs = `experimental/job?sessionID=${id}&descendants=true&status=running`
        const running = (await api(jobs)).data
        for (const job of running) await api(`experimental/job/${encodeURIComponent(job.id)}/cancel?quiet=true`, {})
        if (running.length && (await api(jobs)).data.length) throw Error('Background jobs are still running')
        const query = locationQuery(chat.location.directory)
        for (const shell of (await api(`shell?${query}`)).data) {
            if (shell.status === 'running' && shell.metadata?.sessionID === chat.id) {
                await api(`shell/${encodeURIComponent(shell.id)}?${query}`, undefined, 'DELETE')
            }
        }
    }
    await api(`session/${id}`, { archived }, 'PATCH')
}

function locationQuery(directory) {
    return new URLSearchParams({ 'location[directory]': directory }).toString()
}

module.exports = { executable, environment, connect, list, archive, locationQuery }
