import { codes, getRandomInt, sleep, isValidNumber, getEpisodeCount } from '@/modules/util.js'
import { printError, status, isOffline } from '@/modules/networking.js'
import { anilistClient } from '@/modules/providers/anilist/anilist.js'
import { cache, caches } from '@/modules/cache.js'
import Bottleneck from 'bottleneck'
import Debug from 'debug'
const debug = Debug('ui:episodes')

/*
 * MAL Episode Information
 * Information is fetched from api.tenrai.org.
 */
class Episodes {
    limiter = new Bottleneck({
        reservoir: 60,
        reservoirRefreshAmount: 60,
        reservoirRefreshInterval: 60 * 1000,
        maxConcurrent: 3,
        minTime: 333
    })

    rateLimitPromise = null
    concurrentRequests = new Map()

    constructor() {
        this.limiter.on('failed', async (error, jobInfo) => {
            const info = (await error.json()) || error
            if (await isOffline(info)) throw new Error('Failed making episode request, network is offline... not retrying.')
            if (error.status !== 429) return jobInfo.retryCount >= 1 ? undefined : 2_000

            const time = ((Number(error.headers.get('retry-after')) || 2) + 1) * 1000
            if (!this.rateLimitPromise) this.rateLimitPromise = sleep(time).then(() => { this.rateLimitPromise = null })
            return time
        })
    }

    async getEpisodeData(idMal) {
        if (!idMal) return []
        const page = 1
        const res = await this.requestEpisodes(idMal, page)
        if (res && res.pagination?.has_next_page && res.pagination?.last_visible_page) {
            const lastRes = await this.requestEpisodes(idMal, res.pagination.last_visible_page * 100)
            const arr = lastRes?.data?.map(e => ({
                filler: e.filler,
                recap: e.recap,
                episode_id: e.mal_id, // mal_id is the episode_id in the v4 API very stupid
                title: e.title || e.title_romanji,
                aired: e.aired,
            }))
            return arr || []
        } else {
            return res?.data?.map(e => ({
                filler: e.filler,
                recap: e.recap,
                episode_id: e.mal_id, // mal_id is the episode_id in the v4 API very stupid
                title: e.title || e.title_romanji,
                aired: e.aired,
            })) || []
        }
    }

    async getSingleEpisode(idMal, episode) {
        if (!idMal) return []
        const res = await this.requestEpisodes(idMal, Number(episode || 1) !== 0 ? (episode || 1) : 1)
        const singleEpisode = res?.data?.find(e => (e.mal_id === episode) || (e.mal_id === Number(episode || 1)))
        return singleEpisode ? {
            filler: singleEpisode.filler,
            recap: singleEpisode.recap,
            episode_id: singleEpisode.mal_id, // mal_id is the episode_id in the v4 API very stupid
            title: singleEpisode.title || singleEpisode.title_romanji,
            aired: singleEpisode.aired
        } : []
    }

    // async getKitsuEpisodes(id) {
    //     const mappings = await getKitsuMappings(id)
    //     const kitsuId = mappings?.data?.[0]?.relationships?.data?.id || mappings?.included?.[0]?.id
    //     if (kitsuId) {
    //         return this.requestEpisodes(false, kitsuId, 1)
    //     }
    //     return null
    // }

    async getMedia(idMal) {
        if (!idMal) return []
        return this.requestEpisodes(idMal, 1, true)
    }

    async getAniDBId(idMal) {
        if (!idMal) return null
        const res = await this.requestEpisodes(idMal, 1, 'external')
        return res?.data?.find?.(link => link.name === 'AniDB')?.url?.match(/aid=(\d+)/)?.[1] || null
    }

