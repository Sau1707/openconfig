import Gio from 'gi://Gio'
import GLib from 'gi://GLib'
import Meta from 'gi://Meta'
import * as Main from 'resource:///org/gnome/shell/ui/main.js'
import { Workspace } from 'resource:///org/gnome/shell/ui/workspace.js'
import { Extension, InjectionManager } from 'resource:///org/gnome/shell/extensions/extension.js'

function isCode(window) {
    return window?.get_wm_class()?.toLowerCase() === 'code'
}

function project(window) {
    if (!isCode(window) || window.skip_taskbar || window.get_window_type() !== Meta.WindowType.NORMAL) return
    return window.get_title()?.replace(/^● /, '').split(/ [-—] /).at(-2)
}

export default class ProjectWindows extends Extension {
    enable() {
        this.tracked = new Map()
        this.hidden = new Set()
        this.injections = new InjectionManager()
        this.injections.overrideMethod(Workspace.prototype, '_isOverviewWindow', original => function (window) {
            if (!original.call(this, window)) return false
            if (!project(window)) return true
            const recent = global.display.get_tab_list(Meta.TabList.NORMAL, window.get_workspace())
            const current = recent.find(w => w.get_pid() === window.get_pid() && project(w))
            return !current || current === window
        })
        this.signal = Gio.DBus.session.signal_subscribe(null, 'org.openconfig.Projects', 'Switching',
            '/org/openconfig/Projects', null, Gio.DBusSignalFlags.NONE,
            (_, sender, path, iface, signal, params) => {
                if (params.get_type_string() === '(s)') this.watch(params.deepUnpack()[0])
            })
    }

    /** Only restore windows minimized by a project switch in this VS Code instance. */
    track(window) {
        if (this.tracked.has(window)) return
        const id = window.connect('unmanaging', () => {
            this.tracked.delete(window)
            this.hidden.delete(window)
            if (!window.has_focus()) return
            const previous = [...this.hidden].reverse().find(w =>
                w.minimized && w.get_pid() === window.get_pid())
            if (!previous) return
            this.hidden.delete(previous)
            Main.activateWindow(previous)
        })
        this.tracked.set(window, id)
    }

    watch(folder) {
        this.clear()
        const source = global.display.get_focus_window()
        if (!isCode(source) || !folder) return
        const pid = source.get_pid()
        let attempts = 0
        let activated = false
        this.timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 60, () => {
            const windows = global.display.get_tab_list(Meta.TabList.NORMAL, null)
            const focused = global.display.get_focus_window()
            const matches = windows.filter(w => w !== source && w.get_pid() === pid && project(w) === folder)
            const target = matches.length === 1 && matches[0]
            if (windows.includes(source) && (!focused || focused === source || isCode(focused))) {
                if (target && focused === target) {
                    this.hidden.delete(target)
                    if (source.can_minimize()) {
                        this.track(source)
                        this.track(target)
                        this.hidden.delete(source)
                        this.hidden.add(source)
                        source.minimize()
                    }
                } else if (++attempts < 80) {
                    if (target && focused === source && !activated) {
                        activated = true
                        Main.activateWindow(target)
                    }
                    return GLib.SOURCE_CONTINUE
                }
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
        this.hidden.clear()
        this.injections.clear()
        Gio.DBus.session.signal_unsubscribe(this.signal)
    }
}
