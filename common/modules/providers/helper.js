import { alToken, malToken, sync, isAuthorized, profiles, getProfileKey, swapProfiles } from '@/modules/settings.js'
import { anilistClient } from '@/modules/providers/anilist/anilist.js'
import { COMMON } from '@/modules/bridge.js'
import { clientID, malClient } from '@/modules/providers/myanimelist/myanimelist.js'
import { malDubs } from '@/modules/anime/animedubs.js'
import { mediaCache } from '@/modules/cache.js'
import { resetAnimeProgress } from '@/modules/anime/animeprogress.js'
import { readNotification } from '@/modules/notification/manager.js'
import { codes, matchKeys, isValidNumber, sanitiseObject, getFuzzyDate } from '@/modules/util.js'
import { getMediaMaxEp, hasZeroEpisode } from '@/modules/episodes.js'
import { toast } from '@/modules/lib/toast.js'
import Debug from 'debug'
const debug = Debug('ui:helper')

export default class Helper {

  static statusName = {
    CURRENT: 'Watching',
    PLANNING: 'Planning',
    COMPLETED: 'Completed',
    PAUSED: 'Paused',
    DROPPED: 'Dropped',
    REPEATING: 'Rewatching'
  }

  static sortMap(sort) {
    switch (sort) {
      case 'UPDATED_TIME_DESC':
        return 'list_updated_at'
      case 'STARTED_ON_DESC':
        return 'list_start_date_nan' // doesn't exist, therefore we use custom logic.
      case 'FINISHED_ON_DESC':
        return 'list_finish_date_nan' // doesn't exist, therefore we use custom logic.
      case 'PROGRESS_DESC':
        return 'list_progress_nan' // doesn't exist, therefore we use custom logic.
      case 'USER_SCORE_DESC':
        return 'list_score'
    }
  }

  static airingMap(status) {
    switch (status) {
      case 'finished_airing':
        return 'FINISHED'
      case 'currently_airing':
        return 'RELEASING'
      case 'not_yet_aired':
        return 'NOT_YET_RELEASED'
    }
  }

  static getClient() {
    return alToken ? anilistClient : malClient
  }

  static getUser() {
    return (alToken || malToken)?.viewer?.data?.Viewer
  }

  static getScoreFormat() {
    return alToken?.viewer?.data?.Viewer?.mediaListOptions?.scoreFormat
  }

  static getUserAvatar() {
    return this.getUser()?.avatar?.large || this.getUser()?.avatar?.medium || this.getUser()?.picture
  }

  static isUserSort(variables) {
    return !!this.sortMap(variables?.sort)
  }

  static userLists(variables) {
    return (!this.isUserSort(variables) || variables.sort === 'UPDATED_TIME_DESC')
        ? this.getClient().userLists.value
        : this.getClient().getUserLists({sort: (alToken ? variables.sort : this.sortMap(variables.sort))})
  }

  static async entry(media, variables) {
    let res
    const isRepeating = media?.mediaListEntry?.status === 'REPEATING'
    // reset progress for series if we start a new rewatch.
    if (media && variables.status === 'REPEATING' && !isRepeating) resetAnimeProgress(media.id)
    if (!variables.token) {
      res = await this.getClient().entry(variables)
      if (res?.data?.SaveMediaListEntry) {
        mediaCache.update((currentCache) => ({ ...currentCache, [media.id]: { ...currentCache[media.id], mediaListEntry: res?.data?.SaveMediaListEntry } }))
        readNotification({
          id: media.id,
          episode: res?.data?.SaveMediaListEntry?.progress,
          episodes: media.episodes
        })
      }
    } else {
      if (variables.anilist) {
        res = await anilistClient.entry(variables)
      } else {
        res = await malClient.entry(variables)
      }
    }
    return res
  }

  static async delete(media, variables) {
    let res
    if (!variables.token) {
      res = await this.getClient().delete(variables)
      if (!res.errors) mediaCache.update((currentCache) => ({ ...currentCache, [media.id]: { ...currentCache[media.id], mediaListEntry: undefined } }))
    } else {
      if (variables.anilist) {
        res = await anilistClient.delete(variables)
      } else {
        res = await malClient.delete(variables)
      }
    }
    return res
  }