    handleArray(episodes, fileName) {
        const episodeArray  = (Array.isArray(episodes) && episodes?.length && episodes)
        const fileMatch = !episodeArray && fileName?.match(/(?<!Part\s)(?<!Cour\s)\b(\d+)\s*[-~]\s*(\d+)\b/i)?.slice(1)?.map(n => +n.trim())?.filter(n => isValidNumber(n))
        const episodeParts = episodeArray || (typeof episodes === 'string' && episodes.match(/^\d+\s*~\s*\d+$/) && episodes.split(/~\s*/)?.map(n => +n.trim())?.filter(n => isValidNumber(n))) || (fileMatch?.length && fileMatch)
        if (episodeParts?.length && ((Number(episodeParts[0]) || episodeParts[0]) < (Number(episodeParts[1]) || episodeParts[1]))) return { first: (Number(episodeParts[0]) || episodeParts[0]), last: (Number(episodeParts[1]) || episodeParts[1]) }
        return null
    }

    async requestEpisodes(id, episode, root) {
        const page = Math.ceil(episode / 100)
        const cachedEntry = cache.cachedEntry(caches.QUERY_EPISODES, `${id}:${page}:${root}`, status.value === 'offline')
        if (cachedEntry) return cachedEntry
        else if (status.value === 'offline') return
        if (this.concurrentRequests.has(`${id}:${page}:${root}`)) return this.concurrentRequests.get(`${id}:${page}:${root}`)
        const requestPromise = this.limiter.wrap(async () => {
            await this.rateLimitPromise
            debug(`Fetching Episode ${episode} for ${id} with Page ${page}`)
            let res = {}
            try {
                res = await fetch(`https://api.tenrai.org/v1/anime/${id}${!root ? `/episodes?page=${page}` : root === 'external' ? `/external` : ``}`)
                // res = await fetch(jikan ? `https://api.jikan.moe/v4/anime/${id}${!root ? `/episodes?page=${page}` : ``}` : `https://kitsu.app/api/edge/anime/${id}/episodes`)
            } catch (e) {
                if (!res || res.status !== 404) throw e
            }
            if (!res.ok && (res.status === 429 || res.status === 500)) {
                throw res
            }
            let json = null
            try {
                json = await res.json()
            } catch (error) {
                if (res.ok) this.checkError(error, root === 'external')
            }
            if (!res.ok) {
                if (json) {
                    for (const error of json?.errors || []) {
                        this.checkError(error, true)
                    }
                } else {
                    this.checkError(res, root === 'external')
                }
            }
            return cache.cacheEntry(caches.QUERY_EPISODES, `${id}:${page}:${root}`, {}, json, Date.now() + getRandomInt(1, 3) * 24 * 60 * 60 * 1000)
        })().catch((error) => {
            if (status.value === 'offline' || root !== 'external') {
                debug(`Failed to request episode data for ${id}, returning cached episode data if available`, error)
                const cachedEntry = cache.cachedEntry(caches.QUERY_EPISODES, `${id}:${page}:${root}`, true)
                if (cachedEntry) return cachedEntry
            } else throw new Error(error)
        }).finally(() => {
            this.concurrentRequests.delete(`${id}:${page}:${root}`)
        })
        this.concurrentRequests.set(`${id}:${page}:${root}`, requestPromise)
        return requestPromise
    }

    checkError(error, silent) {
        if (!error || error.status === 404 || error.status === 521) {  // api is likely down, we don't need to spam the user with toasts.
            debug(`Error (API Down): ${error.status || 429} - ${error.message || codes[error.status || 429]}`)
            return
        }
        if (!silent) printError('Episode Fetching Failed', `Failed to fetch tenrai anime episodes!`, error)
    }
}

export const episodesList = new Episodes()

export function getMediaMaxEp(media, playable) {
  if (!media) return 0
  else if (playable) return media.nextAiringEpisode?.episode - 1 || lastAired(media.airingSchedule?.nodes)?.episode || (media.status === 'NOT_YET_RELEASED' ? 0 : media.episodes) || (media.status === 'RELEASING' ? (media.mediaListEntry?.progress ?? 1) : 0)
  return getEpisodeCount(media)
}

