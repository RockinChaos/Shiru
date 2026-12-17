import { join } from 'node:path'
import process from 'node:process'

import { youtubeServer } from './youtube.js'

import { BrowserWindow, MessageChannelMain, Notification, Tray, Menu, nativeImage, app, dialog, ipcMain, powerMonitor, shell, session } from 'electron'
import electronShutdownHandler from '@paymoapp/electron-shutdown-handler'

import { development, windowBounds, timeouts, getImage, getWindowState, saveWindowState, getDefaultBounds, toXmlString } from './util.js'
import Debug from './debugger.js'
import Discord from './discord.js'
import Protocol from './protocol.js'
import Updater from './updater.js'
import Dialog from './dialog.js'

export default class App {
  icon = nativeImage.createFromPath(join(__dirname, process.platform === 'win32' ? '/icon_filled.ico' : '/icon_filled.png'))
  trayIcon = process.platform === 'darwin' ? nativeImage.createFromPath(join(__dirname, '/trayMacOSTemplate.png')) : this.icon
  trayNotifyIcon = nativeImage.createFromPath(join(__dirname, process.platform === 'darwin' ? '/trayNotifyMacOSTemplate.png' : process.platform === 'win32' ? '/icon_filled_notify.ico' : '/icon_filled_notify.png'))

  stateTimeout = null

  torrentLoad = null
  torrentAlive = false
  webtorrentWindow = this.makeWebTorrentWindow()

  isMinimized = false
  isFullScreen = false
  windowState = getWindowState()
  mainWindow = new BrowserWindow({
    ...this.windowState.bounds,
    minWidth: windowBounds.minWidth,
    minHeight: windowBounds.minHeight,
    frame: process.platform === 'darwin',
    titleBarStyle: 'hidden',
    ...(process.platform !== 'darwin' ? { titleBarOverlay: {
        color: 'rgba(47, 50, 65, 0)',
        symbolColor: '#eee',
        height: 28
      } } : {}),
    backgroundColor: '#17191c',
    autoHideMenuBar: true,
    webPreferences: {
      webSecurity: !development,
      allowRunningInsecureContent: false,
      enableBlinkFeatures: 'FontAccess, AudioVideoTracks',
      backgroundThrottling: false,
      preload: join(__dirname, '/preload.js')
    },
    icon: this.icon,
    show: false
  })

  discord = new Discord(this.mainWindow)
  protocol = new Protocol(this.mainWindow)
  updater = new Updater(this.mainWindow, () => this.webtorrentWindow)
  debug = new Debug()
  dialog = new Dialog(this.debug)
  tray = new Tray(this.trayIcon)
  close = false
  ready = false
  notifications = {}