  static async updateEntry(filemedia) {
    // check if values exist
    if (filemedia.media && isAuthorized()) {
      const { media, failed } = filemedia
      await this.getClient().userLists.value?.catch(() => {})
      const cachedMedia = await anilistClient.requestMedia(media?.id)
      debug(`Checking entry for ${cachedMedia?.title?.userPreferred}`)

      debug(`Media viability: ${cachedMedia?.status}, is from failed resolve: ${failed}`)
      if (failed) {
        toast.error('Failed to Update Progress', {
          description: 'The currently playing media failed to be identified, episode progress will not be updated... You can fix this in the File Manager.',
          duration: 9000
        })
        return
      }
      if (cachedMedia.status === 'CANCELLED') return // allow for not yet released as sometimes anilist is slow at updating or a few episodes were potentially leaked.

      // check if media can even be watched, ex: it was resolved incorrectly
      // some anime/OVA's can have a single episode, or some movies can have multiple episodes
      const zeroEpisode = await hasZeroEpisode(cachedMedia)
      const singleEpisode = ((!cachedMedia.episodes && (!isValidNumber(filemedia.episode) || Number(filemedia.episode) === 1)) | (cachedMedia.format === 'MOVIE' && cachedMedia.episodes === 1)) && 1 // movie check
      const videoEpisode = (Number(filemedia.episode) || singleEpisode) + (zeroEpisode ? 1 : 0)
      const mediaEpisode = getMediaMaxEp(cachedMedia) || singleEpisode

      debug(`Episode viability: ${videoEpisode}, ${mediaEpisode}, ${singleEpisode}`)
      if (!videoEpisode || !mediaEpisode) return
      // check episode range, safety check if `failed` didn't catch this
      if (videoEpisode > mediaEpisode) return

      const lists = cachedMedia.mediaListEntry?.customLists?.filter(list => list.enabled).map(list => list.name) || []
      const status = cachedMedia.mediaListEntry?.status === 'REPEATING' ? 'REPEATING' : 'CURRENT'
      const progress = cachedMedia.mediaListEntry?.progress

      debug(`User's progress: ${progress}, Media's progress: ${videoEpisode}`)
      // check user's own watch progress
      if (progress > videoEpisode) return
      if (progress === videoEpisode && videoEpisode !== mediaEpisode && !singleEpisode) return

      debug(`Updating entry for ${cachedMedia.title.userPreferred}`)
      const variables = {
        repeat: cachedMedia.mediaListEntry?.repeat || 0,
        id: cachedMedia.id,
        status,
        score: (cachedMedia.mediaListEntry?.score ? (alToken ? (cachedMedia.mediaListEntry?.score * 10) : cachedMedia.mediaListEntry?.score) : 0),
        episode: videoEpisode,
        lists
      }
      if (videoEpisode === mediaEpisode && cachedMedia.status !== 'NOT_YET_RELEASED') { // no chance you can watch all episodes while it's not yet released, maybe a few but not a whole season...
        variables.status = 'COMPLETED'
        if (cachedMedia.mediaListEntry?.status === 'REPEATING') variables.repeat = cachedMedia.mediaListEntry.repeat + 1
      }

      Object.assign(variables, getFuzzyDate(cachedMedia, status))
      if (cachedMedia.mediaListEntry?.status !== variables.status || cachedMedia.mediaListEntry?.progress !== variables.episode || cachedMedia.mediaListEntry?.score !== (alToken ? (variables.score / 10) : variables.score) || (cachedMedia.mediaListEntry?.repeat || 0) !== variables.repeat) {
        let res
        const description = `Title: ${anilistClient.title(cachedMedia)}\nStatus: ${this.statusName[variables.status]}\nEpisode: ${videoEpisode} / ${getMediaMaxEp(cachedMedia) ? getMediaMaxEp(cachedMedia) : '?'}${variables.score !== 0 ? `\nYour Score: ${alToken && this.getScoreFormat() !== 'POINT_100' ? (variables.score / 10) : variables.score}` : ''}`
        if (alToken) {
          res = await anilistClient.entry(variables)
        } else if (malToken) {
          res = await malClient.malEntry(cachedMedia, variables)
        }
        if (res?.data?.mediaListEntry || res?.data?.SaveMediaListEntry) {
          readNotification({
            id: media.id,
            episode: res?.data?.mediaListEntry?.progress || res?.data?.SaveMediaListEntry?.progress,
            episodes: cachedMedia.episodes
          })
        }
        // reset progress for series if we start a new rewatch.
        if (variables.status === 'REPEATING' && status !== 'REPEATING') resetAnimeProgress(media.id)
        this.listToast(res, description, false)

        if (sync.value.length > 0) { // handle profile entry syncing
          for (const profile of profiles.value) {
            if (sync.value.includes(getProfileKey(profile))) {
              let res
              if (profile.viewer?.data?.Viewer?.avatar) {
                variables.score = (cachedMedia.mediaListEntry?.score ? (cachedMedia.mediaListEntry?.score * 10) : 0)
                res = await anilistClient.entry({ ...variables, lists: undefined, token: profile.token })
              } else {
                variables.score = (cachedMedia.mediaListEntry?.score ? cachedMedia.mediaListEntry?.score : 0)
                res = await malClient.malEntry(cachedMedia, { ...variables, token: profile.token, refresh_in: profile.refresh_in })
              }
              this.listToast(res, description, profile)
            }
          }
        }
      } else {
        debug(`No entry changes detected for ${cachedMedia.title.userPreferred}`)
      }
    }
  }

