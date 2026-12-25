import { anilistClient, getDistanceFromTitle } from '@/modules/providers/anilist/anilist.js'
import { matchKeys, isValidNumber, sleep } from '@/modules/util.js'
import { hasZeroEpisode } from '@/modules/episodes.js'
import _anitomyscript from 'anitomyscript'
import { cache, mediaCache } from '@/modules/cache.js'
import { settings } from '@/modules/settings.js'
import { status } from '@/modules/networking.js'
import Debug from 'debug'
const debug = Debug('ui:animeresolver')

// TODO: The entirety of anime resolving needs a full rewrite. This code is extremely fragile and hacky..

// utility method for correcting anitomyscript woes for what's needed
export async function anitomyscript(...args) {
  // @ts-ignore
  const res = await _anitomyscript(...args)
  const parseObjs = Array.isArray(res) ? res : [res]
  debug('AnitoMyScript found titles:', JSON.stringify(parseObjs))

  for (const obj of parseObjs) {
    obj.anime_title ??= ''
    // A bare season tag can be one or two digits, so it must stand alone to avoid matching inside a word.
    const seasonMatch = obj.anime_title.match(/S(\d{2})E(\d{2})|(?<![a-z\d])S(\d{1,2})(?![a-z\d])|season-(\d+)/i)
    if (seasonMatch) {
      if (seasonMatch[1] && seasonMatch[2]) {
        obj.anime_season = seasonMatch[1]
        obj.episode_number = seasonMatch[2]
        obj.anime_title = obj.anime_title.replace(/S(\d{2})E(\d{2})/, '')
      } else if (seasonMatch[3]) {
        obj.anime_season = Number(seasonMatch[3])
        obj.anime_title = obj.anime_title.replace(/\s*(?<![a-z\d])S\d{1,2}(?![a-z\d])/i, '')
      } else if (seasonMatch[4]) {
        obj.anime_season = seasonMatch[4]
        obj.anime_title = obj.anime_title.replace(/season-\d+/i, '')
      }
    } else if (Array.isArray(obj.anime_season)) {
      obj.anime_season = obj.anime_season[0]
    }
    const yearMatch = obj.anime_title.match(/ (19[5-9]\d|20\d{2})/)
    if (yearMatch && Number(yearMatch[1]) <= (new Date().getUTCFullYear() + 1)) {
      obj.anime_year = yearMatch[1]
      obj.anime_title = obj.anime_title.replace(/ (19[5-9]\d|20\d{2})/, '')
    }
    obj.anime_title = obj.anime_title.replace(/(?<=\s)-\s*|\s*-(?=\s)/g, '')
    splitAltTitles(obj)
    // Steel Ball Run fix...
    if (/jojo/i.test(obj.file_name || obj.anime_title) && (/steel ball run|\bsbr\b/i.test(obj.file_name || obj.anime_title) || Number(obj.anime_season) === 6)) {
      obj.anime_title = 'JoJo no Kimyou na Bouken: Steel Ball Run'
      delete obj.anime_season
      delete obj.anime_year
    }
    if (Number(obj.anime_season) > 1) obj.anime_title += ' S' + Number(obj.anime_season)
    const oavSuffix = /\s*\(?(?<![\p{L}\p{M}\p{N}_])oav\)?\s*$/iu
    if ((!obj.anime_type || ((Array.isArray(obj.anime_type) ? obj.anime_type[0] : obj.anime_type).toUpperCase()).includes('OAV')) && oavSuffix.test(obj.anime_title)) {
      obj.anime_title = obj.anime_title.replace(oavSuffix, '')
      addAnimeType(obj, 'OAV')
    }
    if (obj.file_name?.match(/(^|[\s()[\]\-_])NCED($|[\s()[\]\-_])/i)) addAnimeType(obj, 'NCED')
    if (obj.file_name?.match(/(^|[\s()[\]\-_])NCOP($|[\s()[\]\-_])/i)) addAnimeType(obj, 'NCOP')
    if (obj.file_name && /(^|\s|[[(-_])trailer(?=$|\s|[\]))-_])/i.test(obj.file_name)) addAnimeType(obj, 'Trailer')
  }
  debug('AnitoMyScript corrected titles:', JSON.stringify(parseObjs))
  return parseObjs
}

const NOT_ALT_TITLE = /^(?:\d+|tv|movie|ova|oav|ona|specials?|uncensored|dub(?:bed)?|batch|weekly)$|\b(?:season|part|cour)\b/i

/**
 * Moves alternate titles out of the parsed title into anime_title_alt, so searches use one title and matching can still use the others.
 * Handles "Title (Alt)", "Title / Alt / Alt" and a file name ending in "| Alt".
 * @param {import('anitomyscript').AnitomyResult & { anime_title_alt?: string[] }} obj
 */
function splitAltTitles(obj) {
  const unbracketed = (obj.file_name || '').replace(/\([^()]*\)|\[[^[\]]*]/g, ' ').replace(/\([^()]*\)|\[[^[\]]*]/g, ' ')
  const alternatives = unbracketed.split(/\s\|\s/).slice(1)
  let [title, ...slashTitles] = obj.anime_title.split(/\s\|\s/)[0].split(/\s+\/\s+/)
  alternatives.push(...slashTitles)
  const parenthesized = title.match(/^(.+?)\s*\(([^()]+)\)$/)
  if (parenthesized && !NOT_ALT_TITLE.test(parenthesized[2].trim())) {
    title = parenthesized[1]
    alternatives.push(parenthesized[2])
  }
  obj.anime_title = title.trim()
  const altTitles = [...new Set(alternatives.map(alt => alt.replace(/\s+/g, ' ').trim()))].filter(alt => alt.length > 1 && alt !== obj.anime_title)
  if (altTitles.length) obj.anime_title_alt = altTitles
}

function addAnimeType(obj, newType) {
  if (!obj.anime_type) obj.anime_type = newType
  else if (Array.isArray(obj.anime_type) && !obj.anime_type.some(type => type.toUpperCase() === newType.toUpperCase())) obj.anime_type.push(newType)
  else if (typeof obj.anime_type === 'string' && obj.anime_type.toUpperCase() !== newType.toUpperCase()) obj.anime_type = [obj.anime_type, newType]
}

const postfix = {
  1: 'st', 2: 'nd', 3: 'rd'
}

const TYPE_FORMATS = { TV: ['TV', 'TV_SHORT'], MOVIE: ['MOVIE'], OVA: ['OVA'], OAV: ['OVA'], ONA: ['ONA'], SPECIAL: ['SPECIAL'] }

/**
 * @param {string} title
 * @returns {string}
 */
function normalizeTitle(title) {
  return String(title).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[×✕]/g, 'x').replace(/&/g, ' and ').replace(/[^\p{L}\p{M}\p{N}]+/gu, '')
}

const TITLE_KEYS = ['title.userPreferred', 'title.english', 'title.romaji', 'title.native', 'synonyms']

// The most AniList title searches one parsed title may use.
const MAX_TITLE_SEARCHES = 3

/**
 * Plays nice with small anime titles.
 * @param {string} title
 * @returns {number}
 */
function titleThreshold(title) {
  return title.length > 15 ? 0.2 : title.length > 9 ? 0.15 : 0.1
}

/**
 * Removes release type tags, which AniList titles rarely contain. AniList only returns media containing every searched word, so a leftover tag returns nothing.
 * "Special" is only removed in parentheses because it starts real titles like "Special A".
 * @param {string} title
 * @returns {string}
 */