export function nextAiring(nodes, variables) {
  const currentTime = new Date()
  return nodes?.filter(node => new Date(variables?.hideSubs ? node.airingAt : (node.airingAt * 1000)) > currentTime)?.sort((a, b) => a.airingAt - b.airingAt)?.shift()
}

export function lastAired(nodes, variables) {
  const currentTime = new Date()
  return nodes?.filter(node => new Date(variables?.hideSubs ? node.airingAt : (node.airingAt * 1000)) < currentTime)?.sort((a, b) => {
    const timeDiff = b.airingAt - a.airingAt
    if (timeDiff !== 0) return timeDiff
    return (b.episode || 0) - (a.episode || 0)
  })?.shift()
}

/**
 * Returns the mapped episode count for a media entry, taking into account the known episode count and any additional information from the mappings.
 * @param media
 * @param mappings
 * @returns {number}
 */
export function getMappedEpisodeCount(media, mappings) {
  const count = mappings?.episodeCount
  const knownCount = media?.episodes
  if (media?.status !== 'FINISHED' || !knownCount || !(count > knownCount)) return count

  if (media.airingSchedule?.nodes?.some(node => node.episode > knownCount) ||
    media.streamingEpisodes?.some(episode => Number(/^Episode (\d+) - /.exec(episode.title)?.[1]) > knownCount)) return count

  const regularEpisodes = Object.entries(mappings.episodes || {}).filter(([key]) => Number.isInteger(Number(key)) && Number(key) > 0)
  // A movie split into streaming parts can legitimately have a much larger episode count.
  const runtimes = regularEpisodes.map(([, episode]) => Number(episode.length || episode.runtime))
  const totalRuntime = runtimes.reduce((sum, runtime) => sum + runtime, 0)
  const splitMovie = media.duration > 0 && regularEpisodes.length === count && runtimes.every(runtime => runtime > 0) &&
    totalRuntime >= media.duration * 0.75 && totalRuntime <= media.duration * 1.25
  if (knownCount === 1 && splitMovie) return count

  // A completed one-episode release mapped to an entire season is suspicious even without dates.
  if (knownCount === 1 && count >= 6) return knownCount

  const end = media.endDate
  if (!end?.year || !end.month || !end.day) return count
  const endTime = Date.UTC(end.year, end.month - 1, end.day)
  const tolerance = 30 * 24 * 60 * 60 * 1_000 // 30 days
  const episodeDate = episode => Date.parse(episode?.airDateUtc || episode?.airdate || episode?.airDate)
  const lastDate = episodeDate(mappings.episodes?.[knownCount])
  const extras = regularEpisodes.filter(([key]) => Number(key) > knownCount)
  // Require a matching final episode and complete evidence that the extras aired after this entry ended.
  if (Math.abs(lastDate - endTime) <= tolerance && extras.length === count - knownCount &&
    extras.every(([, episode]) => episodeDate(episode) > endTime + tolerance)) return knownCount
  return count
}

export function getMappedEpisode(media, mappings, episode) {
  const { episodes, specialCount } = mappings || {}
  const keys = Object.keys(episodes || {})
  const episodeData = episodes?.[episode] || episodes?.[`O${episode}`]
  // Handle mappings edge case where there are two entries with the same episode. This typically happens when a movie or special gets broken up into multiple parts for streaming e.g: https://anilist.co/anime/151384 and https://anilist.co/anime/194884
  if (episode === 1 && specialCount === 0 && episodes?.['1'] && episodes?.['O1'] && (media.format === 'MOVIE' || media.format === 'SPECIAL' || episodeData?.title?.en?.match(/MOVIE/i)) && keys.length > (media.episodes ?? 0) && media.status === 'FINISHED') {
    return episodes[keys[1]]
  }
  return episodeData
}

