import { nowPlaying, playCurrentFile } from '@/modules/player/mediahandler.js'
import { add, findTorrents, setTorrentMedia } from '@/modules/torrent.js'
import { page, modal } from '@/modules/navigation.js'
import { mediaCache } from '@/modules/cache.js'
import { settings, alToken } from '@/modules/settings.js'
import { COMMON, ELECTRON, ANDROID } from '@/modules/bridge.js'
import { getAniMappings, getMediaMaxEp, hasZeroEpisode } from '@/modules/episodes.js'
import { isValidNumber, getFuzzyDate } from '@/modules/util.js'
import Helper from '@/modules/providers/helper.js'
import Debug from 'debug'
const debug = Debug('ui:playback')

function findInCurrent (obj) {
  if (!settings.value.rssAutofile) return false
  const oldNowPlaying = nowPlaying.value
  if ((oldNowPlaying.media?.id === obj.media?.id && oldNowPlaying.episode === obj.episode)) return false
  if (playCurrentFile(obj, setTorrentMedia)) return true
  const hash = findTorrents(obj.media?.id, obj.episode)[0]?.infoHash
  if (!hash) return false
  // Use the cached active torrent for the requested media and episode.
  add(hash, obj, hash)
  return true
}

COMMON.onRequestPlay((opts) => {
  ELECTRON.showAndFocus()
  handlePlay(opts.id, opts.episode, opts.torrentOnly)
})

export function playAnime (media, episode = 1, force = false) {
  episode = Number(episode)
  episode = isNaN(episode) ? 1 : episode
  if (!force && findInCurrent({ media, episode })) {
    page.navigateTo(page.PLAYER)
    return
  }
  ANDROID.exitPiP()
  modal.open(modal.TORRENT_MENU, { media, episode })
}

export function play (media, episode, force = false) {
  if (!media) return
  if (isValidNumber(episode)) return playAnime(media, episode, force)
  if (media.status === 'NOT_YET_RELEASED') return
  playMedia(media)
}

export function handlePlay (id, episode, torrentOnly) {
  const cachedMedia = mediaCache.value[id]
  if (!cachedMedia) return
  const cachedEpisode = isValidNumber(episode) ? episode : cachedMedia?.mediaListEntry?.progress
  const desiredEpisode = (isValidNumber(episode) ? episode : cachedEpisode && cachedEpisode !== 0 ? cachedEpisode + 1 : cachedEpisode)
  if (torrentOnly) {
    if (desiredEpisode) return playAnime(cachedMedia, desiredEpisode)
    if (cachedMedia?.status === 'NOT_YET_RELEASED') return
    playMedia(cachedMedia)
  } else play(cachedMedia, desiredEpisode)
}

export async function playMedia (media) {
  const zeroEpisode = await hasZeroEpisode(media, await getAniMappings(media, true) || {})
  let ep = zeroEpisode ? 0 : 1
  if (media.mediaListEntry) {
    const { status, progress } = media.mediaListEntry
    if (progress) {
      if (status === 'COMPLETED') {
        setStatus('REPEATING', { episode: 0 }, media).catch(error => debug(`Failed to start rewatching ${media.id}:`, error))
      } else {
        ep = Math.min(getMediaMaxEp(media, true) || (progress + (zeroEpisode ? 0 : 1)), progress + (zeroEpisode ? 0 : 1))
      }
    }
  }
  playAnime(media, ep)
}

export function setStatus (status, other = {}, media) {
  const fuzzyDate = getFuzzyDate(media, status)
  const variables = {
    id: media.id,
    idMal: media.idMal,
    status,
    score: media.mediaListEntry?.score ? alToken ? (media.mediaListEntry?.score * 10) : media.mediaListEntry?.score : 0, // AniList score scale is out of 100, others use a scale of 10,
    repeat: media.mediaListEntry?.repeat || 0,
    ...fuzzyDate,
    ...other
  }
  return Helper.entry(media, variables)
}