  static getErrorReason(res) {
    const error = res?.errors?.[0]
    return [error?.status, error?.message || codes[error?.status]].filter(Boolean).join(' - ') || 'Unknown error'
  }

  static listToast(res, description, profile)  {
    const who = (profile ? ' for ' + profile.viewer.data.Viewer.name + (profile.viewer?.data?.Viewer?.avatar ? ' (AniList)' : ' (MyAnimeList)')  : '')
    if (res?.data?.mediaListEntry || res?.data?.SaveMediaListEntry) {
      debug(`List Updated ${who}: ${description.replace(/\n/g, ', ')}`)
      if (!profile) {
        toast.success('List Updated', {
          description,
          respectLevel: true,
          duration: 6000
        })
      }
    } else {
      const error = `\n${this.getErrorReason(res)}`
      debug(`Error: Failed to update user list${who} with: ${description.replace(/\n/g, ', ')} ${error}`)
      toast.error('Failed to Update List' + who, {
        description: description + error,
        respectLevel: true,
        duration: 9000
      })
    }
  }

  static getPaginatedMediaList(page, perPage, variables, mediaList) {
    debug('Getting custom paged media list')
    return (variables.hideSubs ? malDubs.dubLists.value : Promise.resolve()).then(dubLists => {
      const ids = alToken ? mediaList.filter(({ media }) => {
           return !!((!variables.hideSubs || dubLists.dubbed.includes(media.idMal)) &&
             matchKeys(media, variables.search, ['title.userPreferred', 'title.english', 'title.romaji', 'title.native']) &&
             (!variables.genre || variables.genre.map(genre => genre.trim().toLowerCase()).every(genre => media.genres.map(genre => genre.trim().toLowerCase()).includes(genre))) &&
             (!variables.tag || variables.tag.map(tag => tag.trim().toLowerCase()).every(tag => media.tags.map(tag => tag.name.trim().toLowerCase()).includes(tag))) &&
             (!variables.season || variables.season === media.season) &&
             (!variables.year || variables.year === media.seasonYear) &&
             (!variables.format || (Array.isArray(variables.format) && variables.format.includes(media.format)) || variables.format === media.format) &&
             (!variables.format_not || (Array.isArray(variables.format_not) && !variables.format_not.includes(media.format)) || variables.format_not !== media.format) &&
             (!variables.status || (typeof variables.status === 'string' && variables.status === media.status) || (Array.isArray(variables.status) && variables.status.includes(media.status))) &&
             (!variables.status_not || (typeof variables.status_not === 'string' && variables.status_not !== media.status) || (Array.isArray(variables.status_not) && !variables.status_not.includes(media.status))) &&
             (!variables.continueWatching || (media.status === 'FINISHED' || media.mediaListEntry?.progress < media.nextAiringEpisode?.episode - 1)))
        }).sort((a, b) => {
          if (this.isUserSort(variables)) {
            switch (variables.sort) {
              case 'STARTED_ON_DESC':
                return ((b.media?.mediaListEntry?.startedAt?.year || 0) * 10000 + (b.media?.mediaListEntry?.startedAt?.month || 0) * 100 + (b.media?.mediaListEntry?.startedAt?.day || 0))
                     - ((a.media?.mediaListEntry?.startedAt?.year || 0) * 10000 + (a.media?.mediaListEntry?.startedAt?.month || 0) * 100 + (a.media?.mediaListEntry?.startedAt?.day || 0))
              case 'FINISHED_ON_DESC':
                return ((b.media?.mediaListEntry?.completedAt?.year || 0) * 10000 + (b.media?.mediaListEntry?.completedAt?.month || 0) * 100 + (b.media?.mediaListEntry?.completedAt?.day || 0))
                     - ((a.media?.mediaListEntry?.completedAt?.year || 0) * 10000 + (a.media?.mediaListEntry?.completedAt?.month || 0) * 100 + (a.media?.mediaListEntry?.completedAt?.day || 0))
              case 'PROGRESS_DESC': {
                const getSortValue = (media) => {
                  const progress = media?.mediaListEntry?.progress ?? 0
                  const totalEpisodes = media?.episodes ?? getMediaMaxEp(media) ?? 0
                  if (progress === 0) return Infinity
                  if (totalEpisodes === 0) return -progress
                  const distance = totalEpisodes - progress
                  return distance <= 0 ? -Infinity : distance
                }
                return getSortValue(a.media) - getSortValue(b.media)
              }
              case 'USER_SCORE_DESC': // doesn't exist, AniList uses SCORE_DESC for both MediaSort and MediaListSort.
                return (b.media?.mediaListEntry?.score || 0) - (a.media?.mediaListEntry?.score || 0)
              case 'UPDATED_TIME_DESC':
                return (b.media?.mediaListEntry?.updatedAt || 0) - (a.media?.mediaListEntry?.updatedAt || 0)
            }
          }
          return 0
        }) // no need to handle sorting for this, we implemented sorting (above) for Anilist because Watching and Rewatching are separate lists. This is not the case for MyAnimeList, it uses "is_rewatching" boolean as an indicator instead.
          .map(({ media }) => (this.isUserSort(variables) ? media : media.id)) : mediaList.filter(({ node }) => {
          return !!((!variables.hideSubs || dubLists.dubbed.includes(node.id)) &&
            matchKeys(node, variables.search, ['title', 'alternative_titles.en', 'alternative_titles.ja']) &&
            (!variables.season || variables.season.toLowerCase() === node.start_season?.season.toLowerCase()) &&
            (!variables.year || variables.year === node.start_season?.year) &&
            (!variables.format || (Array.isArray(variables.format) ? (variables.format.includes(node.media_type.toUpperCase()) || (variables.format.includes('TV_SHORT') && (node.media_type.toUpperCase() === 'TV') && (node.average_episode_duration < 1200))) && (!variables.format.includes('TV') || variables.format.includes('TV_SHORT') || (node.average_episode_duration >= 1200)) : ((variables.format === node.media_type.toUpperCase()) || ((variables.format === 'TV_SHORT') && (node.media_type.toUpperCase() === 'TV') && (node.average_episode_duration < 1200))) && ((variables.format !== 'TV') || (variables.format === 'TV_SHORT') || (node.average_episode_duration >= 1200)))) &&
            (!variables.format_not || (Array.isArray(variables.format_not) ? !((variables.format_not.includes(node.media_type.toUpperCase()) || (variables.format_not.includes('TV_SHORT') && (node.media_type.toUpperCase() === 'TV') && (node.average_episode_duration < 1200))) && (!variables.format_not.includes('TV') || variables.format_not.includes('TV_SHORT') || (node.average_episode_duration >= 1200))) : !(((variables.format_not === node.media_type.toUpperCase()) || ((variables.format_not === 'TV_SHORT') && (node.media_type.toUpperCase() === 'TV') && (node.average_episode_duration < 1200))) && ((variables.format_not !== 'TV') || (variables.format_not === 'TV_SHORT') || (node.average_episode_duration >= 1200))))) &&
            (!variables.status || (typeof variables.status === 'string' && variables.status === this.airingMap(node.status)) || (Array.isArray(variables.status) && variables.status.includes(this.airingMap(node.status)))) &&
            (!variables.status_not || (typeof variables.status_not === 'string' && variables.status_not !== this.airingMap(node.status)) || (Array.isArray(variables.status_not) && !variables.status_not.includes(this.airingMap(node.status)))))
            // api does not provide airing episode or tags, additionally genres are inaccurate and tags do not exist.
        }).map(({ node }) => node.id).filter(Boolean)
      if (!ids.length) return {}
      if (this.isUserSort(variables)) {
        debug(`Handling page media list with user specific sorting ${variables.sort}`)
        const updatedVariables = { ...variables }
        delete updatedVariables.sort // delete user sort as you can't sort by user specific sorting on AniList when logged into MyAnimeList.
        if (!alToken) delete updatedVariables.format // MyAnimeList series format can be different from Anilist, we don't need to include this since we just filtered what is needed above.
        const startIndex = (perPage * (page - 1))
        const endIndex = startIndex + perPage
        const paginatedIds = ids.slice(startIndex, endIndex)
        const hasNextPage = ids.length > endIndex
        const idIndexMap = paginatedIds.reduce((map, id, index) => { map[id] = index; return map }, {})
        return alToken ? {
          data: {
            Page: {
              pageInfo: {
                hasNextPage: hasNextPage
              },
              media: paginatedIds
            }
          }
        } : anilistClient.searchIDS({ page: 1, perPage, idMal: paginatedIds, ...sanitiseObject(updatedVariables) }).then(res => {
          res.data.Page.pageInfo.hasNextPage = hasNextPage
          res.data.Page.media = res.data.Page.media.sort((a, b) => { return idIndexMap[a.idMal] - idIndexMap[b.idMal] })
          return res
        })
      } else {
        debug(`Handling page media list with non-specific sorting ${variables.sort}`)
        return anilistClient.searchIDS({ page, perPage, ...({[alToken ? 'id' : 'idMal']: ids}), ...sanitiseObject(variables) }).then(res => {
          return res
        })
      }
    })
  }
}