/**
 * Checks if a series has a zero episode.
 * AniList: 146065, 20657, 21180, 195153.
 * @param media
 * @param existingMappings
 * @returns {Promise<[unknown]|[{title: (string|string|*), thumbnail, length, summary, airingAt: *}]|null>}
 */
export async function hasZeroEpisode(media, existingMappings) { // really wish they could make fetching zero episodes less painful.
  if (!media) return null
  const mappings = existingMappings || (await getAniMappings(media)) || {}
  const hasZeroEpisode = media.streamingEpisodes?.filter((ep) => { const match = (/Episode (\d+(\.\d+)?) - /).exec(ep.title); return match ? Number.isInteger(parseFloat(match[1])) && Number(parseFloat(match[1])) === 0 : false })
  const zeroAsFirstEpisode = /episode\s*0/i.test(mappings?.episodes?.[1]?.title?.en || mappings?.episodes?.[1]?.title?.jp) // The first episode is titled as Episode 0 so this is likely a Prologue, fixes issues with series like `Fate/stay night: Unlimited Blade Works`
  // no clue what fixed Mushoku but this initial part seems to allow 'Episode 0 : Guardian Fits' to properly be mapped to season 2 part 1, ensure when making changes this doesn't appear on season 1 part 1.
  if (hasZeroEpisode?.length > 0 && ((media.episodes >= media.streamingEpisodes?.length) || zeroAsFirstEpisode)) { // TODO: This assumption is risky and needs more testing.
    const title = hasZeroEpisode[0]?.title?.replace('Episode 0 - ', '')
    const prequelId = title?.length > 4 && media.relations?.edges?.find(edge => edge.relationType === 'PREQUEL' && edge.node.format === 'SPECIAL')?.node?.id
    const prequel = prequelId ? await anilistClient.requestMedia(prequelId) : null
    if (!prequel || !Object.values(prequel.title).filter(Boolean).some(_title => _title.toLowerCase().includes(title.toLowerCase()))) {
      return [{...hasZeroEpisode[0], title}]
    }
  }
  if (!(media.episodes && media.episodes === mappings?.episodeCount && media.status === 'FINISHED')) {
    const special = (mappings?.episodes?.S0 || mappings?.episodes?.s0 || mappings?.episodes?.S1 || mappings?.episodes?.s1)
    const firstEpisode = mappings?.episodes?.[1]
    const firstSeason = firstEpisode?.seasonNumber
    const specialDate = Date.parse(special?.airDateUtc || special?.airdate || special?.airDate)
    const firstDate = Date.parse(firstEpisode?.airDateUtc || firstEpisode?.airdate || firstEpisode?.airDate)
    // A special must precede episode 1 of this season; season 0 alone also includes mid-season specials.
    if (mappings?.specialCount > 0 && firstSeason > 0 &&
      special?.airedBeforeEpisodeNumber === 1 && special?.airedBeforeSeasonNumber === firstSeason &&
      !(special?.airedAfterSeasonNumber >= firstSeason) &&
      !(special?.airedAfterEpisodeNumber > 0 && !special?.airedAfterSeasonNumber) &&
      !(specialDate > firstDate)) {
      return [{title: special.title?.en, thumbnail: special.image, length: special.length, summary: special.summary, airingAt: special.airDateUtc}]
    }
  }
  return null
}

const zeroEpisodes = new Map()
export async function checkForZero(media) {
  if (zeroEpisodes.has(`${media?.id}`)) {
      return zeroEpisodes.get(`${media?.id}`)
  }
  const promiseData = (async () => {
    const mappings = await getAniMappings(media)
    if (!mappings) zeroEpisodes.delete(`${media?.id}`)
    return hasZeroEpisode(media, mappings || {})
  })()
  zeroEpisodes.set(`${media?.id}`, promiseData)
  return promiseData
}

