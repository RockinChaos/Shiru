import { videoRx, subRx, fontRx, stripRootFolder } from '@/modules/util.js'
import { resolve, dirname, basename, join, extname } from 'node:path'
import { stat, readFile, readdir } from 'node:fs/promises'
import { makeHash, parseRange } from '@client/lib/util.js'
import { randomUUID, createHash } from 'node:crypto'
import { Readable, pipeline } from 'node:stream'
import Cache from '@client/lib/torrentcache.js'
import { createReadStream } from 'node:fs'
import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import Debug from 'debug'
const debug = Debug('torrent:local')

/** @type {number} */
const MAX_SIDECARS = 500
/** @type {RegExp} */
const KEY_RX = /^[a-f0-9]{40}$/
/** @type {Record<string, string>} */
const MIME_TYPES = { mkv: 'video/x-matroska', webm: 'video/webm', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', ogv: 'video/ogg', ts: 'video/mp2t', m2ts: 'video/mp2t', avi: 'video/x-msvideo' }

/**
 * @typedef {{
 *   id: string,
 *   local: boolean,
 *   name: string,
 *   files: {path: string, size: number}[],
 *   media: import('@/types').TorrentMedia,
 *   cachedAt: number,
 *   updatedAt: number
 * }} LocalEntry
 */

/**
 * Builds torrent-shaped stats for a local entry, so the renderer lists it like a finished torrent.
 * @param {LocalEntry} entry
 * @param {{current?: boolean, missing?: boolean}} [state]
 * @returns {object}
 */
export function localStats(entry, { current = false, missing = false } = {}) {
  const size = entry.files.reduce((sum, file) => sum + file.size, 0)
  return {
    infoHash: entry.id,
    local: true,
    media: entry.media,
    name: entry.name,
    size,
    current,
    staging: false,
    seeding: false,
    resolving: false,
    verifying: false,
    progress: 1,
    downloaded: size,
    numSeeders: 0,
    totalSeeders: 0,
    numLeechers: 0,
    totalLeechers: 0,
    numPeers: 0,
    downloadSpeed: 0,
    uploadSpeed: 0,
    date: new Date(entry.updatedAt).toUTCString(),
    ...(!current ? { incomplete: missing } : {}),
    ...(missing ? { missing_pieces: true } : {}),
    eta: 0,
    ratio: 0,
    cachedAt: entry.cachedAt
  }
}

/**
 * A file on disk that looks like a WebTorrent file to Metadata and the stream server.
 */
export class LocalFile extends EventEmitter {
  progress = 1
  local = true

  /**
   * @param {string} path Absolute file path.
   * @param {number} length File size in bytes.
   */
  constructor(path, length) {
    super()
    this.path = path
    this.name = basename(path)
    this.length = length
    this.size = length
    this.type = MIME_TYPES[extname(path).slice(1).toLowerCase()] || 'application/octet-stream'
  }

  /**
   * Reads the file from start to end (inclusive).
   * @param {{start?: number, end?: number}} [range]
   * @returns {AsyncIterableIterator<Uint8Array>}
   */
  async * [Symbol.asyncIterator] ({ start = 0, end = this.length - 1 } = {}) {
    if (end < start) return
    for await (const chunk of createReadStream(this.path, { start, end })) yield new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
  }

  /** @returns {Promise<ArrayBuffer>} */
  async arrayBuffer() {
    const data = await readFile(this.path)
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  }
}

export default class LocalFiles {
  /** @type {{id: string, token: string, entry: LocalEntry, videos: LocalFile[], files: LocalFile[]}|null} */
  session = null
  /** @type {ReturnType<typeof createServer>|null} */
  server = null
  /** @type {Promise<void>|null} */
  serverReady = null
  /** @type {Cache} */
  store

  /** @param {string} torrentPath Torrent download path, entries are kept in the local subfolder of its cache. */
  constructor(torrentPath) {
    this.setPath(torrentPath)
  }

  /**
   * Points the entry store at a new torrent download path.
   * @param {string} torrentPath
   * @returns {void}
   */
  setPath(torrentPath) {
    this.store = new Cache(torrentPath, 'local')
  }

  /**
   * @param {string} id
   * @param {{infoHash: string, local?: boolean}[]} [listed]
   * @returns {boolean}
   */
  isLocal(id, listed = []) {
    if (typeof id !== 'string') return false
    id = id.toLowerCase()
    return this.has(id) || listed.some(torrent => torrent.local && torrent.infoHash === id)
  }

  /**
   * Opens an entry for playback, replacing the previous session.
   * Sidecar subtitles and fonts in the same folders are added for Metadata.
   * @param {LocalEntry} entry
   * @returns {Promise<{id: string, videos: {file: LocalFile, url: string}[]}>}
   */
  async open(entry) {
    const videos = []
    for (const { path } of entry.files) {
      const info = await stat(path).catch(() => null)
      if (info?.isFile()) videos.push(new LocalFile(path, info.size))
    }
    if (!videos.length) throw new Error('The local files for ' + entry.name + ' could not be found. They may have been moved or deleted.')

    const sidecars = []
    const known = new Set(videos.map(file => file.path))
    for (const folder of new Set(videos.map(file => dirname(file.path)))) {
      const entries = await readdir(folder, { withFileTypes: true }).catch(error => {
        debug('Could not list folder for sidecar files:', folder, error)
        return []
      })
      // Sibling videos are listed too (never served), so Metadata only pairs subtitles whose names match the playing video.
      const fileEntries = entries.filter(entry => entry.isFile())
      const matches = [
        ...fileEntries.filter(entry => subRx.test(entry.name) || fontRx.test(entry.name)).slice(0, MAX_SIDECARS),
        ...fileEntries.filter(entry => videoRx.test(entry.name)).slice(0, MAX_SIDECARS)
      ]
      for (const entry of matches) {
        const path = join(folder, entry.name)
        if (known.has(path)) continue
        const info = await stat(path).catch(() => null)
        if (info?.isFile()) sidecars.push(new LocalFile(path, info.size))
      }
    }

    await this.#startServer()
    this.close()
    this.session = { id: entry.id, token: randomUUID(), entry, videos, files: [...videos, ...sidecars] }
    debug(`Opened local session ${this.session.id} with ${videos.length} videos and ${sidecars.length} sidecar files`)
    return { id: this.session.id, videos: videos.map((file, index) => ({ file, url: this.#url(index) })) }
  }

  /**
   * Creates or refreshes the entry for a set of video paths. The same paths always map to the same entry.
   * @param {string[]} paths Absolute video file paths.
   * @returns {Promise<LocalEntry>}
   */
  async add(paths) {
    if (!Array.isArray(paths) || !paths.length) throw new Error('No local files were selected.')
    const files = []
    for (const path of new Set(paths.map(path => resolve(String(path))))) {
      if (!videoRx.test(path)) throw new Error('Unsupported file type: ' + basename(path))
      const info = await stat(path)
      if (!info.isFile()) throw new Error('Not a file: ' + basename(path))
      files.push({ path, size: info.size })
    }
    files.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
    const key = files.map(file => process.platform === 'win32' ? file.path.toLowerCase() : file.path).join('\n')
    const id = createHash('sha1').update(key).digest('hex')
    const existing = await this.get(id)
    const folders = new Set(files.map(file => dirname(file.path)))
    const now = Date.now()
    /** @type {LocalEntry} */
    const entry = {
      id,
      local: true,
      name: files.length === 1 ? basename(files[0].path) : basename(folders.size === 1 ? [...folders][0] : dirname([...folders][0])),
      files,
      media: existing?.media || {},
      cachedAt: existing?.cachedAt ?? now,
      updatedAt: now
    }
    await this.save(entry)
    return entry
  }

  /**
   * Merges and saves a media mapping for an entry.
   * @param {string} id
   * @param {string|undefined} path File the mapping is for, it must belong to the entry.
   * @param {(previous: import('@/types').TorrentMedia, files: {path: string, name: string, length: number}[]) => {media: import('@/types').TorrentMedia, changed: boolean}} merge
   * @returns {Promise<{media: import('@/types').TorrentMedia, changed: boolean}|null>} Null when not tracked.
   */
  async setMedia(id, path, merge) {
    const entry = await this.get(id)
    if (!entry) return null
    const files = entry.files.map(file => ({ path: file.path, name: basename(file.path), length: file.size }))
    if (path && !files.some(file => file.path.replaceAll('\\', '/') === path.replaceAll('\\', '/'))) throw new Error('Unknown local file')
    const previous = entry.media || {}
    const result = merge(previous, files)
    if (!result.changed) return { media: previous, changed: false }
    await this.save({ ...entry, media: result.media })
    return result
  }

  /**
   * Maps the playing session to the file descriptors the player uses for torrents.
   * @returns {object[]}
   */
  descriptors() {
    if (!this.session) return []
    const { entry, videos } = this.session
    return videos.map((file, index) => ({
      infoHash: entry.id,
      local: true,
      fileHash: makeHash(`${entry.id}:${file.name}:${file.length}`),
      mediaData: entry.media?.files?.[stripRootFolder(file.path)],
      torrent_name: basename(dirname(file.path)),
      name: file.name,
      type: file.type,
      size: file.length,
      path: file.path,
      url: this.server?.listening ? this.#url(index) : undefined
    }))
  }

  /**
   * @param {string} id
   * @returns {Promise<LocalEntry|null>}
   */
  async get(id) {
    if (typeof id !== 'string' || !KEY_RX.test(id)) return null
    if (this.session?.id === id) return this.session.entry
    const entry = await this.store.get(id)
    return entry?.local && entry.files?.length ? { ...entry, id } : null
  }

  /**
   * @param {LocalEntry} entry
   * @returns {Promise<void>}
   */
  async save(entry) {
    if (!KEY_RX.test(entry?.id)) throw new Error('Invalid local entry')
    const { id, ...data } = entry
    await this.store.set(id, { ...data, local: true })
    if (this.session?.id === id) this.session.entry = entry
  }

  /**
   * Forgets an entry. The video files themselves are left alone.
   * @param {string} id
   * @returns {Promise<void>}
   */
  async delete(id) {
    if (typeof id !== 'string' || !KEY_RX.test(id)) return
    await this.store.delete(id)
  }

  /** @returns {Promise<string[]>} Ids of all stored entries. */
  async list() {
    return (await this.store.list()).keys.map(key => key.toLowerCase())
  }

  /**
   * @param {LocalEntry} entry
   * @returns {Promise<number>} How many of the entry's files are missing on disk.
   */
  async missing(entry) {
    let missing = 0
    for (const file of entry.files) {
      if (!(await stat(file.path).catch(() => null))?.isFile()) missing++
    }
    return missing
  }

  /**
   * Loads an entry and checks its files on disk.
   * @param {string} id
   * @returns {Promise<{entry: LocalEntry, missing: boolean, lost: boolean}|null>}
   */
  async inspect(id) {
    const entry = await this.get(id)
    if (!entry) return null
    const missing = await this.missing(entry)
    return { entry, missing: missing > 0, lost: missing === entry.files.length }
  }

  /**
   * @param {string} id
   * @returns {boolean}
   */
  has(id) {
    return !!id && this.session?.id === id
  }

  /**
   * @param {string} id
   * @param {string} path
   * @returns {LocalFile|undefined}
   */
  find(id, path) {
    if (!this.has(id)) return
    return this.session.videos.find(file => file.path === path)
  }

  /**
   * @param {string} path
   * @returns {{file: LocalFile, url: string}|undefined} Active session video and its stream URL.
   */
  findByPath(path) {
    const index = this.session?.videos.findIndex(file => file.path === path) ?? -1
    if (index === -1 || !this.server?.listening) return
    return { file: this.session.videos[index], url: this.#url(index) }
  }

  /**
   * @private
   * @param {number} index Video index in the active session.
   * @returns {string} Stream URL for the video.
   */
  #url(index) {
    const { port } = /** @type {import('node:net').AddressInfo} */ (this.server.address())
    return `http://127.0.0.1:${port}/local/${this.session.token}/${index}/${encodeURIComponent(this.session.videos[index].name)}`
  }

  /**
   * @private
   * @returns {Promise<void>}
   */
  #startServer() {
    if (this.serverReady) return this.serverReady
    this.server = createServer((req, res) => this.#handle(req, res))
    const server = this.server
    this.serverReady = new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject)
        server.on('error', error => console.warn('Local file server error:', error))
        resolve()
      })
    })
    this.serverReady.catch(() => {
      this.server = null
      this.serverReady = null
    })
    return this.serverReady
  }

  /**
   * @private
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @returns {void}
   */
  #handle(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD')
      if (req.headers['access-control-request-headers']) res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'])
      res.writeHead(204)
      return res.end()
    }

    const [, prefix, token, index] = new URL(req.url, 'http://127.0.0.1').pathname.split('/')
    const file = prefix === 'local' && this.session && token === this.session.token ? this.session.videos[Number(index)] : undefined
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !file) {
      res.writeHead(404)
      return res.end()
    }

    const range = parseRange(req.headers.range, file.length)
    if (range === -1) {
      res.writeHead(416, { 'Content-Range': `bytes */${file.length}` })
      return res.end()
    }
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('Content-Type', file.type)
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`)
    if (range) {
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${file.length}`)
      res.setHeader('Content-Length', range.end - range.start + 1)
      res.statusCode = 206
    } else {
      res.setHeader('Content-Length', file.length)
      res.statusCode = 200
    }
    if (req.method === 'HEAD') return res.end()

    const iterator = file[Symbol.asyncIterator](range || {})
    let transform = null
    file.emit('iterator', { iterator, req, file }, target => { transform = target })
    pipeline(Readable.from(transform || iterator), res, error => {
      if (error && error.code !== 'ERR_STREAM_PREMATURE_CLOSE') debug('Local stream error:', error)
    })
  }

  /**
   * Ends the active session so its URLs stop working.
   * @returns {void}
   */
  close() {
    if (!this.session) return
    debug('Closing local session', this.session.id)
    for (const file of this.session.files) file.removeAllListeners()
    this.session = null
  }

  /**
   * Closes the session and the server.
   * @returns {void}
   */
  destroy() {
    this.close()
    if (this.server?.listening) this.server.close()
    this.server = null
    this.serverReady = null
  }
}