  constructor() {
    this.mainWindow.setMenuBarVisibility(false)
    this.mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    if (development) this.mainWindow.once('ready-to-show', () => this.showAndFocus(true))
    else ipcMain.on('common:windowReady', () => this.showAndFocus(true)) // HACK: Prevents the window from being shown while it's still loading. This is nice for production as the window can't be moved without the elements being rendered.
    ipcMain.handle('common:isWindowVisible', () => this.mainWindow.isVisible())
    ipcMain.on('electron:openTorrentDevTools', () => this.webtorrentWindow.webContents.openDevTools({ mode: 'detach' }))
    ipcMain.on('electron:openDevTools', ({ sender }) => sender.openDevTools({ mode: 'detach' }))
    ipcMain.on('electron:showTextContextMenu', ({ sender }, { editable, textField, hasSelection, canUndo, canRedo }) => {
      Menu.buildFromTemplate(editable ? [
        { role: 'undo', enabled: canUndo },
        { role: 'redo', enabled: canRedo },
        { type: 'separator' },
        { role: 'cut', enabled: hasSelection },
        { role: 'copy', enabled: hasSelection },
        { role: 'paste' },
        { role: 'delete', enabled: hasSelection },
        { type: 'separator' },
        { role: 'selectAll' }
      ] : [
        { role: 'copy', enabled: hasSelection },
        textField ? { role: 'selectAll' } : { label: 'Select All', click: () => sender.send('electron:onSelectContextText') }
      ]).popup({ window: this.mainWindow })
    })
    ipcMain.on('electron:hideWindow', () => this.mainWindow.hide())
    ipcMain.on('electron:showAndFocus', () => this.showAndFocus())
    ipcMain.on('minimize', () => this.mainWindow?.minimize())
    ipcMain.on('maximize', () => this.mainWindow?.isMaximized() ? this.mainWindow.unmaximize() : this.mainWindow.maximize())
    ipcMain.on('torrent:restart', () => this.setWebTorrentWindow(true))
    this.mainWindow.on('maximize', () => {
      saveWindowState(this.mainWindow)
      this.mainWindow.webContents.send('isMaximized', true)
    })
    this.mainWindow.on('unmaximize', () => {
      saveWindowState(this.mainWindow)
      this.mainWindow.webContents.send('isMaximized', false)
    })
    const minimize = (isMinimized) => {
      this.isMinimized = isMinimized
      this.mainWindow.webContents.send('electron:onMinimize', !isMinimized)
    }
    ipcMain.handle('electron:isMinimized', () => this.isMinimized)
    this.mainWindow.on('minimize', () => minimize(true))
    this.mainWindow.on('hide', () => minimize(true))
    this.mainWindow.on('restore', () => minimize(false))
    this.mainWindow.on('show', () => minimize(false))
    const debounceState = () => {
      clearTimeout(this.stateTimeout)
      this.stateTimeout = setTimeout(() => saveWindowState(this.mainWindow), 150)
      this.stateTimeout.unref?.()
    }
    this.mainWindow.on('resize', debounceState)
    this.mainWindow.on('move', debounceState)
    const fullScreen = (isFullScreen) => {
      this.isFullScreen = isFullScreen
      this.mainWindow.webContents.send('electron:onFullScreen', isFullScreen)
    }
    ipcMain.handle('electron:isFullScreen', () => this.isFullScreen)
    this.mainWindow.on('enter-full-screen', () => {
      fullScreen(true)
      debounceState()
    })
    this.mainWindow.on('leave-full-screen', () => {
      fullScreen(false)
      debounceState()
    })

    this.setWebTorrentWindow()

    this.mainWindow.on('closed', () => this.destroy())
    ipcMain.once('electron:Exit', () => this.destroy())
    this.mainWindow.on('close', (event) => {
      if (!this.exit) {
        event.preventDefault()
        this.showAndFocus()
        this.mainWindow.webContents.send('electron:onExitIntent')
      }
    })

    app.on('before-quit', e => {
      if (this.destroyed) return
      e.preventDefault()
      this.destroy()
    })

    powerMonitor.on('shutdown', e => {
      if (this.destroyed) return
      e.preventDefault()
      this.destroy()
    })

    this.createTray()

    ipcMain.on('electron:setUnreadCount', async (e, notificationCount) => this.setTrayIcon(notificationCount))
    ipcMain.on('common:notify', async (e, opts) => {
      opts.icon &&= (await getImage(opts.id, opts.icon)) || this.icon
      let notification
      if (process.platform === 'win32') {
        if (opts.icon && typeof opts.icon !== 'string') opts.icon = join(__dirname, 'icon_filled.png')
        opts.heroImg &&= await getImage(opts.id, opts.heroImg, true)
        opts.inlineImg &&= await getImage(opts.id, opts.inlineImg)
        notification = new Notification({ toastXml: toXmlString(opts) })
      } else {
        const simpleOpts = { title: opts.title, body: opts.message, icon: opts.icon }
        if (process.platform === 'darwin' && opts.button?.length) simpleOpts.actions = opts.button.map(button => ({ type: 'button', text: button.text }))
        notification = new Notification(simpleOpts)
        notification.on('click', () => {
          if (opts.activation?.launch) shell.openExternal(opts.activation.launch)
        })
        if (process.platform === 'darwin') {
          notification.on('action', (event, index) => {
            if (opts.button?.[index]) shell.openExternal(opts.button[index].activation)
          })
        }
      }
      notification.show()
    })

    if (process.platform === 'win32') {
      // Development uses its own id so a dev shortcut never claims an installed app's identity.
      app.setAppUserModelId(development ? process.execPath : 'com.github.rockinchaos.shiru')
      // this message usually fires in dev-mode from the parent process
      process.on('message', data => {
        if (data === 'graceful-exit') this.destroy()
      })
      electronShutdownHandler.setWindowHandle(this.mainWindow.getNativeWindowHandle())
      electronShutdownHandler.blockShutdown('Saving torrent data...')
      electronShutdownHandler.on('shutdown', async () => {
        await this.destroy()
        electronShutdownHandler.releaseShutdown()
      })
    } else {
      process.on('SIGTERM', () => this.destroy())
    }

    if (development) this.mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL || 'http://localhost:5000/')
    else this.mainWindow.loadFile(join(__dirname, 'index.html'))

