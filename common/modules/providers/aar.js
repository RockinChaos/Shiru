export class AarClient {
  constructor(key, fetcher = fetch) {
    this.key = key.trim()
    this.fetcher = fetcher.bind(globalThis)
    this.finishedAt = 0
  }

  async request(path, body, signal) {
    if (!this.key) throw new Error('Enter your AAR API key.')
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    const timer = setTimeout(abort, 30000)
    try {
      const delay = Math.max(0, 1050 - (Date.now() - this.finishedAt))
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      if (controller.signal.aborted) throw new Error('Request cancelled.')
      const response = await this.fetcher('https://api.aarecords.tech/v2' + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'x-api-key': this.key },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
        credentials: 'omit',
        redirect: 'error'
      })
      if ([401, 403].includes(response.status)) throw new Error('AAR rejected this API key. Check your AAR dashboard.')
      if ([402, 429].includes(response.status)) throw new Error('AAR quota or rate limit reached. Try later or check your plan.')
      if (!response.ok) throw new Error(`AAR is unavailable (HTTP ${response.status}).`)
      const data = await response.json()
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Unexpected AAR response.')
      return data
    } catch (error) {
      if (controller.signal.aborted) throw new Error('Request cancelled or timed out.', { cause: error })
      if (error instanceof TypeError) throw new Error('Could not connect to AAR.', { cause: error })
      if (error instanceof SyntaxError) throw new Error('Unexpected AAR response.', { cause: error })
      throw error
    } finally {
      this.finishedAt = Date.now()
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
  }

  results(rows) {
    if (!Array.isArray(rows)) throw new Error('Unexpected AAR results.')
    const seen = new Set()
    return rows.flatMap(row => {
      const id = row?.anilist_id
      if (!row || row.type !== 'anime' || !Number.isSafeInteger(id) || id < 1
        || typeof row.work_id !== 'string' || !row.work_id || typeof row.title !== 'string'
        || !row.title.trim() || seen.has(id)) return []
      seen.add(id)
      return [{ id, workId: row.work_id, title: row.title, year: Number.isInteger(row.release_year) ? row.release_year : null }]
    })
  }

  async search(description, signal) {
    const question = description.trim()
    if (!question || question.length > 2000) throw new Error('Enter a description of 1 to 2,000 characters.')
    const data = await this.request('/search', {
      question, mode: 'hybrid', catalog: 'all_sfw', limit: 12,
      scope: { types: ['anime'], adult: false }, required_ids: ['anilist'], include_text: false
    }, signal)
    return this.results(data.results)
  }

  async recommend(seeds, signal) {
    if (!Array.isArray(seeds) || seeds.length < 1 || seeds.length > 5
      || seeds.some(seed => typeof seed !== 'string' || !seed.trim() || seed.length > 300)) {
      throw new Error('Enter one to five titles or IDs, separated by commas.')
    }
    const ids = []
    for (const seed of seeds) {
      const data = await this.request('/resolve?name=' + encodeURIComponent(seed.trim()), undefined, signal)
      const id = data.resolved_work_id
      if (typeof id !== 'string' || !id || !Array.isArray(data.matches)
        || !data.matches.some(row => row?.work_id === id && row.type === 'anime')) {
        throw new Error('A recommendation seed could not be resolved to anime. Try an AniList ID such as al:9253.')
      }
      if (!ids.includes(id)) ids.push(id)
    }
    const data = await this.request('/recommend', {
      seed_work_ids: ids, target_scope: 'anime', catalog: 'all_sfw',
      exclude_same_franchise: true, include_adult: false, required_ids: ['anilist'], limit: 12
    }, signal)
    return this.results(data.recommendations)
  }
}
