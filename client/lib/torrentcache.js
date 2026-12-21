import { mkdir, readFile, writeFile, unlink, rmdir, access, opendir, stat } from 'fs/promises'
import { join, dirname } from 'path'
import parseTorrent from 'parse-torrent'
import bencode from 'bencode'

/** @type {(value: string) => string} */
const sanitize = value => value.replace(/[<>:"/\\|?*]/g, '_')
/** @type {RegExp} Cache entries are always named by their info hash, anything else in the folder is ignored. */
const KEY_RX = /^[a-f0-9]{40}$/i
/** @type {number} */
const MAX_ENTRY_SIZE = 64 * 1024 * 1024
/** @type {number} */
const MAX_ENTRIES = 10_000

/** Converts custom torrent fields between expected values and bencode-safe values. */
const codecs = {
  media: {
    encode(value) {
      const encodeValue = value => {
        if (typeof value === 'boolean') return Number(value)
        if (typeof value === 'number' && !Number.isInteger(value)) return String(value)
        if (Array.isArray(value)) return value.map(encodeValue)
        if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, value]) => [key, encodeValue(value)]))
        return value
      }
      return encodeValue(value)
    },
    decode(value) {
      const decodeValue = (value, key = '') => {
        if (ArrayBuffer.isView(value)) {
          const text = Buffer.from(value).toString()
          return ['episode', 'season', 'first', 'last'].includes(key) && Number.isFinite(Number(text)) && !Number.isInteger(Number(text)) ? Number(text) : text
        }
        if (Array.isArray(value)) return value.map(item => decodeValue(item))
        if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, value]) => [key, decodeValue(value, key)]))
        return value
      }
      const media = decodeValue(value)
      for (const file of [media.default, ...Object.values(media.files || {})]) {
        if (!file) continue
        file.failed = !!file.failed
        file.locked = !!file.locked
      }
      return media
    }
  },
  local: {
    encode: value => value ? 1 : 0,
    decode: value => !!value
  },
  name: {
    decode: value => ArrayBuffer.isView(value) ? Buffer.from(value).toString() : value
  },
  files: {
    decode: value => Array.isArray(value) ? value.map(file => ({ path: Buffer.from(file.path).toString(), size: file.size })) : []
  }
}

export default class Cache {

  /**
   * Creates a new TorrentStore instance with a cache folder inside the given torrent path.
   * @param {string} torrentPath Base path where the cache folder will be created, this SHOULD be where WebTorrent is storing its files!
   * @param {string} [subfolder] Optional folder inside the cache folder, such as 'local' for local file entries. It is only created on the first write.
   */
  constructor(torrentPath, subfolder = '') {
    const targetPath = join(torrentPath, 'shiru-cache', subfolder)
    this.cacheFolder = subfolder ? Promise.resolve(targetPath) : mkdir(targetPath, { recursive: true }).then(() => targetPath)
  }

  /**
   * Reads and decodes a stored torrent entry by key.
   * @param {string} key The key (filename) to read.
   * @returns {Promise<Object|null>} Decoded stored object or null if not found/error.
   */
  async get(key) {
    if (!key || !KEY_RX.test(key)) return null
    try {
      const path = join(await this.cacheFolder, key)
      const stats = await stat(path)
      if (!stats.isFile() || stats.size > MAX_ENTRY_SIZE) return null
      const data = await readFile(path)
      if (!data.length) return null
      const decoded = bencode.decode(data)
      // Local file entries are flagged and are not torrents, so they skip parsing and every field is decoded as a custom field.
      const parsed = decoded.local ? {} : await parseTorrent(data)
      const customFields = {}
      for (const [key, value] of Object.entries(decoded)) {
        if (!(key in parsed)) customFields[key] = codecs[key]?.decode ? codecs[key].decode(value) : value
      }
      const { urlList, ...safeParsed } = { ...parsed, ...customFields }
      if (!decoded.local) {
        safeParsed.name = sanitize(safeParsed.name)
        for (const file of safeParsed.files) file.path = file.path.split(/[\\/]/).map(sanitize).join('/')
      }
      return safeParsed
    } catch {
      return null
    }
  }