    if (development) {
      this.mainWindow.webContents.once('did-finish-load', () => {
        if (!this.destroyed && !this.mainWindow.isDestroyed()) this.mainWindow.webContents.openDevTools({ mode: 'detach' })
      })
    }

    // YouTube overlays its own controls for the first few seconds even with controls=0. Only the preview trailers use controls=0.
    this.mainWindow.webContents.on('frame-created', (_, { frame }) => {
      frame?.on('dom-ready', () => {
        if (frame.isDestroyed() || !/^https:\/\/www\.youtube-nocookie\.com\/embed\/[^?]+\?(.*&)?controls=0(&|$)/.test(frame.url)) return
        frame.executeJavaScript(`document.head.append(Object.assign(document.createElement('style'), { textContent: '.ytPlayerControlsContainerHost { display: none !important; }' }))`).catch(() => {})
      })
    })

    let crashcount = 0
    this.mainWindow.webContents.on('render-process-gone', async (e, { reason }) => {
      if (reason === 'crashed') {
        if (++crashcount > 10) {
          await dialog.showMessageBox({ message: 'Crashed too many times.', title: 'Shiru', detail: 'App crashed too many times. For a fix visit https://shiru.app/#/faq/', icon: '/renderer/public/icon_filled.png' })
          shell.openExternal('https://shiru.app/#/faq/')
        } else {
          app.relaunch()
        }
        app.quit()
      }
    })

    ipcMain.handle('torrent:portRequest', async (event, { settings, requestId, reloadWorker }) => {
      if (development && reloadWorker && event.sender === this.mainWindow.webContents) {
        const torrentWindow = this.webtorrentWindow
        this.torrentLoad = this.torrentLoad.catch(() => {}).then(async () => {
          if (this.destroyed || torrentWindow.isDestroyed()) throw new Error('Torrent worker is unavailable')
          await this.stopTorrentWorker(torrentWindow.webContents)
          if (this.destroyed || torrentWindow.isDestroyed()) throw new Error('Torrent worker is unavailable')
          this.torrentAlive = false
          await torrentWindow.loadFile(join(__dirname, 'background.html'))
        })
      } else {
        this.torrentAlive = false
      }
      await this.torrentLoad
      const worker = this.webtorrentWindow?.webContents
      if (this.destroyed || !worker || worker.isDestroyed()) throw new Error('Torrent worker is unavailable')
      const { port1, port2 } = new MessageChannelMain()
      return new Promise((resolve, reject) => {
        const finish = error => {
          clearTimeout(timer)
          ipcMain.removeListener('torrent:ready', onReady)
          ipcMain.removeListener('torrent:init-error', onError)
          if (error) {
            port1.close()
            port2.close()
            reject(error)
          } else resolve()
        }
        const onReady = (reply, id) => {
          if (reply.sender !== worker || id !== requestId) return
          try {
            if (this.destroyed || worker.isDestroyed() || event.sender.isDestroyed()) throw new Error('Torrent connection closed')
            worker.postMessage('torrent:port', null, [port1])
            event.sender.postMessage('torrent:port', { requestId }, [port2])
            this.torrentAlive = true
            finish()
          } catch (error) { finish(error) }
        }
        const onError = (reply, id, message) => {
          if (reply.sender === worker && id === requestId) finish(new Error(message))
        }
        const timer = setTimeout(() => finish(new Error('Torrent initialization timed out')), 15_000)
        ipcMain.on('torrent:ready', onReady)
        ipcMain.on('torrent:init-error', onError)
        try { worker.postMessage('torrent:init', { settings, requestId }) } catch (error) { finish(error) }
      })
    })
    ipcMain.on('torrent:reload', () => {
      if (this.destroyed || this.mainWindow?.isDestroyed() || this.webtorrentWindow?.isDestroyed()) return
      this.webtorrentWindow.webContents.postMessage('torrent:reload', null)
    })