function stripTypeTags(title) {
  return title.replace(/\((?:tv|movie|ova|oav|ona|special)\)/giu, ' ').replace(/(?<![\p{L}\p{M}\p{N}_])(?:the\s+(?=movie))?(?:tv|movie|ova|oav|ona)(?![\p{L}\p{M}\p{N}_])/giu, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * Whether the users adult content setting allows this media.
 * @param {import('@/modules/providers/anilist/al.d.ts').Media} media
 * @returns {boolean}
 */
function isAllowedMedia(media) {
  if (media.isAdult && settings.value.adult === 'none') return false
  return !(media.genres?.includes('Hentai') && settings.value.adult !== 'hentai')
}

/** @type {WeakMap<object, Set<string>>} */
const normalizedTitles = new WeakMap()

/**
 * @param {import('@/modules/providers/anilist/al.d.ts').Media} media
 * @returns {Set<string>}
 */
function getNormalizedTitles(media) {
  let titles = normalizedTitles.get(media)
  if (!titles) {
    titles = new Set([...Object.values(media.title || {}), ...(media.synonyms || [])].filter(title => typeof title === 'string').map(normalizeTitle).filter(Boolean))
    normalizedTitles.set(media, titles)
  }
  return titles
}

export default new class AnimeResolver {
  // name: media cache from title resolving
  animeNameCache = {}

  /** @type {Map<string, Promise<void>>} */
  #searching = new Map()

  /** @type {Map<string, string>} */
  #adultOnly = new Map()

  /**
   * @param {string} key
   * @returns {boolean}
   */
  #isAdultOnly(key) {
    return this.#adultOnly.get(key) === settings.value.adult
  }

  /**
   * @param {import('anitomyscript').AnitomyResult} obj
   * @returns {string}
   */
  getCacheKeyForTitle(obj) {
    let key = obj.anime_title
    if (obj.anime_year) key += obj.anime_year
    if (obj.release_information) key += obj.release_information
    return key
  }

  /**
   * Changes S2 into 2nd Season and Season 2, otherwise this will have accuracy issues. S1 is removed.
   * @param {string} title
   * @returns {string[]}
   */
  seasonTitles(title) {
    const seasonMatch = title.match(/ S(\d+)/)
    if (!seasonMatch) return [title]
    const season = Number(seasonMatch[1])
    if (season === 1) return [title.replace(/ S(\d+)/, '')]
    const ordinal = season % 100 >= 11 && season % 100 <= 13 ? 'th' : postfix[season % 10] || 'th'
    return [title.replace(/ S(\d+)/, ` ${season}${ordinal} Season`), title.replace(/ S(\d+)/, ` Season ${season}`)]
  }

  /**
   * @param {string} title
   * @returns {string[]}
   */
  alternativeTitles(title) {
    const titles = new Set(this.seasonTitles(title))
    let modified = [...titles][0]

    // remove - :
    const hasPunctuation = /[-:]/.test(modified)
    /** @param {string} value */
    const removePunctuation = value => hasPunctuation ? value.replace(/[-:]/g, '').replace(/ {2,}/, ' ') : value
    if (hasPunctuation) titles.add(removePunctuation(modified))

    // remove (TV)
    const tvMatch = modified.match(/\(tv\)/i)
    if (tvMatch) {
      modified = modified.replace(/\(tv\)/i, '')
      titles.add(removePunctuation(modified))
    }

    // Remove parenthesized and standalone media tags
    for (const tag of ['movie', 'ova', 'oav', 'ona']) {
      const parenthesizedTag = new RegExp(String.raw`\(${tag}\)`, 'i')
      const standaloneTag = new RegExp(String.raw`(?<![\p{L}\p{M}\p{N}_])${tag}(?![\p{L}\p{M}\p{N}_])`, 'iu')
      const stripped = modified.replace(parenthesizedTag, '').replace(standaloneTag, '')
      if (stripped !== modified) {
        modified = stripped
        titles.add(removePunctuation(modified))
      }
    }
    modified = removePunctuation(modified)

    // Remove Episode Titles identified by -
    const splitMatch = title.match(/\s+-\s+/)
    if (splitMatch) {
      titles.add(title.split(/\s+-\s+/)[0].trim())
    }

    // Detect and add alternate title within parentheses
    const multiTitleMatch = modified.match(/^(.+?)\s*\((.+?)\)$/)
    if (multiTitleMatch) {
      const [, mainTitle, altTitle] = multiTitleMatch
      titles.add(mainTitle.trim())
      titles.add(altTitle.trim())
    }

    // Remove numbers with spaces
    // Numbers joined to letters, like the ordinal in "23rd Season", are kept.
    const numbersMatch = modified.match(/\s?\d{2,}(?:\s?\d{2,})*(?![\p{L}\d])\s?/gu)
    if (numbersMatch) {
      modified = modified.replace(/\s?\d{2,}(?:\s?\d{2,})*(?![\p{L}\d])\s?/gu, ' ')
      titles.add(modified)
    }
    return [...new Set([...titles].map(title => title.replace(/\s+/g, ' ').trim()))].filter(Boolean)
  }

  /**
   * Resolves titles from the media cache before any API search.
   * Matching is strict because the cache only holds part of AniList, so a loose match could pick a cached prequel, sequel or remake over the real media.
   * A title resolves only when its normalized form equals a title or synonym of exactly one eligible cached media.
   *
   * @param {import('anitomyscript').AnitomyResult[]} parseObjects
   * @returns {import('anitomyscript').AnitomyResult[]} The parse objects that are still unresolved.
   */
  matchCachedTitles(parseObjects) {
    /** @type {Map<string, { obj: import('anitomyscript').AnitomyResult, titles: string[], formats: string[] }>} */
    const wanted = new Map()
    for (const obj of parseObjects) {
      const key = this.getCacheKeyForTitle(obj)
      if (this.animeNameCache[key] || wanted.has(key)) continue
      const types = [obj.anime_type ?? []].flat().map(type => String(type).toUpperCase())
      if (!types.every(type => TYPE_FORMATS[type])) continue // Unknown release types are left to the API.
      // The format check below enforces the parsed type, so its tag can also be dropped from the title.
      const baseTitle = this.cleanFileName(obj.anime_title)
      const untagged = types.reduce((title, type) => title.replace(new RegExp(String.raw`\s*\(?(?<![\p{L}\p{M}\p{N}_])${type}(?![\p{L}\p{M}\p{N}_])\)?`, 'iu'), ' ').trim(), baseTitle)
      const titles = [...new Set([baseTitle, untagged, ...(obj.anime_title_alt || [])])].flatMap(title => this.seasonTitles(title)).flatMap(title => obj.release_information?.length > 0 ? [`${title} ${obj.release_information}`, title] : [title])
      wanted.set(key, { obj, titles: [...new Set(titles.map(normalizeTitle))].filter(title => title.length >= 3), formats: types.flatMap(type => TYPE_FORMATS[type]) })
    }
    if (!wanted.size) return parseObjects

    const searched = new Set([...wanted.values()].flatMap(({ titles }) => titles))
    /** @type {Map<string, import('@/modules/providers/anilist/al.d.ts').Media[]>} */
    const found = new Map()
    for (const media of Object.values(mediaCache?.value || {})) {
      if (!media?.id || !media.title || media.status === 'CANCELLED' || media.format === 'MUSIC' || !isAllowedMedia(media)) continue
      for (const title of getNormalizedTitles(media)) {
        if (searched.has(title)) found.set(title, [...(found.get(title) || []), media])
      }
    }

    for (const [key, { obj, titles, formats }] of wanted) {
      for (const title of titles) {
        const matches = [...new Map((found.get(title) || []).filter(media => {
          if (formats.length && !formats.includes(media.format)) return false
          if (obj.anime_year && Number(media.seasonYear ?? media.startDate?.year) !== Number(obj.anime_year)) return false
          if (Number(obj.anime_season) > 1 && !media.relations?.edges?.some(edge => edge.relationType === 'PREQUEL')) return false
          return true
        }).map(media => [media.id, media])).values()]
        if (matches.length > 1) {
          debug(`Cache match for ${title} is ambiguous between ${matches.map(media => media.id).join(', ')}, searching instead`)
          break
        }
        if (matches.length === 1) {
          this.animeNameCache[key] = matches[0]
          debug(`Cache match: ${obj.anime_title} -> ${matches[0].id}: ${matches[0].title?.userPreferred}`)
          break
        }
      }
    }
    return parseObjects.filter(obj => !this.animeNameCache[this.getCacheKeyForTitle(obj)])
  }

  /**
   * Resolves parsed titles and stores them in animeNameCache.
   * A strict cache match runs first, then as few AniList title searches as possible, then a looser match against the media cache.
   * @param {import('anitomyscript').AnitomyResult[]} parseObjects
   */
  async findAnimesByTitle(parseObjects) {
    if (!parseObjects.length) return
    parseObjects = this.matchCachedTitles(parseObjects)
    for (const obj of parseObjects) {
      const key = this.getCacheKeyForTitle(obj)
      if (this.animeNameCache[key] || this.#isAdultOnly(key)) continue
      const titles = [...new Set([obj.anime_title, ...(obj.anime_title_alt || [])].flatMap(title => this.alternativeTitles(this.cleanFileName(title))))]
      const result = status.value.match(/offline/i) ? 'error' : await this.searchTitles(obj, key, titles)
      if (result === 'error') this.matchLooseCachedTitle(obj, key, titles)
      if (!this.animeNameCache[key] && !this.#isAdultOnly(key)) await this.fallbackCachedTitle(obj, key, titles)
    }
  }

  /**
   * Builds the AniList searches for a parsed title, most specific first.
   * Variants that only differ in season wording, punctuation or year share one search, because pickTitleMatch compares every variant against the results.
   * @param {import('anitomyscript').AnitomyResult} obj
   * @returns {string[]}
   */
  titleQueries(obj) {
    const cleanTitle = this.cleanFileName(obj.anime_title)
    const title = stripTypeTags(cleanTitle) || cleanTitle
    const seasonAliases = this.seasonTitles(title)
    const candidates = [seasonAliases[0]]
    if (/ S\d+/.test(title)) candidates.push(title.replace(/ S\d+/, '')) // the whole franchise, to compare seasons locally
    for (const altTitle of obj.anime_title_alt || []) candidates.push(stripTypeTags(this.cleanFileName(altTitle)) || altTitle)
    candidates.push(...this.alternativeTitles(title).filter(alternative => !seasonAliases.includes(alternative)))
    /** @type {Map<string, string>} */
    const queries = new Map()
    for (const candidate of candidates) {
      const normalized = normalizeTitle(candidate)
      if (normalized.length >= 3 && !queries.has(normalized)) queries.set(normalized, candidate.trim())
    }
    return [...queries.values()].slice(0, MAX_TITLE_SEARCHES)
  }

  /**
   * Picks the best search result for a parsed title.
   * A match must pass isVerified for one of the title variants. A parsed year prefers media from that year, and on a tie non-adult media is preferred.
   * @param {import('anitomyscript').AnitomyResult} obj
   * @param {string[]} titles
   * @param {import('@/modules/providers/anilist/al.d.ts').Media[]} media
   * @returns {{ media?: import('@/modules/providers/anilist/al.d.ts').Media, adultOnly: boolean, closest?: { media: import('@/modules/providers/anilist/al.d.ts').Media, distance: number } }}
   */
  pickTitleMatch(obj, titles, media) {
    const normalized = new Set(titles.map(normalizeTitle))
    let best = null
    let closest = null
    let hiddenExact = false
    for (const entry of media) {
      const verified = titles.some(title => this.isVerified(entry, { ...obj, anime_title: title }, TITLE_KEYS, titleThreshold(title)))
      if (!isAllowedMedia(entry)) {
        hiddenExact ||= verified && [...getNormalizedTitles(entry)].some(title => normalized.has(title))
        continue
      }
      const distance = Math.min(...titles.map(title => getDistanceFromTitle(entry, title).lavenshtein)) + (entry.isAdult ? 0.5 : 0)
      if (!closest || distance < closest.distance) closest = { media: entry, distance }
      if (!verified) continue
      const score = distance + (obj.anime_year && Number(entry.seasonYear ?? entry.startDate?.year) !== Number(obj.anime_year) ? 1_000 : 0)
      if (!best || score < best.score) best = { media: entry, score }
    }
    return { media: best?.media, adultOnly: !best && hiddenExact, closest }
  }

  /**
   * Searches AniList for a parsed title, stopping at the first search with a verified match.
   * @param {import('anitomyscript').AnitomyResult} obj
   * @param {string} key
   * @param {string[]} titles
   * @returns {Promise<'resolved' | 'unresolved' | 'error'>}
   */
  async searchTitles(obj, key, titles) {
    let closest = null
    for (const query of this.titleQueries(obj)) {
      const res = await anilistClient.searchTitle(query)
      if (!res?.data) {
        if (closest) break
        return 'error'
      }
      const match = this.pickTitleMatch(obj, titles, res.data.Page?.media?.filter(Boolean) || [])
      if (match.media) {
        this.animeNameCache[key] = match.media
        debug(`Found ${key} as ${match.media.id}: ${match.media.title?.userPreferred}`)
        return 'resolved'
      }
      if (match.adultOnly) {
        this.#adultOnly.set(key, settings.value.adult)
        debug(`${key} only matches media hidden by the adult setting, marking it as failed`)
        return 'resolved'
      }
      if (match.closest && (!closest || match.closest.distance < closest.distance)) closest = match.closest
    }
    if (!closest) return 'unresolved'
    // keep the closest unverified result so resolveFileAnime can still try its season and manual checks.
    this.animeNameCache[key] = closest.media
    debug(`Found ${key} as unverified ${closest.media.id}: ${closest.media.title?.userPreferred}`)
    return 'resolved'
  }

  /**
   * Matches a title against the media cache by edit distance. Used while offline or when AniList fails.
   * Works pretty well but has edge cases that cause it to choose incorrect media, primarily issues with sequel series like Shield Hero.
   * @param {import('anitomyscript').AnitomyResult} obj
   * @param {string} key
   * @param {string[]} titles
   */
  matchLooseCachedTitle(obj, key, titles) {
    debug('Detected that AniList API is down or network is offline, attempting to resolve titles from cache.')
    for (const title of titles) {
      for (const year of obj.anime_year ? [obj.anime_year, undefined] : [undefined]) {
        const candidates = []
        for (const media of Object.values(mediaCache.value)) {
          const scoredMedia = getDistanceFromTitle(media, title)
          if (scoredMedia?.lavenshtein != null) candidates.push(scoredMedia)
        }
        candidates.sort((a, b) => a.lavenshtein - b.lavenshtein)
        const media = candidates.slice(0, 25).find(media => this.isVerified(media, { anime_title: title, anime_year: year }, TITLE_KEYS, title.length > 15 ? 0.15 : title.length > 9 ? 0.1 : 0.05))
        if (media) {
          this.animeNameCache[key] = media
          debug(`Cache hit: ${title} -> ${media?.id}: ${media?.title?.userPreferred}`)
          return
        }
      }
    }
  }

  /**
   * Recovers a title that no search resolved from the media cache, using the fuzzy offline search.
   * @param {import('anitomyscript').AnitomyResult} obj
   * @param {string} key
   * @param {string[]} titles
   */
  async fallbackCachedTitle(obj, key, titles) {
    for (const title of titles) {
      if (title.trim().length < 3) continue
      for (const year of obj.anime_year ? [obj.anime_year, undefined] : [undefined]) {
        await sleep(0) // Let input and rendering run between titles in a feed batch.
        const res = await anilistClient.fallbackSearch({
          search: title,
          year,
          isAdult: settings.value.adult === 'none' ? false : undefined,
          status_not: 'CANCELLED',
          genre_not: settings.value.adult !== 'hentai' ? ['Hentai'] : [],
          sort: 'SEARCH_MATCH',
          perPage: Math.max(Object.keys(mediaCache.value || {}).length, 1)
        })
        const media = res.data.Page.media.find(media => this.isVerified(media, { ...obj, anime_title: title }, TITLE_KEYS, titleThreshold(title)))
        if (media) {
          this.animeNameCache[key] = media
          debug(`Cache hit after title search: ${title} -> ${media.id}: ${media.title?.userPreferred}`)
          return
        }
      }
    }
  }

  /**
   * @param {number} id
   */
  async getAnimeById(id) {
    if (!id) return null
    const cachedMedia = cache.getMedia(id)
    if (cachedMedia?.id && cachedMedia.title && cachedMedia.relations) return cachedMedia // partial media, like from recommendations, is fetched again
    const res = await anilistClient.searchIDSingle({ id })
    return res.data.Media
  }

  async findAndCacheTitle(fileName, findAnime = true) {
    const parseObjs = await anitomyscript(fileName)
    const TYPE_EXCLUSIONS = ['ED', 'ENDING', 'NCED', 'NCOP', 'OP', 'OPENING', 'PREVIEW', 'PV']

    /** @type {Record<string, import('anitomyscript').AnitomyResult>} */
    const uniq = {}
    /** @type {Set<Promise<void>>} */
    const pending = new Set()
    for (const obj of parseObjs) {
      const key = this.getCacheKeyForTitle(obj)
      if (key in this.animeNameCache || this.#isAdultOnly(key)) continue // skip already resolved
      if (obj.anime_type && TYPE_EXCLUSIONS.includes((Array.isArray(obj.anime_type) ? obj.anime_type[0] : obj.anime_type).toUpperCase())) continue // skip non-episode media
      if (this.#searching.has(key)) pending.add(this.#searching.get(key)) // another call is already searching this title
      else uniq[key] = obj
    }
    if (!findAnime) return parseObjs
    const keys = Object.keys(uniq)
    const search = keys.length ? this.findAnimesByTitle(Object.values(uniq)) : null
    for (const key of keys) this.#searching.set(key, search)
    try {
      await Promise.all([search, Promise.allSettled(pending)])
    } finally {
      for (const key of keys) if (this.#searching.get(key) === search) this.#searching.delete(key)
    }
    return parseObjs
  }

  /**
   * Fixes issues with awful file names from groups like ToonsHub.
   * Because.They.Cant.Take.Two.Seconds.To.Design.A.Better.Name.Scheme.
   *
   * @param fileName Array or fileNames or a single fileName to be cleansed.
   * @returns {*}
   */
  cleanFileName(fileName) {
    const cleanName = (name) => {
      // Preserve specific patterns
      name = name
        .replace(/\b\d+(?:\.\d+)?\s*(?:fps|khz)\b/gi, '')
        .replace(/\b(8|10|12)[ ._]+bit\b/gi, '$1bit')
        .replace(/\b(AAC|DDP|FLAC|DTS)[\s._]+(\d\.\d)\b/gi, '$1$2')
        .replace(/\b(?:AAC|FLAC|DDP?|(?:E-?)?AC-?3|DTS)(?:[ ._-]+(?:HD|MA|LC|HE))*[ ._]*\d\.\d(?:\.\d)?(?:ch)?\b/gi, value => value.replaceAll('.', '<<DECIMAL>>'))
        .replace(/(?<![\w.])\d+\.\d+(?:\.\d+)?(?:ch)?(?!\w|\.\d)/gi, value => value.replaceAll('.', '<<DECIMAL>>'))
        .replace(/\b([A-Za-z]{3,4}\d)\.(\d)\b/g, '<<AUDIO-$1-$2>>')   // For AAC2.0, DDP2.0, etc.
        .replace(/\b(H|X)\.(\d{3})\b/gi, '<<RES-$1-$2>>')              // For H.264, H.265, X.265, etc.
        .replace(/\b5\.1\b/g, '<<CHANNEL-5-1>>')                      // For 5.1 channels
        .replace(/\bFLAC5\.1\b/g, '<<AUDIO-FLAC-5-1>>')               // For FLAC5.1
        .replace(/\bVol\.(\d+)\b/g, '<<VOL-$1>>')                     // For Vol. followed by any digits

      // Remove file extensions and replace all remaining periods with spaces
      name = name.replace(/\.(mkv|mp4|avi|mov|wmv|flv|webm|m4v|mpeg|mpg|3gp|ogg|ogv)$/i, '').replace(/[._]/g, ' ')

      // Fix common naming issues, the unfortunate depression of horribly named releases. Please don't be like them, do better.
      name = name
        .replace(/\s*part\s*1\+2/i, '') // Primary Misfit of Demon King fix.
        .replace(/\bMULTI (?:audio|subs?)\b/gi, '') // Dot separated names like Title.Movie.2025.MULTI.audio otherwise leave "MULTI audio" in the title.
        .replace(/Link Click (Season\s*3|S\s*3|\s*03)/i, 'Link Click: Bridon Arc') // Link Click S3 fix.
        .replace(/Symphogear G (Season\s*2|S\s*2|\s*02)/i, 'Symphogear G') // Symphogear S2 fix. No you are not playing Season 2 of Symphogear G, why would you name it S2EXX but include the actual title.. that just makes it Season 1, aka "Symphogear G".
        .replace(/Symphogear GX (Season\s*3|S\s*3|\s*03)/i, 'Symphogear GX') // Symphogear S3 fix.... see above.
        .replace(/Symphogear AXZ (Season\s*4|S\s*4|\s*04)/i, 'Symphogear AXZ') // Symphogear S4 fix.... see above.
        .replace(/Symphogear XV (Season\s*5|S\s*5|\s*05)/i, 'Symphogear XV') // Symphogear S5 fix.... see above.
        .replace(/Kiss X Sis|KissXSis/i, 'Kiss×Sis') // Kiss X Sis fix, Anilist is weird using Unicode characters, not a release groups fault.
        .replace(/Steins_Gate|Steins Gate/i, 'Steins;Gate') // Fix for certain Steins;Gate series being strict about the semicolon.
        .replace(/Code Geass Movie 01|Code Geass Movie 1/i, 'Code Geass: Lelouch of the Rebellion I - Initiation') // Fix for bad Code Geass releases labeling Movie 1 as Rebellion I.
        .replace(/Code Geass Movie 02|Code Geass Movie 2/i, 'Code Geass: Lelouch of the Rebellion II - Transgression') // Fix for bad Code Geass releases labeling Movie 2 as Rebellion II.
        .replace(/Code Geass Movie 03|Code Geass Movie 3/i, 'Code Geass: Lelouch of the Rebellion III - Glorification') // Fix for bad Code Geass releases labeling Movie 3 as Rebellion III.
      if (name.match(/Steins;Gate/i) && name.match(/Movie/i)) name = (/Steins;Gate 0/i.test(name) ? name.replace(/Steins;Gate 0/i, 'Steins;Gate 0:') : name.replace(/Steins;Gate/i, 'Steins;Gate:')).replace(/The Movie/i, '').replace(/Movie/i, '') // Steins;Gate movies are very sensitive when resolving.
      if (name.match(/Steins;Gate/i) && name.match(/Divide|β|Beta/i)) name = name.replace(/23β|23 β|23\(β\)|23 \(β\)|β|23Beta|23 Beta|Open the Missing Link|Divide By Zero/i, 'Kyoukaimenjou No Missing Link - Divide By Zero').replace(/Episode 23|23|Episode/i, '') // Steins;Gate 23β incorrectly detects as Episode 23 of the main series, we need to use the full Romaji name.
      if (name.match(/Code Geass /i) && !name.match(/Lelouch|Dakkan|Dakken|Rozé|Roze|Rose|Movie|Akito|Recapture/i)) name = name.replace(/Code Geass/i, 'Code Geass: Hangyaku No Lelouch') // fixes the main series being detected as the Spin-off (alternative) series.
      if (name.match(/Kanchigai no Atelier Meister/i) && !name.match(/Mini|Short|Eiyuu|Party/i)) name = name.replace(/Kanchigai no Atelier Meister/i, 'The Unaware Atelier Meister') // stupid fix to prevent the Mini Anime from being fetched due to egregiously long romaji name in the TV series.
      if (name.match(/Prince/i) && name.match(/Tennis/i)) name = name.replace(/new /i, '') // Prince of Tennis fix.
      if (name.match(/Mobile Suit Z /i)) name = name.replace(/ Z /i, ' Zeta ') // Mobile Suit Zeta Gundam fix.
      if (name.match(/Kaijuu 8-gou/i) && name.match(/Mission Recon/i)) name = name.replace(/- Mission Recon| -Mission Recon|Mission Recon/i, '').replace(/Kaijuu 8-gou/i, 'Kaiju No. 8: Mission Recon') // Kaiju No. 8: Mission Recon fix...
      if (name.match(/Seishun Buta Yarou wa Bunny Girl Senpai no Yume wo Minai|Rascal Does Not Dream of Bunny Girl Senpai|AoButa /i) && name.match(/Season\s*2|S\s*0?2/i)) name = name.replace(/Seishun Buta Yarou wa Bunny Girl Senpai no Yume wo Minai|Rascal Does Not Dream of Bunny Girl Senpai|AoButa /i, 'Rascal Does Not Dream of Santa Claus').replace(/Season\s*2|S\s*0?2/gi, '') // Stupid fix for primarily stupid English release groups, you should use the actual name of the series here not the parent name... this is technically not a season 2, it's a sequel to a movie.
      if (name.match(/Hero/i) && name.match(/Academia/i) && !name.match(/FINAL/i) && name.match(/S8|S08|Season 8|Season 08/i)) name = name.replace(/Academia/i, 'Academia FINAL SEASON').replace(/S8|S08|Season 8|Season 08/i, '') // My Hero Academia FINAL SEASON fix...
      if (name.match(/Intai Shitai (Part|Cour) 2/i)) name = name.replace(/Intai Shitai (Part|Cour) 2/i, 'Intai Shitai 2') // Let This Grieving Soul Retire Cour 2 fix...
      if (name.match(/Soul Retire Part 2/i)) name = name.replace(/Soul Retire Part 2/i, 'Soul Retire Cour 2') // Let This Grieving Soul Retire Cour 2 fix...
      if (name.match(/Hikuidori: Ushuu Boro Tobi-gumi|Hikuidori Ushuu Boro Tobi-gumi|Hikuidori - Ushuu Boro Tobi-gumi|Hikuidori ~Ushuu Boro Tobi-gumi~/i)) name = name.replace(/Hikuidori: Ushuu Boro Tobi-gumi|Hikuidori Ushuu Boro Tobi-gumi|Hikuidori - Ushuu Boro Tobi-gumi|Hikuidori ~Ushuu Boro Tobi-gumi~/i, 'Hikuidori') // Oedo Fire Slayer The Legend of Phoenix fix...

      // TODO: We can likely remove the manual title corrections below. Our fuzzy match appears to cover these issues.
      if (/Ranma/i.test(name)) name = name.replace('1-2', '1/2').replace('1_2', '1/2').replace('1 2', '1/2').replace('½', '1/2') // Ranma 1/2 fix
      name = name.replace(/PANTY AND STOCKING/i, 'PANTY & STOCKING') // PANTY & STOCKING fix.
      if (name.match(/Yami Healer/i) && !name.match(/Isshun|Shiteita|Yakutatazu|Tsuihou|Sareta|Toshite|Tanoshiku/i)) name = name.replace(/Yami Healer/i, 'Isshun de Chiryou Shiteita no ni Yakutatazu to Tsuihou Sareta Tensai Chiyushi, Yami Healer Toshite Tanoshiku Ikiru') // stupid fix for a synonym that doesn't exist with The Brilliant Healer's New Life in the Shadows...
      if (name.match(/Mugen Gacha/i) && !name.match(/Shinjiteita|Nakamatachi|Korosarekaketa|Fukushuu|Unlimited|Backstabbed|Backwater|Dungeon|Revenge/i)) name = name.replace(/Mugen Gacha/i, `My Gift Lvl 9999 Unlimited Gacha: Backstabbed in a Backwater Dungeon, I'm Out for Revenge!`) // My Gift Lvl 9999 Unlimited Gacha fix.
      if (name.match(/Gintama[: ]/i) && name.match(/3-nen|Z-gumi|Ginpachi/i) && !name.match(/Tuuuunnn/i)) name = name.replace(/Gintama[: ]?/i, '') // Mr. Ginpachi's Zany Class fix.
      if (name.match(/Living/i) && name.match(/Otaku/i) && name.match(/NEET Kunoichi/i)) name = name.replace(/ an /i, ' a ') // I'm Living With a Otaku NEET Kunoichi?! fix for release groups like ToonsHub using Engrish...
      if (name.match(/Toukutsu Ou/i)) name = name.replace(/Toukutsu Ou/i, 'Tomb Raider King') // Tomb Raider King fix...
      if (name.match(/Yoroi Shin Den Samurai Troopers/i)) name = name.replace(/Yoroi Shin Den Samurai Troopers/i, 'Yoroi-Shinden Samurai Troopers') // Yoroi-Shinden Samurai Troopers fix...
      if (name.match(/Tai-Ari deshita. Ojousama wa Kakutou Game nante Shinai/i)) name = name.replace(/Tai-Ari deshita. Ojousama wa Kakutou Game nante Shinai/i, 'Young Ladies Don\'t Play Fighting Games') // Young Ladies Don't Play Fighting Games fix...
      if (name.match(/Suterare Seijo no Isekai/i) && (name.match(/Gohan Tabi/i) || !name.match(/Kakure Skill/i))) name = name.replace(/Gohan Tabi/i, 'Gohantabi').replace('Gohan Tabi', 'Gohan Tabi: Kakure Skill de Camping Car wo Shoukan shimashita') // The Forsaken Saintess and her Foodie Roadtrip in Another World fix...
      if (name.match(/Futsutsuka na Akujo dewa/i)) name = name.replace(/Futsutsuka na Akujo dewa/i, 'Futsutsuka na Akujo de wa') // Though I Am an Inept Villainess fix...
      if (name.match(/wa Tensei shitemo Kenka ga Shitai/i)) name = name.replace(/Hanaorisan/i, 'Hanaori-san').replace(/Hanaori san/i, 'Hanaori-san').replace(/Hanaori-san wa Tensei shitemo Kenka ga Shitai/i, 'Hanaori-san Still Wants to Fight in the Next Life') // Hanaori-san Still Wants to Fight in the Next Life fix...
      if (name.match(/All Works Maid/i) && !name.match(/Heroine/i) && !name.match(/Seijo/i) && !name.match(/Saint/i)) name = name.replace(/All Works Maid/i, 'Heroine? Seijo? Iie, All Works Maid desu (Ko)!') // Heroine? Saint? No, I'm an All-Works Maid fix...
      // END OF TITLE CORRECTIONS

      // fix incorrect marker patterns to prevent them from being detected as episode count...
      name = name
        .replace(/H 264/i, 'H.264')
        .replace(/H 265/i, 'H.265')
        .replace(/MPEG 2/i, 'MPEG-2')
        .replace(/MPEG 4/i, 'MPEG-4')
        .replace(/AVC 1/i, 'AVC1')
        .replace(/\s*2\.0/i, '2.0')
        .replace(/\s*5\.0/i, '5.0')
        .replace(/\s*5\.1/i, '5.1')

      // Restore preserved patterns by converting markers back
      name = name
        .replace(/<<AUDIO-([A-Za-z]{3,4}\d)-(\d)>>/g, '$1.$2')        // For AAC2.0, DDP2.0, etc.
        .replace(/<<RES-([HX])-(\d{3})>>/gi, '$1.$2')                  // For H.264, H.265, X.265, etc.
        .replace(/<<CHANNEL-5-1>>/g, '5.1')                           // For 5.1 channels
        .replace(/<<AUDIO-FLAC-5-1>>/g, 'FLAC5.1')                    // For FLAC5.1
        .replace(/<<VOL-(\d+)>>/g, 'Vol.$1')                          // For Vol. followed by any digits

      // Remove extra spaces (collapse multiple spaces into one)
      return name.replaceAll('<<DECIMAL>>', '.').replace(/\s+/g, ' ').trim()
    }
    return typeof fileName === 'string' ? cleanName(fileName) : fileName?.map(name => cleanName(name))
  }

  /**
   * Checks if any of the media titles matches the parsed anime title.
   *
   * @param {Object} parseObj - The parsed object containing details about the anime episode (e.g., title, episode number).
   * @param {Object} media - The media object that contains data about the anime (e.g., title, episodes, format).
   * @param {string[]} titleKeys - The list of title keys to match against when verifying media (e.g., 'title.english', 'title.userPreferred').
   * @param {number} threshold - The threshold value to use when comparing titles for similarity (0 to 1 scale).
   *
   * @returns {boolean} If any of the media titles matches the parsed anime title.
   */
  isVerified(media, parseObj, titleKeys, threshold) {
    // Edge case: prevent "Golden Time" movie from being misidentified as the TV series.
    if (String(parseObj?.episode_number).replace(/^0+/, '') === '1' && /Golden Time/i.test(parseObj?.anime_title) && media?.format === 'MOVIE') return false

    // Fail if the release year doesn't match (Must be the expected year or later)
    if (parseObj?.anime_year && media?.seasonYear < Number(parseObj?.anime_year)) return false

    // Fail if anime_type is ONA or OVA and the matched media isn't that format.
    if (parseObj.anime_type?.length) {
      const types = parseObj.anime_type ? (Array.isArray(parseObj.anime_type) ? parseObj.anime_type : [parseObj.anime_type]).map(type => String(type).toUpperCase()) : []
      if (types.includes('ONA') && media?.format !== 'ONA') return false
      if (types.includes('OVA') && media?.format !== 'OVA') return false
    }

    // A type tag that agrees with the media format is not part of the title, e.g. "Koe no Katachi (Movie)".
    const formatTag = { MOVIE: 'movie', OVA: 'ova|oav', ONA: 'ona', TV: 'tv', TV_SHORT: 'tv', SPECIAL: 'special' }[media?.format]
    if (formatTag && parseObj?.anime_title) parseObj = { ...parseObj, anime_title: parseObj.anime_title.replace(new RegExp(String.raw`\s*\((?:${formatTag})\)`, 'i'), '').trim() }

    // Prepare title variations for matching
    const baseTitle = parseObj?.anime_title?.replace(/S\d+|season-\d+/gi, '')?.trim()
    const hasSeason = matchKeys(media, 'Season', titleKeys, threshold)
    const seasonNumber = Number(parseObj?.anime_season)
    const isMultiSeason = parseObj?.anime_season && (seasonNumber > 1)

    // Build title variations to check
    const titleVariations = []

    // Variation 1: Title with season if applicable
    if (!isMultiSeason || !hasSeason) titleVariations.push(parseObj?.anime_title)
    else titleVariations.push(`${baseTitle} Season ${seasonNumber}`)

    // Variation 2: Title with season (if season exists)
    const seasonSuffix = (hasSeason && parseObj?.anime_season) ? ` Season ${seasonNumber}` : ''
    titleVariations.push(`${baseTitle}${seasonSuffix}`)

    // Titles often spell the season out, like "Second Season".
    const seasonWord = isMultiSeason && ['Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'][seasonNumber - 2]
    if (seasonWord) titleVariations.push(`${baseTitle} ${seasonWord} Season`)

    // Variation 3: Title with inline season number (relaxed threshold)... if prequel doesn't exist but sequel does there is something seriously wrong.
    if (isMultiSeason) {
      if (matchKeys(media, parseObj?.anime_title?.replace(/S\d+|season-\d+/gi, `Season ${seasonNumber}`), titleKeys, 0.3)) return true
      else if (!this.findEdge(media, 'PREQUEL')?.node && this.findEdge(media, 'SEQUEL')?.node) return false
    }

    // Check that anime_title "semi-loosely" exists in the resolved media.
    return titleVariations.some(title => matchKeys(media, title, titleKeys, threshold))
  }

  // ~~TODO~~ (LIKELY DONE VIA OUR NEW ZERO EPISODE HANDLING): anidb aka true episodes need to be mapped to anilist episodes a bit better, shit like mushoku offsets caused by episode 0's in between seasons
  // TODO: attempt to map series missing from anilist by searching myanimelist, example; 69: Itsuwari no Bishou
  /**
   * Resolves anime metadata from a given file name.
   * @param {string | string[]} fileName
   * @returns {Promise<any[]>}
   */
  async resolveFileAnime(fileName) {
    if (!fileName) return [{}]
    let parseObjs
    try {
      parseObjs = await this.findAndCacheTitle(this.cleanFileName(fileName))
    } catch (error) {
      debug('Failed to parse or look up anime titles:', error)
      if (Array.isArray(fileName)) return Promise.all(fileName.map(async name => (await this.resolveFileAnime(name))[0]))
      return [{ parseObject: { file_name: fileName, anime_title: fileName }, failed: true }]
    }
    const fileAnimes = []
    for (let parseObj of parseObjs) {
      if (this.#isAdultOnly(this.getCacheKeyForTitle(parseObj))) {
        debug(`Failed to resolve ${parseObj.anime_title}, it only matches media hidden by the adult setting`)
        fileAnimes.push({ episode: !Array.isArray(parseObj.episode_number) && isValidNumber(Number(parseObj.episode_number)) ? Number(parseObj.episode_number) : parseObj.episode_number, season: parseObj.anime_season ? Number(parseObj.anime_season) : 1, parseObject: parseObj, media: undefined, failed: true })
        continue
      }
      let failed = false
      let episode
      let media = this.animeNameCache[this.getCacheKeyForTitle(parseObj)]
      try {
        // A first season cannot be a later one, so walk its sequels to the parsed season. Prequel movies and specials do not count as seasons.
        if (Number(parseObj.anime_season) > 1 && ['TV', 'TV_SHORT'].includes(media?.format) && !media.relations?.edges?.some(edge => edge.relationType === 'PREQUEL' && ['TV', 'TV_SHORT', 'ONA', 'OVA'].includes(edge.node?.format))) {
          media = await this.resolveBySeason(media, parseObj)
          debug(`Walked from a first season to season ${Number(parseObj.anime_season)} for ${parseObj.anime_title}: ${media?.id}:${media?.title?.userPreferred}`)
        }
        const threshold = parseObj?.anime_title?.length > 15 ? 0.2 : parseObj?.anime_title?.length > 9 ? 0.15 : 0.1 // play nice with small anime titles
        const titleKeys = ['title.userPreferred', 'title.english', 'title.romaji', 'title.native', 'synonyms']
        const needsVerification = !media || ![parseObj.anime_title, ...(parseObj.anime_title_alt || [])].some(title => this.isVerified(media, { ...parseObj, anime_title: title }, titleKeys, threshold))
        // resolve episode, if movie, dont.
        let zeroEpisode = await hasZeroEpisode(media)
        let maxep = (media?.nextAiringEpisode?.episode || media?.episodes) - (zeroEpisode ? 1 : 0)
        debug(`Resolving ${parseObj?.anime_title} ${parseObj?.episode_number} ${maxep} ${media?.title?.userPreferred} ${media?.format} verified:${!needsVerification}`)
        if ((media?.format !== 'MOVIE' || maxep) && parseObj.episode_number) {
          if (Array.isArray(parseObj.episode_number)) {
            // is an episode range
            if (Number(parseObj.episode_number[0]) === 1) {
              debug('Range starts at 1')
              // if it starts with #1 and overflows then it includes more than 1 season in a batch, cant fix this cleanly, name is parsed per-file basis so this shouldn't be an issue
              episode = `${Number(parseObj.episode_number[0])} ~ ${Number(parseObj.episode_number[1])}`
              if (needsVerification) {
                const mediaSearch = (await this.manualMediaSearch(parseObj, maxep, media, titleKeys, threshold))
                media = mediaSearch.media
                episode = isValidNumber(mediaSearch.episode) ? Math.abs(mediaSearch.episode) : isValidNumber(episode) ? Math.abs(episode) : episode
                failed = mediaSearch.failed || (isValidNumber(mediaSearch.episode) && Number(mediaSearch.episode) < 0) || failed
              }
            } else {
              if (maxep && Number(parseObj.episode_number[1]) > maxep) {
                const result = await this.findResult(parseObj, maxep, 0, media, titleKeys, threshold)
                parseObj = result.parseObj
                media = result.media
                episode = isValidNumber(result.episode) ? Math.abs(result.episode) : !result.failed && /^[1-9]/.test(result.episode) ? result.episode : episode
                failed = result.failed || (isValidNumber(result.episode) && Number(result.episode) < 0) || failed
              } else {
                // cant find ep count or range seems fine
                episode = `${Number(parseObj.episode_number[0])} ~ ${Number(parseObj.episode_number[1])}`
                if (needsVerification) {
                  const mediaSearch = (await this.manualMediaSearch(parseObj, maxep, media, titleKeys, threshold))
                  media = mediaSearch.media
                  episode = isValidNumber(mediaSearch.episode) ? Math.abs(mediaSearch.episode) : isValidNumber(episode) ? Math.abs(episode) : episode
                  failed = mediaSearch.failed || (isValidNumber(mediaSearch.episode) && Number(mediaSearch.episode) < 0) || failed
                }
              }
            }
          } else {
            let offset = 0
            // media is missing! Likely a horribly named title for a sequel... try fetching the root.
            if (needsVerification) {
              debug(`Media failed to resolve, attempting to fetch root media for ${parseObj.anime_title}`)
              const parseNew = await this.findAndCacheTitle(parseObj.anime_title.replace(/S\d+(E\d+)?/, ''))
              media = this.animeNameCache[this.getCacheKeyForTitle(parseNew[0])]
              zeroEpisode = await hasZeroEpisode(media)
              maxep = (media?.nextAiringEpisode?.episode || media?.episodes) - (zeroEpisode ? 1 : 0)
              offset = (-(media?.episodes || media?.nextAiringEpisode?.episode)) || 0
            }
            if ((maxep && Number(parseObj.episode_number) > maxep) || (offset !== 0 && maxep && Number(parseObj.episode_number) <= maxep)) {
              const result = await this.findResult(parseObj, maxep, offset, media, titleKeys, threshold)
              parseObj = result.parseObj
              media = result.media
              episode = isValidNumber(result.episode) ? Math.abs(result.episode) : isValidNumber(episode) ? Math.abs(episode) : episode
              failed = result.failed || (isValidNumber(result.episode) && Number(result.episode) < 0) || failed
            } else {
              // cant find ep count or episode seems fine
              episode = Number(parseObj.episode_number)
              if (needsVerification) {
                const mediaSearch = (await this.manualMediaSearch(parseObj, maxep, media, titleKeys, threshold))
                media = mediaSearch.media
                episode = isValidNumber(mediaSearch.episode) ? Math.abs(mediaSearch.episode) : isValidNumber(episode) ? Math.abs(episode) : episode
                failed = mediaSearch.failed || (isValidNumber(mediaSearch.episode) && Number(mediaSearch.episode) < 0) || failed
              }
            }
          }
        } else if (needsVerification) {
          const mediaSearch = (await this.manualMediaSearch(parseObj, maxep, media, titleKeys, threshold))
          media = mediaSearch.media
          episode = isValidNumber(mediaSearch.episode) ? Math.abs(mediaSearch.episode) : isValidNumber(episode) ? Math.abs(episode) : episode
          failed = mediaSearch.failed || (isValidNumber(mediaSearch.episode) && Number(mediaSearch.episode) < 0) || failed
        }
      } catch (error) {
        failed = true
        debug(`Failed to resolve ${parseObj.file_name || parseObj.anime_title}:`, error)
      }
      debug(`${failed || !(media?.title?.userPreferred) ? `Failed to resolve` : `Resolved`} ${parseObj.anime_title} ${parseObj.episode_number} ${episode} ${media?.id}:${media?.title?.userPreferred}`)
      const guessedEpisode = isValidNumber(episode) ? episode : episode || (isValidNumber(parseObj.episode_number) ? parseObj.episode_number : parseObj.episode_number ? parseObj.episode_number : media?.episodes === 1 ? 1 : media?.format === 'MOVIE' && (media?.episodes ?? 0) <= 1 ? 1 : null)
      fileAnimes.push({
        episode: isValidNumber(guessedEpisode) ? Math.abs(guessedEpisode) === 0 && media?.episodes === 1 ? 1 : Math.abs(guessedEpisode) : guessedEpisode,
        ...(!media || media?.format !== 'MOVIE' || parseObj?.anime_season ? { season: parseObj?.anime_season ? Number(parseObj.anime_season) : 1 } : {}),
        parseObject: parseObj,
        media,
        failed: failed || !(media?.title?.userPreferred) || (isValidNumber(guessedEpisode) && Number(guessedEpisode) < 0)
      })
    }
    return fileAnimes
  }

  /**
   * Resolves and returns the appropriate media and episode details by checking for prequels and handling episode ranges.
   * Attempts to fetch the root media if necessary and verifies against the provided `parseObj` and `media`.
   *
   * @param {Object} parseObj - The parsed object containing details about the anime episode (e.g., title, episode number).
   * @param {number} maxep - The maximum episode number available for the media, used to validate episode range.
   * @param {number} offset - The offset to adjust for episode numbering discrepancies (e.g., for sequels or side stories).
   * @param {Object} media - The media object that contains data about the anime (e.g., title, episodes, format).
   * @param {string[]} titleKeys - The list of title keys to match against when verifying media (e.g., 'title.english', 'title.userPreferred').
   * @param {number} threshold - The threshold value to use when comparing titles for similarity (0 to 1 scale).
   *
   * @returns {Object} An object containing the resolved `parseObj`, `media`, `episode`, and a `failed` flag indicating resolution success or failure.
   */
  async findResult(parseObj, maxep, offset, media, titleKeys, threshold) {
    const prequel = await this.findPrequel(parseObj, offset, media, titleKeys, threshold)
    const defaults = { parseObj, media }
    if (prequel.result.failed) {
      const handleEp = await this.handleEpisode(parseObj, maxep, offset, media, prequel, titleKeys, threshold)
      defaults.parseObj = handleEp.parseObj
      defaults.media = handleEp.media
      defaults.episode = handleEp.episode
      prequel.result.ignore = !handleEp.failed
      prequel.result.failed = handleEp.failed
    }
    if (!prequel.result.ignore) {
      if (this.isVerified(prequel.result.rootMedia, parseObj, titleKeys, threshold)) {
        debug(`Found rootMedia for ${parseObj.anime_title}: ${prequel.result.rootMedia?.id}:${prequel.result.rootMedia?.title?.userPreferred} from ${media.id}:${media.title?.userPreferred}`)
        const episode = Array.isArray(parseObj.episode_number) ? `${Number(parseObj.episode_number[0] - (parseObj.episode_number[1] - prequel.result.episode))} ~ ${Number(prequel.result.episode)}` : (prequel.result.episode !== parseObj.episode_number && prequel.result.failed ? parseObj.episode_number : prequel.result.episode)
        const results = {
          parseObj,
          media: prequel.result.rootMedia,
          episode,
          failed: prequel.result.failed || false
        }
        if (results.failed) debug(`Failed to resolve ${parseObj.anime_title} ${parseObj.episode_number} ${media?.title?.userPreferred}`)
        return results
      } else return { parseObj, ...(await this.manualMediaSearch(parseObj, maxep, media, titleKeys, threshold)) }
    }
    return defaults
  }

  /**
   * Attempts to resolve the root media for an anime, starting at Season 1 (S1) instead of Season 2 or an OVA,
   * which may be caused by parsing errors or incorrect title usage.
   * This function checks for possible prequels or parent series to correctly identify the root media and adjust episode numbering accordingly.
   * If a season is already specified accurately, it avoids unnecessary prequel resolution.
   *
   * @param {Object} parseObj - The parsed object containing details about the anime episode (e.g., title, episode number).
   * @param {number} offset - The offset to adjust episode numbering (e.g., for sequels or side stories).
   * @param {Object} media - The media object that contains data about the anime (e.g., title, episodes, format).
   * @param {string[]} titleKeys - The list of title keys to match against when verifying media (e.g., 'title.english', 'title.userPreferred').
   * @param {number} threshold - The threshold value to use when comparing titles for similarity (0 to 1 scale).
   *
   * @returns {Object} An object containing the resolved media and episode details, along with an indication of whether a prequel was found.
   */
  async findPrequel(parseObj, offset, media, titleKeys, threshold) {
    const prequel = !parseObj.anime_season && (this.findEdge(media, 'PREQUEL')?.node || ((media.format === 'OVA' || media.format === 'ONA') && this.findEdge(media, 'PARENT')?.node))
    debug(`Prequel ${prequel?.id}:${prequel?.title?.userPreferred}`)
    const root = prequel && (await this.resolveSeason({ media: await this.getAnimeById(prequel.id), force: true, offset })).media
    debug(`Root ${root?.id}:${root?.title?.userPreferred}`)
    // check that anime_title is similar to the resolved media title, if it's not then we likely already are at the root level... resolves issues with niche series like MF GHOST.
    let isRoot = false
    if (!root || (root && !this.isVerified(root, parseObj, titleKeys, threshold))) {
      debug(`Detected incorrect Root for ${parseObj?.anime_title}, assuming the title is already root from ${media.id}:${media.title?.userPreferred}`)
      isRoot = true
    }
    // value bigger than episode count
    return { result: (await this.resolveSeason({ media: (!isRoot ? root : media) || media, episode: Number(Array.isArray(parseObj.episode_number) ? parseObj.episode_number[1] : parseObj.episode_number), increment: !parseObj.anime_season && !isRoot ? null : true, offset: !parseObj.anime_season && !isRoot ? 0 : offset })), isRoot, root }
  }

  /**
   * Handles the resolution of an episode, especially in cases where episode numbers are missing, invalid, or require adjustment.
   * Attempts to resolve the correct episode by checking if the episode number is out of range or if the media is part of a sequel.
   * Will fetch a new media or episode resolution if necessary, and uses manual search as a last resort.
   *
   * @param {Object} parseObj - The parsed object containing details about the anime episode (e.g., title, episode number).
   * @param {number} maxep - The maximum episode number available for the media, used to validate episode range.
   * @param {number} offset - The offset to adjust for episode numbering discrepancies (e.g., for sequels or side stories).
   * @param {Object} media - The media object that contains data about the anime (e.g., title, episodes, format).
   * @param {boolean} prequel - The prequel object contains isRoot indicating if the current media is the root (first season or main series), and the root media reference.
   * @param {string[]} titleKeys - The list of title keys to match against when verifying media (e.g., 'title.english', 'title.userPreferred').
   * @param {number} threshold - The threshold value to use when comparing titles for similarity (0 to 1 scale).
   *
   * @returns {Object} An object containing the resolved `media`, `parseObj`, `episode`, and a `failed` flag indicating resolution success or failure.
   */
  async handleEpisode(parseObj, maxep, offset, media, prequel, titleKeys, threshold) {
    debug(`Attempting last ditch effort for failed result ${parseObj.anime_title}: ${media?.id}:${media?.title?.userPreferred}.`)
    const episodeNumber = Array.isArray(parseObj.episode_number) ? parseObj.episode_number[1] : parseObj.episode_number
    if (parseObj.anime_season) {
      const result = await this.resolveSeason({ media: (!prequel.isRoot ? prequel.root : media) || media, episode: Number(episodeNumber), offset })
      if (!result.failed) return { ...result, parseObj }
    }
    if ((episodeNumber > maxep) || (episodeNumber < 0)) {
      debug(`Detected that the episode number ${episodeNumber} is ${(episodeNumber > maxep) ? `greater than the expect max ${maxep} episode(s)` : `is a negative number`} assuming the actual episode number is in the title for [${parseObj.anime_title}]...`)
      const parseNew = await this.findAndCacheTitle(parseObj.anime_title.replace(/S\d+(E\d+)?/, ''))
      const probeMedia = this.animeNameCache[this.getCacheKeyForTitle(parseNew[0])]
      if ((parseNew[0]?.episode_number < maxep) && probeMedia && this.isVerified(probeMedia, parseNew[0], titleKeys, threshold)) {
        debug(`Found media and proper episode for ${parseObj.anime_title}: ${probeMedia?.id}:${probeMedia?.title?.userPreferred}:E${parseNew[0]?.episode}, the episode title was likely being weird by starting with a numerical value.`)
        return { media: probeMedia, parseObj: parseNew[0], episode: Number(parseNew[0]?.episode_number) }
      }
    }
    return { ...(await this.manualMediaSearch(parseObj, maxep, media, titleKeys, threshold)), parseObj }
  }

  /**
   * Attempts to find alternate media titles through a manual search to resolve issues with episode numbers or media matching.
   * This is typically a last-ditch effort when automatic resolution fails, often resolving issues such as incorrect episode counts
   * or mismatched titles (e.g., for series like Misfit of a Demon King).
   *
   * @param {Object} parseObj - The parsed object containing details about the anime episode (e.g., title, episode number).
   * @param {number} maxep - The maximum episode number available for the media, used to validate episode range.
   * @param {Object} media - The media object that contains data about the anime (e.g., title, episodes, format).
   * @param {string[]} titleKeys - The list of title keys to match against when verifying media (e.g., 'title.english', 'title.userPreferred').
   * @param {number} threshold - The threshold value to use when comparing titles for similarity (0 to 1 scale).
   *
   * @returns {Object} An object containing the resolved `media` object, and a `failed` flag indicating whether the manual search was successful.
   */
  async manualMediaSearch(parseObj, maxep, media, titleKeys, threshold) {
    debug(`Attempting final attempt to manual search for failed result ${parseObj.anime_title}: ${media?.id}:${media?.title?.userPreferred}.`)
    const titles = new Set()
    const multiTitleMatch = parseObj.anime_title.match(/^(.+?)\s*\((.+?)\)$/)
    if (multiTitleMatch) {
      titles.add(multiTitleMatch[1].trim())
      // A parenthesized type tag like (Movie) is not an alternate title.
      if (!/^(?:movie|ova|oav|ona|tv|special)$/i.test(multiTitleMatch[2].trim())) titles.add(multiTitleMatch[2].trim())
    }
    titles.add(parseObj.anime_title)
    const excludedFormats = parseObj.anime_season ? ['OVA', ...((Number(parseObj.anime_season) > 1) ? ['MOVIE'] : [])] : []
    for (const title of titles) {
      const search = await anilistClient.searchTitle(this.seasonTitles(stripTypeTags(title) || title)[0])
      if (search?.data?.Page?.media) {
        for (const searchMedia of search.data.Page.media) {
          if (!searchMedia || searchMedia.id === media?.id || excludedFormats.includes(searchMedia.format) || !isAllowedMedia(searchMedia)) continue
          if (this.isVerified(searchMedia, {...parseObj, anime_title: title}, titleKeys, threshold)) {
            debug(`Found media from manual search for ${parseObj.anime_title}:${parseObj.anime_season}:${parseObj.episode_number}: ${searchMedia?.id}:${searchMedia?.title?.userPreferred} while ignoring the original compound ${media?.id}:${media?.title?.userPreferred}, this is likely correct...`)
            if (parseObj.anime_season > 1) return { media: await this.resolveBySeason(searchMedia, parseObj) }
            else if (searchMedia.status === 'FINISHED' && parseObj.episode_number > searchMedia.episodes) return (await this.findPrequel(parseObj, 0, searchMedia, titleKeys, threshold))?.result
            else return { media: searchMedia }
          }
        }
      }
    }
    const episodeNumber = Array.isArray(parseObj.episode_number) ? parseObj.episode_number[1] : parseObj.episode_number
    return { media, failed: !((episodeNumber > maxep) && (media?.status === 'RELEASING')) }
  }

  /**
   * @param {import('@/modules/providers/anilist/al.d.ts').Media} media
   * @param {string} type
   * @param {string[]} [formats]
   * @param {boolean} [skip]
   */
  findEdge(media, type, formats = ['TV', 'TV_SHORT'], skip) {
    let res = media.relations?.edges?.find(edge => {
      if (edge.relationType === type) {
        return formats.includes(edge.node.format)
      }
      return false
    })
    // this is hit-miss
    if (!res && !skip && type === 'SEQUEL') res = this.findEdge(media, type, ['TV', 'TV_SHORT', 'ONA', 'OVA'], true)
    return res
  }

  // note: this doesn't cover anime which uses partially relative and partially absolute episode number, BUT IT COULD!
  /**
   * @param {{ media: import('@/modules/providers/anilist/al.d.ts').Media , episode?:number, force?:boolean, increment?:boolean, offset?: number, rootMedia?: import('@/modules/providers/anilist/al.d.ts').Media }} opts
   * @returns {Promise<{ media: import('@/modules/providers/anilist/al.d.ts').Media, episode: number, offset: number, increment: boolean, rootMedia: import('@/modules/providers/anilist/al.d.ts').Media, failed?: boolean }>}
   */
  async resolveSeason(opts) {
    // media, episode, increment, offset, force
    if (!opts.media || !(opts.episode || opts.force)) throw new Error('No episode or media for season resolve!')

    let { media, episode, increment, offset = 0, rootMedia = opts.media, force } = opts

    const zeroEpisode = await hasZeroEpisode(media)
    const rootHighest = (rootMedia.nextAiringEpisode?.episode || rootMedia.episodes) - (zeroEpisode ? 1 : 0)

    const prequel = !increment && this.findEdge(media, 'PREQUEL')?.node
    const sequel = !prequel && (increment || increment == null) && this.findEdge(media, 'SEQUEL')?.node
    const edge = prequel || sequel
    increment = increment ?? !prequel

    if (!edge) {
      const obj = { media, episode: episode - offset, offset, increment, rootMedia, failed: true }
      if (!force) debug(`Failed to resolve season ${media.id}:${media.title.userPreferred} ${episode} ${increment} ${offset} ${rootMedia.id}:${rootMedia.title.userPreferred}`)
      return obj
    }
    media = await this.getAnimeById(edge.id)

    const highest = media.nextAiringEpisode?.episode || media.episodes

    const diff = episode - (highest + offset)
    offset += increment ? rootHighest : highest
    if (increment) rootMedia = media

    // force marches till end of tree, no need for checks
    if (!force && diff <= rootHighest) {
      episode -= offset
      return { media, episode, offset, increment, rootMedia }
    }

    return this.resolveSeason({ media, episode, increment, offset, rootMedia, force })
  }

  /**
   * Attempts to get the ROOT of a series, then fetches the prequels until the desired anime season is reached.
   * This isn't great but there really isn't any other options to do this without eating up our limited queries, the manual search is a last resort so this shouldn't happen regularly.
   *
   * @param media - The current media that is being handled.
   * @param parseObj - The parsed object containing details about the anime episode (e.g., title, episode number).
   * @param sequelNumber - How far from root we are.
   * @param root - If we are calculating FROM root.
   * @returns {Promise<{media: import('@/modules/providers/anilist/al.d.ts').Media}>}
   */
  async resolveBySeason(media, parseObj, sequelNumber = 0, root = false) {
    if (!parseObj?.anime_season) return media
    if (root) {
      const sequel = this.findEdge(media, 'SEQUEL')?.node
      return sequel && (Number(parseObj.anime_season) !== sequelNumber) ? await this.resolveBySeason(await this.getAnimeById(sequel.id), parseObj, sequelNumber + 1, true) : media
    } else {
      const prequel = this.findEdge(media, 'PREQUEL')?.node
      return prequel ? await this.resolveBySeason(await this.getAnimeById(prequel.id), parseObj, 0, false) : await this.resolveBySeason(media, parseObj, 1, true)
    }
  }
}()