// TODO: If data exists from ani.zip but we are lacking some important info, pull from kitsu and merge.
const episodeMetadataMap = new Map()
export async function getEpisodeMetadataForMedia (media) {
  if (episodeMetadataMap.has(`${media?.id}`)) return episodeMetadataMap.get(`${media?.id}`)
  const promiseData = (async () => {
    //const aniMappings = (await getAniMappings(media) || {})?.episodes
    //if (!aniMappings || !Object.keys(aniMappings).length) return kitsuToAniEpisodes(await episodesList.getKitsuEpisodes(media?.id))
    //else return aniMappings
    const mappings = await getAniMappings(media)
    if (!mappings) episodeMetadataMap.delete(`${media?.id}`)
    const episodes = { ...mappings?.episodes }
    for (const key of Object.keys(episodes)) {
      const episode = Number(key.replace(/^O/, ''))
      if (isValidNumber(episode)) episodes[episode] = getMappedEpisode(media, mappings, episode)
    }
    return episodes
  })()
  episodeMetadataMap.set(`${media?.id}`, promiseData)
  return promiseData
}

// function kitsuToAniEpisodes(data) {
//   if (!data?.data) return {}
//   const episodes = {}
//   data.data.forEach((episode) => {
//     const attributes = episode.attributes
//     const episodeNumber = attributes.number
//     if (!episodeNumber) return
//     episodes[episodeNumber] = {
//       episode: episodeNumber.toString(),
//       seasonNumber: attributes.seasonNumber || 1,
//       episodeNumber: episodeNumber,
//       absoluteEpisodeNumber: episodeNumber,
//       title: {
//         en: attributes.canonicalTitle || attributes.titles?.en || null,
//         ja: attributes.titles?.ja || null,
//         "x-jat": attributes.titles?.["x-jat"] || attributes.titles?.ja_jp || null
//       },
//       airDate: attributes.airdate || null,
//       airdate: attributes.airdate || null,
//       length: attributes.length || null,
//       runtime: attributes.length || null,
//       overview: attributes.synopsis || attributes.description || null,
//       summary: attributes.description || attributes.synopsis || null,
//       image: attributes.thumbnail?.original || attributes.thumbnail?.large || null,
//       kitsuId: episode.id
//     }
//   })
//   return episodes
// }

const concurrentRequests = new Map()
export async function getKitsuMappings(anilistID) {
  if (!anilistID) return
  const cachedEntry = cache.cachedEntry(caches.QUERY_MAPPINGS, `kitsu-${anilistID}`, status.value === 'offline')
  if (cachedEntry) return cachedEntry
  else if (status.value === 'offline') return
  if (concurrentRequests.has(`kitsu-${anilistID}`)) return concurrentRequests.get(`kitsu-${anilistID}`)
  const requestPromise = (async () => {
    try {
      let res = {}
      try {
        res = await fetch(`https://kitsu.app/api/edge/mappings?filter[externalSite]=anilist/anime&filter[externalId]=${anilistID}&include=item`)
      } catch (e) {
        if (!res || res.status !== 404) throw e
      }
      if (!res.ok && (res.status === 429 || res.status >= 500)) {
        throw res
      }
      let json = null
      try {
        json = await res.json()
      } catch (error) {
        if (res.ok) checkError(error, 'kitsu')
      }
      if (!res.ok) {
        if (json) {
          for (const error of json?.errors || []) {
            checkError(error, 'kitsu')
          }
        } else {
          checkError(res, 'kitsu')
        }
      }
      const date = new Date()
      const media = cache.getMedia(anilistID)
      const cacheDuration = media?.status === 'FINISHED' && media?.endDate && (date.getFullYear() - media.endDate.year) * 12 + (date.getMonth() + 1 - media.endDate.month) > 12 ? getRandomInt(24, 48) * 60 * 60 * 1_000 : getRandomInt(30, 60) * 60 * 1_000
      return cache.cacheEntry(caches.QUERY_MAPPINGS, `kitsu-${anilistID}`, {}, json, date.getTime() + cacheDuration) // caches currently airing series for 30 to 60 minutes, or 24 to 48 hours for series that finished at least a year ago (its highly unlikely the mappings will change drastically at that point).
    } catch (e) {
      const cachedEntry = cache.cachedEntry(caches.QUERY_MAPPINGS, `kitsu-${anilistID}`, true)
      if (cachedEntry) {
        debug(`Failed to request Kitsu Mappings for ${anilistID}, this is likely due to an outage... falling back to cached data.`)
        return cachedEntry
      }
      else throw e
    }
  })().finally(() => {
    concurrentRequests.delete(`kitsu-${anilistID}`)
  })
  concurrentRequests.set(`kitsu-${anilistID}`, requestPromise)
  return requestPromise
}

