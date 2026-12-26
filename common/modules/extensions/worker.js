import { expose, proxy } from 'comlink'

/** @typedef {import('@extensions/index.d.ts').TorrentQuery} Options */
/** @typedef {import('@extensions/index.d.ts').TorrentResult} Result */
/** @typedef {import('@extensions/sources/abstract.js').default} AbstractSource */

/**
 * Checks whether a module consists only of re-exports or placeholders.
 * Stub modules typically contain no executable logic such as classes, functions, or arrow functions.
 *
 * @param {string} module The module source code.
 * @returns {boolean} True if the module appears to be a stub, otherwise false.
 */
function isStubModule(module) {
  const stripped = module.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').trim()
  return (!/(class|function|async\s+function|=>)/.test(stripped))
}

const SOURCE_TIMEOUT = 30_000

class Worker {
  id
  source
  module
  type
  cache = new Map()
  #abortController = new AbortController()

  /**
   * Creates a promise that rejects once the worker is terminated.
   */
  #terminated() {
    const { signal } = this.#abortController
    return new Promise((_, reject) => {
      if (signal.aborted) return reject(new Error(`Worker ${this.id} was terminated`))
      signal.addEventListener('abort', () => reject(new Error(`Worker ${this.id} was terminated`)), { once: true })
    })
  }

  /**
   * Runs a source request, rejecting if it throws, takes too long, or the worker is terminated.
   *
   * @param {function(): Promise<any>} request
   * @returns {Promise<any>}
   */
  async #run(request) {
    let timeout
    try {
      return await Promise.race([
        request(),
        this.#terminated(),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('The content source took too long to respond.')), SOURCE_TIMEOUT) })
      ])
    } finally {
      clearTimeout(timeout)
    }
  }

  /**
   * Load and validate the source from code
   *
   * @param {string} id
   * @param {'torrent'} type
   * @param {object} module
   * @param {{settings: Record<string, any>, bypassCORS: boolean}} opts
   * @returns {Promise<{ validated: true } | { error: string } | { stub: boolean, error: string }>}
   */
  async initialize(id, type = 'torrent', module, opts) {
    this.type = type
    this.module = module
    try {
      let source
      if (id.startsWith('extension:')) source = (await Promise.race([import(/* @vite-ignore */ module), this.#terminated()])).default
      else {
        const blob = new Blob([module], { type: 'application/javascript' })
        const blobUrl = URL.createObjectURL(blob)
        source = (await Promise.race([import(/* @vite-ignore */ blobUrl), this.#terminated()])).default
      }
      source.anitomyscript = (await Promise.race([import('anitomyscript'), this.#terminated()])).default
      if (Object.keys(opts.settings ?? {}).length) source.settings = opts.settings
      this.id = id
      this.source = source

      let validated = false
      if (opts.bypassCORS) {
        try { validated = await this.validate() } catch {}
        if (!validated) {
          globalThis.fetch = createBridge() // hacky Android workaround for Access-Control-Allow-Origin error.
          validated = await this.validate()
        }
      } else validated = await this.validate()
      if (!validated) return { error: 'The content source appears to be unreachable.' }

      return { validated: true }
    } catch (err) {
      return { stub: isStubModule(module), error: err.message }
    }
  }

  /**
   * Updates the settings on the active source instance and clears the query cache.
   * Called by the extension manager when the user changes an extension setting.
   *
   * @param {Record<string, any>} settings The settings object to apply.
   * @returns {Promise<void>}
   */
  async updateSettings(settings = {}) {
    this.cache.clear()
    this.source.settings = settings
  }

  /**
   * Determines whether the currently loaded module is considered invalid.
   * A module is treated as "bad" when no source has been initialized and the module code is detected as a stub-only implementation.
   *
   * @returns {boolean} True if the module is missing a source and is a stub, otherwise false.
   */
  hasBadModule() {
    return !this.source && isStubModule(this.module)
  }

  /**
   * @param {Options} options
   * @param {{ movie: boolean, batch: boolean }} types
   * @param {boolean} online
   * @param {{enabled: boolean}} sourceOptions
   */
  async query(options, types = {}, online, sourceOptions) {
    /** @type {Promise<{ results: Result[], errors: string[] }>[]} */
    const promises = []
    if (!sourceOptions?.enabled) return { results: [], errors: [{ message: 'Extension is not enabled.. skipping...' }] }

    const cacheKey = JSON.stringify({ options, types })
    const cached = this.cache.get(cacheKey)
    if (cached && (((Date.now() - cached.timestamp) <= 90000) || !online)) {
      console.debug(`worker:${this.id} The previously cached extension results are less than two minutes old, returning cached results...`)
      return cached.query
    }

    if (online) promises.push(this._querySource(this.source, options, types))
    /** @type {Result[]} */
    const results = []
    const errors = []
    for (const res of await Promise.race([Promise.all(promises), this.#terminated()])) {
      results.push(...res.results)
      errors.push(...res.errors)
    }
    const noResults = (!online || (!results?.length && !errors?.length)) ? [{ message: 'Source ' + this.id + ' found no results.' + (!online ? ' Network is offline.' : '') }] : null
    if (online && !errors?.length) this.cache.set(cacheKey, { query: { results, errors: noResults || errors }, timestamp: Date.now() })
    return { results, errors: noResults || errors }
  }

  /**
   * @param {AbstractSource} source
   * @param {Options} options
   * @param {{ movie: boolean, batch: boolean }} types
   * @returns {Promise<{ results: Result[], errors: string[] }>}
   */
  async _querySource(source, options, { movie, batch } = {}) {
    const promises = []
    if (this.type === 'torrent') {
      promises.push(this.#run(() => source.single(options)))
      if (movie) promises.push(this.#run(() => source.movie(options)))
      if (batch) promises.push(this.#run(() => source.batch(options)))
    }

    const results = []
    const errors = []
    for (const result of await Promise.race([Promise.allSettled(promises), this.#terminated()])) {
      if (result.status === 'fulfilled') {
        results.push(...(result.value ?? []))
      } else {
        console.debug(result)
        errors.push('Source ' + this.id + ' failed to load results:\n' + result.reason.message)
      }
    }

    return { results, errors }
  }

  async validate() {
    return !!(await this.#run(() => this.source.validate()))
  }

  terminate() {
    this.#abortController.abort()
    self.close()
  }
}

/**
 * Creates a simple fetch bridge for workers that forwards requests to the main thread.
 * Used for bypassing CORS by letting the main thread perform the request.
 *
 * @returns {function(string | URL, RequestInit=): Promise<Response>}
 * A function that works like fetch but runs through the main thread.
 */
function createBridge() {
  const pending = new Map()
  let counter = 0

  /**
   * Handles fetch results sent back from the main thread.
   * Matches them to pending requests and resolves/rejects accordingly.
   */
  self.addEventListener('message', (event) => {
    const { type, requestId, status, statusText, headers, body, error } = event.data || {}
    if (type !== 'RESULT') return
    if (!pending.has(requestId)) return
    const { resolve, reject } = pending.get(requestId)
    pending.delete(requestId)
    if (error) reject(new Error(error))
    else resolve(new Response([204, 205, 304].includes(status) ? null : body, { status, statusText, headers }))
  })

  /** Sends a fetch request to the main thread and waits for the result. */
  return async function bridge(url, { method, headers, body, signal } = {}) {
    signal?.throwIfAborted()
    const requestId = `fetch-${++counter}`
    const requestHeaders = new Headers(headers)
    if (body instanceof URLSearchParams) {
      if (!requestHeaders.has('Content-Type')) requestHeaders.set('Content-Type', 'application/x-www-form-urlencoded;charset=UTF-8')
      body = body.toString()
    }
    postMessage({ type: 'FETCH', requestId, url: String(url), options: { method, headers: Object.fromEntries(requestHeaders), body } })
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject })
      signal?.addEventListener('abort', () => { if (pending.delete(requestId)) reject(signal.reason) }, { once: true })
    })
  }
}

expose(proxy(new Worker()))