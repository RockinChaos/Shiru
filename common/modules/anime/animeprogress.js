import { writable, derived } from 'simple-store-svelte'
import { cache, caches } from '@/modules/cache.js'
import { isValidNumber } from '@/modules/util.js'
import { airingSchedule } from '@/modules/anime/airingschedule.js'

// Maximum number of entries to keep in the cache
// const maxEntries = 10000

// The cache is structured as an array of objects with the following properties:
// mediaId (AniList), idMal, episode, currentTime, safeduration, createdAt, updatedAt
function read () {
  return cache.getEntry(caches.HISTORY, 'animeEpisodeProgress') || []
}

function write (data) {
  cache.setEntry(caches.HISTORY, 'animeEpisodeProgress', data)
  animeProgressStore.set(data)
}

const animeProgressStore = writable(read())

// Return an object with the progress of each episode in percent (0-100), keyed by episode number
export function liveAnimeProgress (mediaId) {
  return derived(animeProgressStore, (data) => {
    if (!mediaId) return {}
    const results = data.filter(item => item.mediaId === mediaId)
    if (!results) return {}
    // Return an object with the episode as the key and the progress as the value
    return Object.fromEntries(results.map(result => [
      result.episode,
      Math.ceil(result.currentTime / result.safeduration * 100)
    ]))
  })
}

// Return an individual episode's progress in percent (0-100)
export function liveAnimeEpisodeProgress (mediaId, episode, completed) {
  if (completed) return null
  return derived(animeProgressStore, (data) => {
    if (!mediaId || !isValidNumber(episode)) return 0
    const result = data.find(item => item.mediaId === mediaId && item.episode === episode)
    if (!result) return 0
    return Math.ceil(result.currentTime / result.safeduration * 100)
  })
}

// Return an individual episode's record { name, mediaId, idMal, episode, currentTime, safeduration, createdAt, updatedAt }
export function getAnimeProgress ({ name, mediaId, episode }) {
  const data = read()
  const dataName = name && data.find(item => item.name === name)
  const dataId = mediaId && data.find(item => item.mediaId === mediaId && item.episode === episode)
  if (dataName && dataId && (dataName.updatedAt > dataId.updatedAt)) return dataName
  return dataId || dataName
}

// Set an individual episode's progress
export function setAnimeProgress ({ name, mediaId, idMal, episode, currentTime, safeduration }) {
  idMal ??= cache.getMedia(mediaId)?.idMal
  if ((!name && !mediaId && !idMal) || (!name && !isValidNumber(episode)) || (!currentTime && currentTime !== 0) || !safeduration) return
  const data = read()
  // Update the existing entry or create a new one
  const existing = data.find(item => {
    if (!mediaId && !idMal) return item.name === name
    if (item.episode !== episode) return false
    return mediaId && item.mediaId ? item.mediaId === mediaId : idMal && item.idMal === idMal
  })
  if (existing) {
    existing.mediaId ??= mediaId
    existing.idMal ??= idMal
    existing.currentTime = currentTime
    existing.safeduration = safeduration
    existing.updatedAt = Date.now()
  } else {
    data.push({ name, mediaId, idMal, episode, currentTime, safeduration, createdAt: Date.now(), updatedAt: Date.now() })
  }
  // Remove the oldest entries if we have too many
  // while (data.length > maxEntries) {
  //   const oldest = data.reduce((a, b) => a.updatedAt < b.updatedAt ? a : b)
  //   data.splice(data.indexOf(oldest), 1)
  // }
  write(data)
}

// reset progress
export function resetAnimeProgress (mediaId) {
  if (!mediaId) return
  const data = read()
  write(data.filter(item => item.mediaId !== mediaId))
}

/**
 * @param {import('@/modules/providers/anilist/al.d.ts').Media|null} media
 * @param {{ value: Promise<unknown> | undefined }} userLists Active provider list to wait for before reading watch progress.
 */
export async function isSubbedProgress(media, userLists) {
  if (!media) return true
  if (media.status === 'NOT_YET_RELEASED') return false
  await userLists.value
  const progress = media.mediaListEntry?.progress ?? media.my_list_status?.num_episodes_watched ?? 0
  if (progress === 0) return false
  const dubbedEntry = (await airingSchedule.dubAiringLists.value)?.find(entry => entry?.media?.media?.id === media.id || entry?.media?.media?.idMal === media.idMal)
  const dubbedEpisodes = dubbedEntry?.media?.media?.airingSchedule?.nodes
  if (!dubbedEpisodes?.length) {
    const airedEntries = (await airingSchedule.dubAiredLists.value)?.filter(entry => entry.id === media.id || entry.idMal === media.idMal)
    if (!airedEntries?.length) return true
    const airedNumbers = airedEntries.map(entry => entry.episode?.aired ?? 0)
    const hasZeroEpisode = airedNumbers.includes(0)
    const maxAired = Math.max(...airedNumbers)
    return progress > (hasZeroEpisode ? maxAired + 1 : maxAired)
  }
  const last = dubbedEpisodes[dubbedEpisodes.length > 1 ? dubbedEpisodes.length - 1 : 0]
  return (progress - (dubbedEntry?.media?.media?.zeroEpisode ? 1 : 0)) > (last?.episode - ((new Date(last?.airingAt) <= new Date()) ? 0 : 1))
}
