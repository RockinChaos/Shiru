import { toast } from '@/modules/lib/toast.js'
import { FileManager } from './plugin.js'
import { Filesystem } from '@capacitor/filesystem'
import { ipcWire } from './ipc.js'
import { videoRx } from '@/modules/util.js'

export default class Dialog {
  STORAGE_TYPE_MAP = { primary: '/sdcard/', secondary: '/sdcard/'}

  constructor(debug) {
    ipcWire.handle('common:pickFolder', async () => {
      const chosenPath = await FileManager.pickFolder().catch(() => null)
      if (!chosenPath) return { cancelled: true }
      const { path, error, description } = this.storagePath(chosenPath, 'tree')
      if (error) return toast.error(error, { description })
      return { path }
    })
    ipcWire.handle('common:exportLog', async () => {
      try {
        const log = await debug.getLogContents()
        await window.cordova.plugins.saveDialog.saveFile(new Blob([log], { type: 'application/octet-stream' }), `shiru-log-${new Date().toISOString().replace(/[:.]/g, '-')}.log`)
        return { error: false }
      } catch (error) {
        console.debug('Failed to export logs', error)
        return { error: true }
      }
    })
    ipcWire.handle('common:pickMediaFiles', async () => {
      const files = await FileManager.pickFiles()
      if (!files.length) return {}
      const paths = []
      const torrents = []
      const skipped = []
      for (const file of files) {
        const name = file.name || file.path
        if (name.toLowerCase().endsWith('.torrent')) {
          const { data } = await Filesystem.readFile({ path: file.path })
          torrents.push(Uint8Array.from(atob(data), byte => byte.charCodeAt(0)))
        } else {
          const path = videoRx.test(name) && this.storagePath(file.path, 'document').path
          if (path) paths.push(path)
          else skipped.push(name)
        }
      }
      if (skipped.length) toast.error('Unsupported file', { description: `Only video files from "This device" or an SD card can be played, skipped: ${skipped.join(', ')}` })
      return { paths, torrents }
    })
  }

  /**
   * Converts a picked content URI on device or SD storage to a file path the background can read.
   * Other providers such as cloud or media stores have no file path and return an error.
   * @param {string} uri content:// URI from the folder or file picker.
   * @param {'tree'|'document'} expected URI type, tree for a picked folder and document for a picked file.
   * @returns {{path?: string, error?: string, description?: string}}
   */
  storagePath(uri, expected) {
    const [, location = '', ...path] = decodeURIComponent(uri).split(':')
    const [, , app, subpath, type, ...rest] = location.split('/')
    if (app !== 'com.android.externalstorage.documents') return { error: 'Unverified app', description: `Expected com.android.externalstorage.documents but got: ${app}\n\nThis location was selected using a cloud or virtual file browser. Please switch to “This device” or “Files” and choose a local ${expected === 'tree' ? 'folder' : 'file'}.` }
    if (rest.length) return { error: 'Unsupported uri', description: `Unexpected access type, got: ${subpath}/${type}/` + rest.join('/') }
    if (subpath !== expected) return { error: 'Unsupported subpath type', description: `Expected ${expected} subpath, got: ${subpath}` }
    const base = this.STORAGE_TYPE_MAP[type] || (/^[a-z0-9]{4}-[a-z0-9]{4}$/i.test(type) && `/storage/${type}/`)
    if (!base) return { error: 'Unsupported storage type' }
    return { path: base + path.join(':') }
  }
}