window.addEventListener('paste', (event) => {
  const { clipboardData } = event
  if (clipboardData.items?.[0]) {
    if (clipboardData.items[0].type === 'text/plain' && clipboardData.items[0].kind === 'string') {
      const text = clipboardData.getData('text/plain')
      if (text.includes('access_token=')) { // is an AniList token
        let token = text.split('access_token=')?.[1]?.split('&token_type')?.[0]
        if (token) {
          if (token.endsWith('/')) token = token.slice(0, -1)
          event.preventDefault()
          handleToken(token)
        }
      } else if (text.includes('code=') && text.includes('&state')) { // is a MyAnimeList authorization
        let code = text.split('code=')[1].split('&state')[0]
        let state = text.split('&state=')[1]
        if (code && state) {
          if (code.endsWith('/')) code = code.slice(0, -1)
          if (state.endsWith('/')) state = state.slice(0, -1)
          if (state.includes('%')) state = decodeURIComponent(state)
          // remove linefeed characters from the state
          code = code.replace(/(\r\n|\n|\r)/gm, '')
          state = state.replace(/(\r\n|\n|\r)/gm, '')
          event.preventDefault()
          handleMalToken(code, state)
        }
      } else {
        const anilistRegex = /(?:https?:\/\/)?anilist\.co\/anime\/(\d+)/
        const malRegex = /(?:https?:\/\/)?myanimelist\.net\/anime\/(\d+)/
        const anilistMatch = text.match(anilistRegex)
        const malMatch = text.match(malRegex)
        let protocol = text
        if (anilistMatch || malMatch || text.match('shiru://')) event.preventDefault()
        if (anilistMatch) {
          protocol = `shiru://anime/${anilistMatch[1]}`
        } else if (malMatch) {
          protocol = `shiru://malanime/${malMatch[1]}`
        }
        COMMON.handleProtocol(protocol)
      }
    }
  }
}, true)