let aniRateLimitPromise = null
const aniLimiter = new Bottleneck({
  maxConcurrent: 30,
  minTime: 110
})
aniLimiter.on('failed', async (error, jobInfo) => {
  if (status.value === 'offline') throw new Error('Failed making request to api.ani.zip, network is offline... not retrying')
  if (error.status !== 429) return jobInfo.retryCount >= 1 ? undefined : 2_000
  const time = (Number((error.headers.get('retry-after') || 10)) + 1) * 1_000
  if (!aniRateLimitPromise) aniRateLimitPromise = sleep(time).then(() => { aniRateLimitPromise = null })
  return time
})

const aniRequests = new Map()
export async function getAniMappings(opts, priority = false) {
  const corrections = correctAniMappings(opts)
  opts = corrections.options
  if (!opts?.id && !opts?.idMal) return
  const cacheKey = opts.id ? `ani-${opts.id}` : `mal-${opts.idMal}`
  const cachedEntry = await cache.cachedEntry(caches.QUERY_MAPPINGS, cacheKey, status.value === 'offline')
  if (cachedEntry && (cachedEntry.mappings?.anidb_id || cachedEntry.anidbChecked || status.value === 'offline')) return corrections.apply(cachedEntry)
  else if (status.value === 'offline') return
  const request = async () => {
    await aniRateLimitPromise
    let res
    try {
      res = await fetch(`https://api.ani.zip/v1/episodes?${opts.id ? `anilist_id=${opts.id}` : `mal_id=${opts.idMal}`}`)
      if (res?.status === 404 && opts.id && opts.idMal) res = await fetch(`https://api.ani.zip/v1/episodes?mal_id=${opts.idMal}`)
    } catch (e) {
      if (!res || res.status !== 404) throw e
    }
    if (!res.ok && (res.status === 429 || res.status >= 500)) {
      throw res
    }
    try {
      let json = null
      try {
        json = await res.json()
      } catch (error) {
        if (res.ok) checkError(error, 'ani')
      }
      if (!res.ok) {
        if (json) {
          for (const error of json?.errors || []) {
            checkError(error, 'ani')
          }
        } else {
          checkError(res, 'ani')
        }
      }
      let lookupFailed = false
      if (json && !json.mappings?.anidb_id) {
        const anidbMappings = await getAniDBMappings(opts, json).catch(error => {
          debug(`Failed to find AniDB mappings for ${opts.id || opts.idMal}`, error)
          lookupFailed = true
        })
        json = anidbMappings || { ...(typeof json === 'object' && json), anidbChecked: true }
      }
      const date = new Date()
      const media = opts.id && cache.getMedia(opts.id)
      const cacheDuration = lookupFailed ? 5 * 60 * 1_000 : media?.status === 'FINISHED' && media?.endDate && (date.getFullYear() - media.endDate.year) * 12 + (date.getMonth() + 1 - media.endDate.month) >= 12 ? getRandomInt(24, 72) * 60 * 60 * 1_000 : getRandomInt(2, 6) * 60 * 60 * 1_000
      return cache.cacheEntry(caches.QUERY_MAPPINGS, cacheKey, {}, json, date.getTime() + cacheDuration) // caches currently airing series for 30 to 60 minutes, or 24 to 48 hours for series that finished at least a year ago (its highly unlikely the mappings will change drastically at that point).
    } catch (e) {
      const cachedEntry = cache.cachedEntry(caches.QUERY_MAPPINGS, cacheKey, true)
      if (cachedEntry) {
        debug(`Failed to request Ani mappings for ${opts.id || opts.idMal}, this is likely due to an outage... falling back to cached data.`)
        return cachedEntry
      }
      else throw e
    }
  }
  let pending = aniRequests.get(cacheKey)
  if (!pending) {
    let active = null
    const start = () => (active ??= request().catch(error => { active = null; throw error }))
    pending = { start }
    pending.promise = (priority ? start() : aniLimiter.schedule(start)).catch(error => {
      debug(`Failed to request Ani mappings for ${opts.id || opts.idMal}, returning cached data if available.`, error)
      return cache.cachedEntry(caches.QUERY_MAPPINGS, cacheKey, true)
    }).finally(() => {
      aniRequests.delete(cacheKey)
    })
    aniRequests.set(cacheKey, pending)
  } else if (priority) {
    const queued = pending.promise
    pending.promise = pending.start().catch(() => queued)
  }
  const expiredEntry = priority && await cache.cachedEntry(caches.QUERY_MAPPINGS, cacheKey, true)
  return corrections.apply(expiredEntry || await pending.promise)
}