    let authWindow
    ipcMain.handle('common:linkAccount', (event, url) => {
      return new Promise((resolve, reject) => {
        if (authWindow && !authWindow.isDestroyed()) {
          authWindow.loadURL(url).catch(reject)
          authWindow.once('close', () => reject(new Error('common:failedAccount')))
          return
        }
        let settled = false
        const partitionName = 'common:linkAccount'
        authWindow = new BrowserWindow({
          width: 480,
          height: 720,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            backgroundThrottling: false,
            allowRunningInsecureContent: false,
            partition: partitionName
          },
          icon: this.icon,
          title: 'Login',
          backgroundColor: '#17191c',
          autoHideMenuBar: true
        })
        authWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
        authWindow.webContents.on('did-finish-load', () => authWindow.show())
        authWindow.webContents.on('did-start-loading', () => authWindow.webContents.insertCSS(`
            ::-webkit-scrollbar {
              width: 6px;
              height: 6px;
              background-color: transparent;
            }
            ::-webkit-scrollbar-thumb {
              background-color: #2a2e32;
              border-radius: 3px;
            }
            ::-webkit-scrollbar-corner {
              background-color: transparent;
            }
          `))
        authWindow.on('close', () => {
          if (settled) return
          session.fromPartition(partitionName).clearStorageData()
          reject(new Error('common:failedAccount'))
        })
        authWindow.webContents.on('will-redirect', (event, url) => {
          if (url.startsWith('shiru:')) {
            settled = true
            event.preventDefault()
            authWindow.destroy()
            session.fromPartition(partitionName).clearStorageData()
            resolve(url)
          }
        })
        authWindow.loadURL(url).catch(reject)
      })
    })

    ipcMain.on('common:quitAndInstall', () => {
      if (this.updater.hasUpdate) this.destroy(true)
    })
  }

  makeWebTorrentWindow() {
    return new BrowserWindow({
      webPreferences: {
        webSecurity: !development,
        allowRunningInsecureContent: false,
        nodeIntegration: true,
        contextIsolation: false,
        backgroundThrottling: false
      },
      show: false
    })
  }

  webTorrentCrashes = 0
  setWebTorrentWindow(crashed = false) {
    if (!crashed || ++this.webTorrentCrashes < 5) {
      if (crashed) {
        const timeout = setTimeout(() => {
          timeouts.delete(timeout)
          if (this.webTorrentCrashes < 5) this.webTorrentCrashes = 0
        }, 60_000)
        timeout.unref?.()
        timeouts.add(timeout)
        try {
          if (this.webtorrentWindow && !this.webtorrentWindow.isDestroyed()) {
            this.webtorrentWindow.removeAllListeners('closed')
            this.webtorrentWindow.destroy()
          }
        } catch {}
        this.webtorrentWindow = this.makeWebTorrentWindow()
      }
      this.torrentLoad = this.webtorrentWindow.loadFile(join(__dirname, 'background.html'))
      if (development) {
        this.webtorrentWindow.webContents.once('did-finish-load', () => {
          if (!this.destroyed && !this.mainWindow.isDestroyed() && !this.webtorrentWindow.isDestroyed()) this.webtorrentWindow.webContents.openDevTools({ mode: 'detach' })
        })
      }
      if (crashed) this.mainWindow.webContents.send('torrent:onCrash')
      this.webtorrentWindow.on('closed', () => this.destroy())
      this.webtorrentWindow.webContents.on('render-process-gone', async (e, { reason }) => {
        if (reason === 'crashed') this.setWebTorrentWindow(true)
      })
    }
  }

  async stopTorrentWorker(worker) {
    // A host that hasn't initialized may never acknowledge shutdown.
    if (!this.torrentAlive) {
      worker.postMessage('torrent:destroy', null)
      return
    }
    await new Promise((resolve, reject) => {
      const finish = error => {
        clearTimeout(timer)
        ipcMain.off('torrent:destroyed', onDestroyed)
        if (error) reject(error)
        else resolve()
      }
      const onDestroyed = event => {
        if (event.sender === worker) finish()
      }
      const timer = setTimeout(finish, 5_000)
      timer.unref?.()
      ipcMain.on('torrent:destroyed', onDestroyed)
      try { worker.postMessage('torrent:destroy', null) } catch (error) { finish(error) }
    })
  }

  destroyed = false
  async destroy(forceRunAfter = false) {
    if (this.destroyed) return
    this.destroyed = true
    this.updater.destroy()
    this.exit = true
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      clearTimeout(this.stateTimeout)
      saveWindowState(this.mainWindow)
      this.mainWindow.hide()
      this.mainWindow.webContents?.closeDevTools?.()
    }
    this.tray?.destroy()
    for (const timeout of timeouts) clearTimeout(timeout)
    timeouts.clear()
    youtubeServer?.close?.()
    try {
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        let flushTimeout
        await new Promise(resolve => {
          ipcMain.once('electron:cacheFlushed', resolve)
          flushTimeout = setTimeout(resolve, 5_000)
          flushTimeout.unref?.()
          this.mainWindow.webContents.send('electron:onFlushCache')
        })
        clearTimeout(flushTimeout)
      }
    } catch {} // The renderer may already be gone during a forced shutdown.
    try {
      if (this.webtorrentWindow && !this.webtorrentWindow.isDestroyed()) { // WebTorrent shouldn't ever be destroyed before main, but it's better to be safe.
        this.webtorrentWindow.webContents?.closeDevTools?.()
        await this.stopTorrentWorker(this.webtorrentWindow.webContents)
      }
    } catch {} // WebTorrent crashed... prevents hanging infinitely.
    if (!this.updater.install(forceRunAfter)) app.quit()
  }

  notificationCount = 0
  setTrayIcon(notificationCount, verify) {
    if (this.destroyed) return
    if (!this.tray || this.tray.isDestroyed()) {
      this.tray = new Tray(this.trayIcon)
      this.createTray()
    }
    if (!verify) this.notificationCount = notificationCount
    if (this.notificationCount <= 0 || !this.notificationCount) {
      this.tray.setImage(this.trayIcon)
      this.mainWindow.setOverlayIcon(null, '')
    } else {
      this.mainWindow.setOverlayIcon(nativeImage.createFromPath(join(__dirname, `/icon_filled_notify_${this.notificationCount < 10 ? this.notificationCount : `filled`}.png`)), `${this.notificationCount} Unread Notifications`)
      this.tray.setImage(this.trayNotifyIcon)
    }
  }
  createTray() {
    if (this.destroyed) return
    this.tray.setToolTip('Shiru')
    this.setTrayMenu()
    this.tray.on('click', () => this.showAndFocus())
  }
  setTrayMenu() {
    if (this.destroyed || !this.tray || this.tray.isDestroyed()) return
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Shiru', enabled: false },
      ...(this.ready ? [
          { type: 'separator' },
          { label: 'Show', click: () => this.showAndFocus() },
          { label: 'Restore', click: () => this.restoreWindow() }
        ]
        : []),
      { type: 'separator' },
      { label: 'Quit', click: () => this.destroy() }
    ]))
  }

  restoreWindow() {
    if (this.destroyed || this.mainWindow?.isDestroyed()) return
    const defaultBounds = getDefaultBounds()
    const resetBounds = () => {
      if (this.destroyed || this.mainWindow.isDestroyed()) return
      this.mainWindow.unmaximize()
      this.mainWindow.setBounds(defaultBounds)
      /** HACK: Electron doesn't handle DPI scaling differences between monitors very well so we have to set the bounds twice... */
      setImmediate(() => {
        if (this.destroyed || this.mainWindow.isDestroyed()) return
        this.mainWindow.setBounds(defaultBounds)
        saveWindowState(this.mainWindow)
        this.showAndFocus()
      })
    }
    if (this.mainWindow.isFullScreen()) {
      this.mainWindow.once('leave-full-screen', resetBounds)
      this.mainWindow.setFullScreen(false)
    } else resetBounds()
  }

  showAndFocus(ready = false) {
    if ((!this.ready && !ready) || this.destroyed) return
    const firstShow = !this.ready
    if (!this.ready) {
      this.ready = true
      this.setTrayMenu()
    }
    if (ready && firstShow) {
      this.mainWindow.setBounds(this.windowState.bounds)
      if (this.windowState.isMaximized) this.mainWindow.maximize()
    }
    if (this.mainWindow.isMinimized()) {
      this.mainWindow.restore()
    } else if (!this.mainWindow.isVisible()) {
      this.mainWindow.show()
    } else {
      this.mainWindow.moveTop()
    }
    this.mainWindow.focus()
    this.setTrayIcon(0, true)
  }
}
