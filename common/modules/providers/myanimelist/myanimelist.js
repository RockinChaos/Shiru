import { malToken, profiles, updateMalProfile, settings } from '@/modules/settings.js'
import { printError, status, previousStatus } from '@/modules/networking.js'
import { MutationQueue } from '@/modules/providers/lib/mutationqueue.js'
import { cache, mapStatus, mediaCache } from '@/modules/cache.js'
import { sleep, uniqueStore } from '@/modules/util.js'
import { toast } from '@/modules/lib/toast.js'
import { writable } from 'simple-store-svelte'
import Bottleneck from 'bottleneck'
import Debug from 'debug'
const debug = Debug('ui:myanimelist')
const trace = Debug('net:myanimelist')

export const clientID = atob('YmI3ZGNlMzg4MWQ4MDNlNjU2YzQ1YWEzOWJkYTljY2M=') // app type MUST be set to other, do not generate a seed.

const queryFields =  [
  'synopsis',
  'alternative_titles',
  'mean',
  'rank',
  'popularity',
  'num_list_users',
  'num_scoring_users',
  'related_anime',
  'media_type',
  'num_episodes',
  'status',
  'my_list_status{num_times_rewatched}',
  'start_date',
  'end_date',
  'start_season',
  'broadcast',
  'studios',
  'authors{first_name,last_name}',
  'source',
  'genres',
  'average_episode_duration',
  'rating'
]

const sessionExpired = { errors: [{ status: 401, message: 'MyAnimeList session has expired. Please go to Profiles and log in again to continue syncing.' }] }

class MALClient {
  limiter = new Bottleneck({
    reservoir: 20,
    reservoirRefreshAmount: 20,
    reservoirRefreshInterval: 4 * 1_000,
    maxConcurrent: 2,
    minTime: 1_000
  })

  rateLimitPromise = null

  #listPromise = Promise.resolve()

  #isFlushingMutations = false

  /** @type {import('simple-store-svelte').Writable<ReturnType<MALClient['getUserLists']>>} */
  userLists = writable()

  mutationQueue = new MutationQueue('syncQueueMal', !!malToken)

  userID = malToken

  constructor () {
    debug('Initializing MyAnimeList Client for ID ' + this.userID?.viewer?.data?.Viewer?.id)
    this.limiter.on('failed', async (error, jobInfo) => {
      printError('Search Failed', 'Failed making request to MyAnimeList! Try again in a minute.', error)

      if (status.value === 'offline') return
      if (error.status !== 429) {
        if (jobInfo.retryCount >= 3) return
        return 2_000 + 6_000 * jobInfo.retryCount
      }

      const time = ((Number(error.headers.get('retry-after')) || 5) + 1) * 1_000
      if (!this.rateLimitPromise) this.rateLimitPromise = sleep(time).then(() => { this.rateLimitPromise = null })
      return time
    })

    if (this.userID?.viewer?.data?.Viewer) {
      const unsubscribe = this.userLists.subscribe(lists => lists?.then(({ data }) => {
        unsubscribe()
        cache.fillMedia({ data: { MediaList: data.MediaList.filter(({ node }) => !this.mutationQueue.getPending(node.id).length) } })
      }).catch(error => debug('Failed to attach user list entries to the cached media:', error)))
      this.userLists.value = this.getUserLists({ sort: 'list_updated_at' })
      this.userLists.value.then(() => {
        if (status.value !== 'offline' && this.mutationQueue.hasPending) return this.#flushMutationQueue()
      }).catch(error => debug('Failed to load user lists or replay mutations on init:', error))
      //  update userLists every 15 mins
      setInterval(async () => {
        this.getUserLists({ sort: 'list_updated_at' }).then(updatedLists => {
          this.userLists.value = Promise.resolve(updatedLists) // no need to have userLists await the entire query process while we already have previous values, (it's awful to wait 15+ seconds for the query to succeed with large lists)
          if (status.value !== 'offline' && this.mutationQueue.hasPending) return this.#flushMutationQueue()
        }).catch(error => debug('Failed to update user lists at the scheduled interval, this is likely a temporary connection issue:', error))
      }, 1_000 * 60 * 15)
      // update userLists and flush queued offline mutations when back online
      uniqueStore(status).subscribe(value => {
        if (!(previousStatus.value.match(/offline/i) && value === 'online')) return
        debug(`Back online${this.mutationQueue.hasPending ? ' with pending mutations' : ''}, refreshing user lists`)
        this.getUserLists({ sort: 'list_updated_at' }).then(updatedLists => {
          this.userLists.value = Promise.resolve(updatedLists)
          if (this.mutationQueue.hasPending) return this.#flushMutationQueue()
        }).catch(error => debug('Failed to refresh user lists after coming online:', error))
      })
    } else {
      if (status.value !== 'offline' && this.mutationQueue.hasPending) {
        this.#flushMutationQueue().catch(error => debug('Failed to replay mutations on init:', error))
      }
      uniqueStore(status).subscribe(value => {
        if (!(previousStatus.value.match(/offline/i) && value === 'online') || !this.mutationQueue.hasPending) return
        debug('Back online with pending mutations, flushing mutation queue...')
        this.#flushMutationQueue().catch(error => debug('Failed to replay mutations after coming online:', error))
      })
    }
  }

