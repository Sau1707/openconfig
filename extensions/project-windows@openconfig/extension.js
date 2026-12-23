import Gio from 'gi://Gio'
import GLib from 'gi://GLib'
import Meta from 'gi://Meta'
import Shell from 'gi://Shell'
import * as Main from 'resource:///org/gnome/shell/ui/main.js'
import { WindowSwitcherPopup } from 'resource:///org/gnome/shell/ui/altTab.js'
import { Workspace } from 'resource:///org/gnome/shell/ui/workspace.js'
import { WorkspaceThumbnail } from 'resource:///org/gnome/shell/ui/workspaceThumbnail.js'
import { Extension, InjectionManager } from 'resource:///org/gnome/shell/extensions/extension.js'

function isCode(window) {
    if (!window) return false
    if (/^code(_code)?$/i.test(window.get_wm_class())) return true
    const app = Shell.WindowTracker.get_default().get_window_app(window)
    return /^code(_code)?\.desktop$/i.test(app?.get_id()) ||
        / [-—] Visual Studio Code$/.test(window.get_title())
}

function project(window) {
    if (!isCode(window) || window.skip_taskbar || window.get_window_type() !== Meta.WindowType.NORMAL) return
    return window.get_title()?.replace(/^● /, '').split(/ [-—] /).at(-2)
}

/** The overview and Alt+Tab must agree on which project represents VS Code. */
function visible(window) {
    if (!project(window)) return true
    const recent = global.display.get_tab_list(Meta.TabList.NORMAL, window.get_workspace())
    const current = recent.find(project)
    return !current || current === window
}

export default class ProjectWindows extends Extension {
    enable() {
        this.tracked = new Map()
        this.injections = new InjectionManager()
        this.injections.overrideMethod(Workspace.prototype, '_isOverviewWindow', original => function (window) {
            return original.call(this, window) && visible(window)
        })
        this.injections.overrideMethod(WorkspaceThumbnail.prototype, '_isOverviewWindow', original => function (actor) {
            return original.call(this, actor) && visible(actor.get_meta_window())
        })
        this.injections.overrideMethod(WindowSwitcherPopup.prototype, '_getWindowList', original => function () {
            return original.call(this).filter(visible)
        })
        this.signal = Gio.DBus.session.signal_subscribe(null, 'org.openconfig.Projects', 'Switching',
            '/org/openconfig/Projects', null, Gio.DBusSignalFlags.NONE,
            (_, sender, path, iface, signal, params) => {
                if (params.get_type_string() === '(s)') this.watch(params.deepUnpack()[0])
            })
    }

    /** Only restore windows minimized by a project switch in this VS Code instance. */
    track(window) {
        if (this.tracked.has(window)) {
            const signal = this.tracked.get(window)
            this.tracked.delete(window)
            this.tracked.set(window, signal)
            return
        }
        const id = window.connect('unmanaging', () => {
            this.tracked.delete(window)
            if (!window.has_focus()) return
            const previous = [...this.tracked.keys()].reverse().find(w =>
                w.minimized && w.get_pid() === window.get_pid())
            if (previous) {
                Main.wm.skipNextEffect(previous.get_compositor_private())
                Main.activateWindow(previous)
            }
        })
        this.tracked.set(window, id)
    }

    watch(folder) {
        this.clear()
        const source = global.display.get_focus_window()
        if (!isCode(source) || !folder) return
        const pid = source.get_pid()
        const matchesTarget = w => w !== source && w.get_pid() === pid && project(w) === folder
        // VS Code can restore the window before the first focus check.
        const existing = global.display.get_tab_list(Meta.TabList.NORMAL, null).filter(matchesTarget)
        if (existing.length === 1 && existing[0].minimized)
            Main.wm.skipNextEffect(existing[0].get_compositor_private())
        let attempts = 0
        let activated = false
        this.timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 60, () => {
            const windows = global.display.get_tab_list(Meta.TabList.NORMAL, null)
            const focused = global.display.get_focus_window()
            if (!windows.includes(source) || ++attempts > 80 || (focused && !isCode(focused))) {
                this.timeout = null
                return GLib.SOURCE_REMOVE
            }
            const matches = windows.filter(matchesTarget)
            if (matches.length !== 1) return GLib.SOURCE_CONTINUE
            const [target] = matches
            if (focused !== target) {
                if (focused === source && !activated) {
                    activated = true
                    Main.activateWindow(target)
                }
                return GLib.SOURCE_CONTINUE
            }
            if (source.can_minimize()) {
                this.track(source)
                this.track(target)
                source.minimize()
            }
            this.timeout = null
            return GLib.SOURCE_REMOVE
        })
    }

    clear() {
        if (this.timeout) GLib.Source.remove(this.timeout)
        this.timeout = null
    }

    disable() {
        this.clear()
        for (const [window, id] of this.tracked) window.disconnect(id)
        this.tracked.clear()
        this.injections.clear()
        Gio.DBus.session.signal_unsubscribe(this.signal)
    }
}