  /**
   * Encodes and writes a value to storage by key.
   * @param {string} key The key (filename) to write.
   * @param {Object} value The value to encode and store.
   * @param {boolean} bencoded Whether the data should be bencoded or not, bencode is used by default.
   * @returns {Promise<void>}
   */
  async set(key, value, bencoded = true) {
    if (bencoded) value = Object.fromEntries(Object.entries(value).map(([key, value]) => [key, codecs[key]?.encode ? codecs[key].encode(value) : value]))
    const buffer = bencoded ? bencode.encode(value) : Buffer.from(JSON.stringify(value))
    if (!buffer.length) return
    const path = join(await this.cacheFolder, key)
    try {
      await writeFile(path, buffer, { mode: 0o666, flag: 'r+' })
    } catch (error) {
      if (error.code === 'ENOENT') {
        try {
          await mkdir(dirname(path), { recursive: true })
          await writeFile(path, buffer, { mode: 0o666 })
        } catch (error) {
          console.debug(error)
        }
      } else console.debug(error)
    }
  }

  /**
   * Deletes a stored entry by key.
   * @param {string} key The key (filename) to delete.
   * @param {string|Promise<string>} [path] Optional path to override the default cache folder, typically for the WebTorrent folder.
   * @returns {Promise<void|null>}
   */
  async delete(key, path = null) {
    try {
      return await unlink(join(await path ?? await this.cacheFolder, key))
    } catch {
      return null
    }
  }

  /**
   * Deletes the folders of removed torrent files, keeping any folder that is not empty.
   * @param {string[]} files Paths of the removed files, relative to the torrent path.
   * @param {string} path The torrent path, which is never deleted.
   * @returns {Promise<void>}
   */
  async deleteFolders(files, path) {
    for (const file of files) {
      for (let folder = dirname(file); folder !== dirname(folder); folder = dirname(folder)) await rmdir(join(path, folder)).catch(() => {})
    }
  }

  /**
   * Checks if a stored entry exists by key.
   * @param {string} key The key (filename) to check.
   * @param {string|Promise<string>} [path] Optional path to override the default cache folder, typically for the WebTorrent folder.
   * @returns {Promise<boolean>} True if exists, false otherwise.
   */
  async exists(key, path = null) {
    try {
      await access(join(await path ?? await this.cacheFolder, key))
      return true
    } catch {
      return false
    }
  }

  /**
   * Async generator yielding all stored entries.
   * @yields {Object} Each decoded stored entry.
   */
  async *entries() {
    for (const key of (await this.list()).keys) {
      const res = await this.get(key)
      if (res) yield res
    }
  }

  /**
   * Lists cache entry keys (info hashes) in the cache folder, up to MAX_ENTRIES.
   * Only the top level is read and files that are not named by an info hash are skipped.
   * Excluded keys are counted but not returned, and do not count toward the limit, so repeated scans reach later entries.
   * @param {Set<string>} [exclude] Lowercase keys to skip, typically torrents that are already loaded.
   * @returns {Promise<{keys: string[], skipped: number, limitReached: boolean}>} Keys, excluded entries seen, and whether more entries exist past the limit.
   */
  async list(exclude = new Set()) {
    const keys = []
    let skipped = 0
    let limitReached = false
    try {
      for await (const item of await opendir(await this.cacheFolder)) {
        if (!item.isFile() || !KEY_RX.test(item.name)) continue
        if (exclude.has(item.name.toLowerCase())) {
          skipped++
          continue
        }
        if (keys.length >= MAX_ENTRIES) {
          limitReached = true
          break
        }
        keys.push(item.name)
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.debug(error)
    }
    return { keys, skipped, limitReached }
  }
}