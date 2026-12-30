const host = acquireVsCodeApi()
const post = (action, payload) => host.postMessage({ action, ...payload })
const grid = document.querySelector('#grid')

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
    if (data.tiles) {
        const add = element('button')
        add.onclick = () => post('open')
        add.append(element('div', '＋', 'icon'), element('span', 'Open folder'))
        grid.replaceChildren(...data.tiles.map(tileButton), add)
    }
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
    }
})
post('ready')