// Newer and adult series are often missing their AniDB id on ani.zip even though the AniDB entry has episodes.
async function getAniDBMappings(opts, json) {
  const idMal = opts.idMal || json.mappings?.mal_id
  const anidbId = await episodesList.getAniDBId(idMal)
  if (!anidbId) return null
  debug(`No AniDB mapping for ${opts.id || idMal}, using AniDB id ${anidbId} from MAL`)
  const res = await fetch(`https://api.ani.zip/v1/episodes?anidb_id=${anidbId}`)
  if (res.status === 429 || res.status >= 500) throw new Error(`api.ani.zip returned ${res.status}`)
  if (!res.ok) return null
  const { mappings, ...data } = await res.json()
  if (!Object.keys(data.episodes || {}).length) return null
  // MAL can link several entries to one AniDB entry, its episodes may belong to another season.
  if ((mappings?.anilist_id && opts.id && Number(mappings.anilist_id) !== Number(opts.id)) || (mappings?.mal_id && Number(mappings.mal_id) !== Number(idMal))) return null
  const known = Object.fromEntries(Object.entries(json.mappings || {}).filter(([, value]) => value != null))
  return { ...data, mappings: { ...mappings, ...known } }
}

// TODO: Find a better way to handle this instead of hardcoding.
function correctAniMappings(opts) {
  const id = Number(opts?.id)
  return {
    options: id === 210482 ? { ...opts, id: 190327 } : opts,
    apply(mappings) {
      const steelBallRun = id === 190327 || id === 210482
      if (!steelBallRun || !mappings?.episodes) return mappings

      // AniList splits Steel Ball Run after episode 1
      const episodes = Object.fromEntries(Object.entries(mappings.episodes)
        .filter(([key]) => id === 190327 ? key === '1' : Number.isInteger(Number(key)) && Number(key) > 1)
        .map(([key, episode]) => {
          const number = id === 190327 ? key : String(Number(key) - 1)
          return [number, { ...episode, episode: number }]
        }))
      return { ...mappings, episodes, episodeCount: Object.keys(episodes).length, specialCount: 0, episodeOffset: id === 210482 ? 1 : 0 }
    }
  }
}

function checkError(error, type) {
  if (!error || error.status === 404 || error.status === 521) { // api is likely down, we don't need to spam the user with toasts.
    debug(`Error (API Down): ${error.status || 429} - ${error.message || codes[error.status || 429]}`)
    return
  }
  printError('Search Failed', `Failed to fetch the ${type} anime mappings!`, error)
}