COMMON.onProviderToken((provider, opts) => {
  if (provider.match(/anilist/i)) handleToken(opts.token)
  else if (provider.match(/myanimelist/i)) handleMalToken(opts.code, opts.state)
  else debug(`onProviderToken: unknown provider ${provider}`)
})

async function handleToken (token) {
  const viewer = await anilistClient.viewer({ token })
  if (!viewer.data?.Viewer) {
    toast.error('Failed to sign in with AniList. Please try again.', { description: JSON.stringify(viewer) })
    debug('Failed to sign in with AniList:', JSON.stringify(viewer))
    return
  }
  // AniList tokens are "long-lived" with no ability to refresh them. Tokens expire ~12 months from when they are issued, so we set our expiry to a month prior.
  await swapProfiles({ token, expires_in: Math.floor((Date.now() + 335 * 24 * 60 * 60 * 1000) / 1000), reauth: false, viewer }, true)
}

async function handleMalToken (code, state) {
  if (!state || !code) {
    toast.error('Failed to sign in with MyAnimeList. Please try again.')
    debug(`Failed to get the state and code from MyAnimeList.`)
    return
  }
  const response = await fetch('https://myanimelist.net/v1/oauth2/token', {
    method: 'POST',
    headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
        client_id: clientID,
        grant_type: 'authorization_code',
        code: code,
        code_verifier: sessionStorage.getItem(state)
    })
  })
  if (!response.ok) {
    toast.error('Failed to sign in with MyAnimeList. Please try again.', { description: JSON.stringify(response.status) })
    debug('Failed to get MyAnimeList User Token:', JSON.stringify(response))
    return
  }
  const oauth = await response.json()
  const viewer = await malClient.viewer(oauth.access_token)
  if (!viewer?.data?.Viewer?.id) {
    toast.error('Failed to sign in with MyAnimeList. Please try again.', { description: JSON.stringify(viewer) })
    debug('Failed to sign in with MyAnimeList:', JSON.stringify(viewer))
    return
  }
  await swapProfiles({ token: oauth.access_token, refresh: oauth.refresh_token, refresh_in: Math.floor((Date.now() + 14 * 24 * 60 * 60 * 1000) / 1000), reauth: false, viewer }, true)
}
