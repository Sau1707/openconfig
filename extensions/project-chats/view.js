const host = acquireVsCodeApi()
const post = (action, payload) => host.postMessage({ action, ...payload })
const grid = document.querySelector('#grid')
const error = document.querySelector('#error')

function element(tag, text, className) {
    const node = document.createElement(tag)
    if (text) node.textContent = text
    if (className) node.className = className
    return node
}

function tileButton(tile) {
    const node = element('button')
    node.title = tile.folder
    node.onauxclick = event => {
        if (event.button === 1 && node.classList.contains('open')) post('close', { folder: tile.folder })
    }
    node.onclick = event => {
        if (event.detail) node.blur()
        post('project', { folder: tile.folder })
    }
    const icon = element('div', '', 'icon')
    if (tile.icon?.startsWith('data:image/')) {
        const image = element('img')
        image.src = tile.icon
        image.alt = ''
        image.draggable = false
        icon.append(image)
    } else icon.textContent = tile.name[0].toUpperCase()
    if (tile.dirty) {
        const dot = element('i', '', 'dirty')
        dot.title = 'Uncommitted changes'
        icon.append(dot)
    }
    if (tile.count) icon.append(element('b', String(tile.count), 'count'))
    const spinner = element('i', '', 'spinner')
    spinner.hidden = true
    icon.append(spinner)
    node.append(icon, element('span', tile.name))
    node.draggable = true
    node.ondragstart = event => event.dataTransfer.setData('text/plain', tile.folder)
    node.ondragover = event => event.preventDefault()
    node.ondrop = event => {
        event.preventDefault()
        post('move', { from: event.dataTransfer.getData('text/plain'), to: tile.folder })
    }
    return node
}

window.addEventListener('message', ({ data }) => {
    error.hidden = !data.error
    if (data.error) {
        error.querySelector('span').textContent = data.error
        return
    }
    if (data.data) {
        const add = element('button')
        add.onclick = () => post('open')
        add.append(element('div', '＋', 'icon'), element('span', 'Open folder'))
        grid.replaceChildren(...data.data.tiles.map(tileButton), add)
    }
    const busy = data.busy ?? data.data?.busy
    for (const button of grid.querySelectorAll('button[title]')) {
        if (data.open) {
            const projectOpen = data.open.includes(button.title)
            button.classList.toggle('open', projectOpen)
            button.dataset.vscodeContext = JSON.stringify({
                webviewSection: 'project', folder: button.title, projectOpen, preventDefaultContextMenuItems: true
            })
        }
        if ('active' in data) {
            if (button.title === data.active) button.setAttribute('aria-current', 'true')
            else button.removeAttribute('aria-current')
        }
        if (busy) button.querySelector('.spinner').hidden = !busy.includes(button.title)
    }
})
document.querySelector('#retry').onclick = () => post('refresh')
post('ready')