  /**
   * @param {Record<string, any>} query
   * @param {Record<string, any>} body
   * @returns {Promise<import('@/modules/providers/myanimelist/mal.d.ts').Query<any>>}
   */
  malRequest (query, body = {}) {
    /** @type {RequestInit} */
    const options = {
      method: `${query.type}`,
      headers: {
        'Authorization': `Bearer ${query.eToken ? query.eToken : query.token ? query.token : this.userID.token}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      }
    }
    if (Object.keys(body).length > 0) {
      options.body = new URLSearchParams(body)
    }
    return this.handleRequest(query, options)
  }

  failedRefresh = []
  /** @type {Map<string, Promise<any>>} */
  #pendingRefreshes = new Map()
  numberOfQueries = 0

  /**
   * @param {Record<string, any>} query
   * @param {Record<string, any>} options
   * @returns {Promise<import('@/modules/providers/myanimelist/mal.d.ts').Query<any>>}
   */
  handleRequest = this.limiter.wrap((query, options) => this.#sendRequest(query, options))

  async #sendRequest(query, options) {
    await this.rateLimitPromise
    trace(`[${this.numberOfQueries}] requesting`, `query: ${JSON.stringify({ ...query, token: query.token ? '[redacted]' : undefined, eToken: query.eToken ? '[redacted]' : undefined })}`, `options: ${JSON.stringify({ ...options, headers: { ...options.headers, Authorization: options.headers?.Authorization ? '[redacted]' : undefined } })}`)
    this.numberOfQueries++
    let res = {}
    if (!query.eToken && (this.failedRefresh.includes(query.token ? query.token : this.userID.token) || (!query.token && this.userID.reauth))) return sessionExpired
    if (!query.eToken && !query.token) options.headers.Authorization = `Bearer ${this.userID.token}`
    try {
      if (!query.eToken && (Math.floor(Date.now() / 1_000) >= ((query.token ? query.refresh_in : this.userID.refresh_in) || 0))) {
        const oauth = await this.refreshToken(query)
        if (oauth) {
          options.headers = {
            'Authorization': `Bearer ${oauth.access_token}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        } else return sessionExpired
      }
      res = await fetch(`https://api.myanimelist.net/v2/${query.path}`, options)
    } catch (e) {
      if (!res || res.status !== 404) throw e
    }
    if (!res?.ok && (res?.status === 429 || res?.status === 500)) {
      throw res
    }
    if (res?.ok && query.type === 'DELETE') return true
    let json = null
    try {
      json = await res.json()
    } catch (error) {
      if (res?.ok) printError('Search Failed', 'Failed making request to MyAnimeList! Try again in a minute.', error)
    }
    if (!res?.ok && res?.status !== 404) {
      if (json) {
        for (const error of json?.errors || [json?.error] || []) {
          let code
          switch (error) {
            case 'forbidden':
              code = 403
              break
            case 'invalid_token': { // 401
              const oauth = !query.eToken && await this.refreshToken(query)
              if (oauth) {
                options.headers = {
                  'Authorization': `Bearer ${oauth.access_token}`,
                  'Content-Type': 'application/x-www-form-urlencoded'
                }
                return this.#sendRequest({ ...query, eToken: oauth.access_token }, options)
              } else return sessionExpired
            }
            case 'invalid_content':
              code = 422
              break
            default:
              code = res?.status
          }
          printError('Search Failed', 'Failed making request to MyAnimeList! Try again in a minute.', { status: code, message: json?.message })
        }
      } else {
        printError('Search Failed', 'Failed making request to MyAnimeList! Try again in a minute.', res)
      }
    }
    if (query.type !== 'GET' && !res?.ok) return { errors: [{ status: res?.status, message: json?.message || res?.message }] }
    return json
  }

  refreshToken(query) {
    const token = query.token || this.userID.token
    if (!this.#pendingRefreshes.has(token)) this.#pendingRefreshes.set(token, this.#requestRefresh(token).finally(() => this.#pendingRefreshes.delete(token)))
    return this.#pendingRefreshes.get(token)
  }

  async #requestRefresh(token) {
    const fingerprint = async value => {
      if (!value) return 'none'
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
      return 'sha256:' + Array.from(new Uint8Array(hash).slice(0, 6), byte => byte.toString(16).padStart(2, '0')).join('')
    }
    const profile = malToken?.token === token ? malToken : profiles.value.find(profile => profile.token === token)
    const refresh = profile?.refresh
    const [tokenId, refreshId] = await Promise.all([fingerprint(token), fingerprint(refresh)])
    debug(`Attempting to refresh authorization token ${tokenId} with the refresh token ${refreshId}`)
    let response
    if (refresh && refresh.length > 0) {
      response = await fetch('https://myanimelist.net/v1/oauth2/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: clientID,
          grant_type: 'refresh_token',
          refresh_token: refresh
        })
      })
      if (!response.ok && (!response.status || response.status === 429 || response.status >= 500)) throw response
    }
    if (!refresh || refresh.length <= 0 || !response?.ok) {
      if (profile && !profile.reauth) {
        toast.error('Login Expired', {
          description: `Your MyAnimeList session for ${profile.viewer.data.Viewer.name} has expired. Please go to Profiles and log in again to continue syncing.\n\n${JSON.stringify(response?.status || response)}`,
          duration: Infinity
        })
      }
      debug(`Failed to refresh MyAnimeList User Token ${!refresh || refresh.length <= 0 ? 'as the refresh token could not be fetched!' : 'the refresh token has likely expired: ' + JSON.stringify(response)}`)
      updateMalProfile(token, { reauth: true })
      this.failedRefresh.push(token)
      return
    }
    const oauth = await response.json()
    // Refresh authorization token as it typically expires every 31 days. Refresh token also expires every 31 days, so we refresh every two weeks.
    const refresh_in = Math.floor((Date.now() + 14 * 24 * 60 * 60 * 1000) / 1000)
    updateMalProfile(token, { token: oauth.access_token, refresh: oauth.refresh_token, refresh_in, reauth: false })
    this.viewer(oauth.access_token).then(viewer => {
      if (viewer.data.Viewer?.id) updateMalProfile(oauth.access_token, { viewer })
    }).catch(error => debug('Failed to update the viewer after refreshing the authorization token:', error))
    debug(`Successfully refreshed authorization token ${tokenId} to ${await fingerprint(oauth.access_token)}, refresh token ${refreshId} to ${await fingerprint(oauth.refresh_token)}`)
    return oauth
  }

  async malEntry (media, variables) {
    variables.idMal = media.idMal
    const res = await this.entry(variables)
    if (!variables.token && res?.data?.SaveMediaListEntry) {
      mediaCache.update(medias => ({ ...medias, [media.id]: { ...(medias[media.id] || media), mediaListEntry: res.data.SaveMediaListEntry } }))
    }
    return res
  }

  /** @returns {Promise<import('@/modules/providers/myanimelist/mal.d.ts').Query<{ MediaList: import('.@/modules/providers/myanimelist/mal.d.ts').MediaList }>>} */
  async getUserLists (variables, skipList = false) {
    debug('Getting user lists')
    if (!skipList) await this.#listPromise
    const limit = 1_000 // max possible you can fetch
    let offset = 0
    let allMediaList = []
    let hasNextPage = true

    // Check and replace specific sort values
    const customSorts = ['list_start_date_nan', 'list_finish_date_nan', 'list_progress_nan']
    if (customSorts.includes(variables.sort)) {
      variables.originalSort = variables.sort
      variables.sort = 'list_updated_at'
    }
    while (hasNextPage) {
      const query = {
        type: 'GET',
        path: `users/@me/animelist?fields=${queryFields}&nsfw=true&limit=${limit}&offset=${offset}&sort=${variables.sort}`
      }
      const res = await this.malRequest(query)
      if (res?.error || res?.errors?.length || !Array.isArray(res?.data)) throw new Error('Failed to fetch MyAnimeList user lists')
      allMediaList = res?.data ? allMediaList.concat(res.data) : []

      if ((res?.data?.length < limit) || !res?.data) {
        hasNextPage = false
      } else {
        offset += limit
      }
    }
    // Custom sorting based on original variables.sort value
    if (variables.originalSort === 'list_start_date_nan') {
      allMediaList?.sort((a, b) => {
        return new Date(b.node.my_list_status.start_date) - new Date(a.node.my_list_status.start_date)
      })
    } else if (variables.originalSort === 'list_finish_date_nan') {
      allMediaList?.sort((a, b) => {
        return new Date(b.node.my_list_status.finish_date) - new Date(a.node.my_list_status.finish_date)
      })
    } else if (variables.originalSort === 'list_progress_nan') {
      allMediaList?.sort((a, b) => {
        const getSortValue = (item) => {
          const watched = item.node.my_list_status.num_episodes_watched ?? 0
          if (watched === 0) return Infinity
          if ((item.node.num_episodes ?? 0) === 0) return -watched
          const distance = (item.node.num_episodes ?? 0) - watched
          if (distance <= 0) return -Infinity - watched
          return distance + watched / 100_000
        }
        return getSortValue(a) - getSortValue(b)
      })
    }

    return { data: { MediaList: allMediaList } }
  }

  /** @returns {Promise<import('@/modules/providers/myanimelist/mal.d.ts').Query<{ Viewer: import('@/modules/providers/myanimelist/mal.d.ts').Viewer }>>} */
  async viewer (token) {
    debug('Getting viewer')
    const query = {
      type: 'GET',
      path: 'users/@me',
      eToken: token
    }
    const res = await this.malRequest(query)
    const viewer = { data: { Viewer: res } }
    if (viewer?.data?.Viewer && !viewer?.data?.Viewer?.picture) {
      viewer.data.Viewer.picture = 'https://cdn.myanimelist.net/images/kaomoji_mal_white.png' // set default image if user doesn't have an image, viewer doesn't return the default image if none is set for whatever reason...
    }
    return viewer
  }

  async entry (variables) {
    debug(`Updating entry for ${variables.idMal}`)
    if (!variables.idMal) return { errors: [{ message: 'This title is not on MyAnimeList yet.' }] }

    const query = {
      type: 'PUT',
      path: `anime/${variables.idMal}/my_list_status`,
      token: variables.token,
      refresh_in: variables.refresh_in
    }
    const padNumber = (num) => num != null ? String(num).padStart(2, '0') : null
    let start_date = variables.startedAt?.year && variables.startedAt.month && variables.startedAt.day ? `${variables.startedAt.year}-${padNumber(variables.startedAt.month)}-${padNumber(variables.startedAt.day)}` : null
    let finish_date = variables.completedAt?.year && variables.completedAt.month && variables.completedAt.day ? `${variables.completedAt.year}-${padNumber(variables.completedAt.month)}-${padNumber(variables.completedAt.day)}` : null
    if (start_date && finish_date && start_date > finish_date) {
      const currentDate = new Date()
      const dayAgo = new Date(currentDate)
      dayAgo.setDate(currentDate.getDate() - 1)
      finish_date = `${currentDate.getFullYear()}-${padNumber(currentDate.getMonth() + 1)}-${padNumber(currentDate.getDate())}`
      start_date = `${dayAgo.getFullYear()}-${padNumber(dayAgo.getMonth() + 1)}-${padNumber(dayAgo.getDate())}`
    }
    const updateData = {
      status: mapStatus(variables.status),
      is_rewatching: variables.status?.includes('REPEATING'),
      num_watched_episodes: variables.episode || 0,
      num_times_rewatched: variables.repeat || 0,
      score: Math.floor(variables.score) || Math.ceil(variables.score || 0)
    }
    if (start_date) updateData.start_date = start_date
    if (finish_date) updateData.finish_date = finish_date

    const entryData = {
      data: {
        SaveMediaListEntry: {
          id: variables.id,
          status: variables.status,
          progress: variables.episode,
          score: variables.score,
          repeat: variables.repeat,
          startedAt: variables.startedAt,
          completedAt: variables.completedAt,
          customLists: []
        }
      }
    }
    if (status.value === 'offline' && settings.value.offlineSync) {
      debug(`We are offline and offline syncing is enabled, queuing entry update for media ${variables.idMal}`)
      this.mutationQueue.enqueue('entry', variables.idMal, variables, null, this.mutationQueue.getProgressBefore(variables.idMal, variables) ?? variables.episode ?? null, false)
      return entryData
    }
    const result = this.#listPromise.then(async () => {
      const res = await this.malRequest(query, updateData).catch(error => {
        debug(`Failed to update entry for ${variables.idMal}:`, error)
        return { errors: [error] }
      })
      if (res?.error || res?.errors?.length || typeof res?.status !== 'string') return { errors: res?.errors ?? [] }
      if (Number.isFinite(res.num_episodes_watched)) entryData.data.SaveMediaListEntry.progress = res.num_episodes_watched
      setTimeout(() => {
        if (!variables.token) {
          this.getUserLists({ sort: 'list_updated_at' }, true).then(updatedLists => {
            this.userLists.value = Promise.resolve(updatedLists) // awaits before setting the value as it is super jarring to have stuff constantly re-rendering when it's not needed.
          }).catch(error => debug('Failed to refresh user lists after entry update:', error))
        }
      }).unref?.()
      return entryData
    })
    this.#listPromise = result.catch(() => {})
    return await result
  }

  async delete (variables) {
    debug(`Deleting entry for ${variables.idMal}`)

    if (status.value === 'offline' && settings.value.offlineSync) {
      debug(`We are offline and offline syncing is enabled, queuing entry deletion for media ${variables.idMal}`)
      this.mutationQueue.enqueue('delete', variables.idMal, variables, null, null, false)
      return []
    }

    const query = {
      type: 'DELETE',
      path: `anime/${variables.idMal}/my_list_status`,
      token: variables.token,
      refresh_in: variables.refresh_in
    }
    const result = this.#listPromise.then(async () => {
      const res = await this.malRequest(query).catch(error => {
        debug(`Failed to delete entry for ${variables.idMal}:`, error)
        return { errors: [error] }
      })
      if (res !== true) return { errors: res?.errors ?? [] }
      setTimeout(() => {
        if (!variables.token) {
          this.getUserLists({ sort: 'list_updated_at' }, true).then(updatedLists => {
            this.userLists.value = Promise.resolve(updatedLists) // awaits before setting the value as it is super jarring to have stuff constantly re-rendering when it's not needed.
          }).catch(error => debug('Failed to refresh user lists after entry deletion:', error))
        }
      }).unref?.()
      return []
    })
    this.#listPromise = result.catch(() => {})
    return await result
  }

  /**
   * Flush offline mutations against the current userlist for validation.
   * MAL has no isFetchingList race condition so there are never any executed mutations to re-apply, only offline ones to execute.
   */
  async #flushMutationQueue() {
    if (this.#isFlushingMutations) return
    this.#isFlushingMutations = true
    try {
      const lists = (await this.userLists.value)?.data?.MediaList ?? null
      await this.mutationQueue.flush(
        lists,
        async () => {}, // no executed mutations for MAL
        async (mutation) => {
          if (status.value === 'offline') throw new Error('Cannot replay MyAnimeList mutations while offline')
          if (mutation.type === 'entry') {
            const res = await this.entry(mutation.variables)
            if (!res?.data?.SaveMediaListEntry) throw new Error('MyAnimeList entry update failed')
            return res.data.SaveMediaListEntry
          } else if (mutation.type === 'delete') {
            const res = await this.delete(mutation.variables)
            if (res.errors) throw new Error('MyAnimeList entry deletion failed')
          }
        }
      )
    } finally {
      this.#isFlushingMutations = false
    }
  }
}

export const malClient = new MALClient()
