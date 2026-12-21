import { cache, caches } from '@/modules/cache.js'
import { persisted } from 'svelte-persisted-store'
import { writable } from 'simple-store-svelte'
import { toast } from '@/modules/lib/toast.js'
import { capitalize, defaults, platformMap } from '@/modules/util.js'
import { COMMON, TORRENT, ANDROID } from '@/modules/bridge.js'
import Debug from 'debug'
const debug = Debug('ui:settings-view')

/** @type {{viewer: import('@/modules/providers/anilist/al.d.ts').Query<{Viewer: import('@/modules/providers/anilist/al.d.ts').Viewer}>, token: string, expires_in: number, reauth: boolean } | null} */
export let alToken = JSON.parse(localStorage.getItem('ALviewer')) || null
/** @type {{viewer: import('@/modules/providers/myanimelist/mal.d.ts').Query<{Viewer: import('@/modules/providers/myanimelist/mal.d.ts').Viewer}>, token: string, refresh: string, refresh_in: number, reauth: boolean} | null} */
export let malToken = JSON.parse(localStorage.getItem('MALviewer')) || null

export const debugStore = persisted('debug', '', { serializer: { parse: e => e, stringify: e => e }})

/**
 * Ensures that the webtorrent service is reloaded when the app is reloaded.
 * This is triggered by a `location.reload()` or force reload event.
 */
window.addEventListener('unload', () => {
  ANDROID.showSplash()
  TORRENT.reload()
})

let storedSettings = cache.getEntry(caches.GENERAL, 'settings')
let scopedDefaults
try {
  setDefaults()
} catch (e) {
  resetSettings()
}

function setDefaults() {
  scopedDefaults = {
    homeSections: [...(storedSettings.rssFeedsNew || defaults.rssFeedsNew).map(([title]) => [title, ['N/A'], ['N/A']]), ...(storedSettings.customSections || defaults.customSections).map(([title]) => [title, 'TRENDING_DESC', ['TV', 'MOVIE']]), ['Subbed Releases', 'N/A', ['TV', 'MOVIE', 'OVA', 'ONA']], ['Dubbed Releases', 'N/A', ['TV', 'MOVIE', 'OVA', 'ONA']], ['Continue Watching', 'UPDATED_TIME_DESC',  []], ['Sequels You Missed', 'POPULARITY_DESC',  []], ['Planning List', 'POPULARITY_DESC',  []], ['Popular This Season', 'N/A', ['TV', 'MOVIE']], ['Trending Now', 'N/A', ['TV', 'MOVIE']], ['All Time Popular', 'N/A', ['TV', 'MOVIE']]]
  }
}

const storedProfiles = JSON.parse(localStorage.getItem('profiles')) || []

/** @type {import('simple-store-svelte').Writable<string[]>} */
export const sync = writable((cache.getEntry(caches.GENERAL, 'sync') || []).flatMap(id => typeof id === 'number' ? storedProfiles.filter(profile => profile?.viewer?.data?.Viewer?.id === id).map(getProfileKey) : [id]))

sync.subscribe(value => {
  cache.setEntry(caches.GENERAL, 'sync', value)
})

/** @type {import('simple-store-svelte').Writable<typeof defaults>} */
export const settings = writable({ ...defaults, ...scopedDefaults, ...storedSettings })

settings.subscribe(value => {
  cache.setEntry(caches.GENERAL, 'settings', value)
})

export const appVersion = writable('1.0.0')
COMMON.getAppVersion().then(version => {
  appVersion.set(version)
  debug(`v${version} ${platformMap[COMMON.getPlatformInfo().platform] || 'dev'} ${COMMON.getPlatformInfo().arch || 'dev'} ${capitalize(COMMON.getPlatformInfo().session) || ''}`, JSON.stringify(settings))
})

function resetSettings () {
  storedSettings = { ...defaults }
  setDefaults()
  settings.value = { ...defaults, ...scopedDefaults, ...storedSettings }
}

/** @type {import('simple-store-svelte').Writable<typeof defaults>} */
export const profiles = writable(storedProfiles)

profiles.subscribe(value => {
  localStorage.setItem('profiles', JSON.stringify(value))
})

export function isAuthorized() {
  return alToken || malToken
}

export function validateToken (token, error = false) {
  if (!token) return true
  const profile = alToken?.token === token ? alToken : profiles.value.find(profile => profile.token === token)
  const now = Math.floor(Date.now() / 1_000)
  if (profile && profile.reauth) return false
  else if (profile && !profile.reauth && ((error && !profile.expires_in) || (profile.expires_in && now >= profile.expires_in))) {
    // Tokens should function for ~12 months, so it's best to allow a month to "softly" expire.
    const isExpired = error || now >= (profile.expires_in + 30 * 24 * 60 * 60)
    if (alToken?.token === token) {
      alToken.reauth = true
      localStorage.setItem('ALviewer', JSON.stringify(alToken))
    } else {
      profiles.update(profiles => profiles.map(profile => profile.token === token ? { ...profile, reauth: true } : profile))
    }
    toast.error(`Login ${isExpired ? 'Expired' : 'Expiring'}`, {
      description: `Your AniList session for ${profile.viewer.data.Viewer.name} ${isExpired ? 'has expired' : 'is expiring soon'}. Please go to Profiles and log in again to continue syncing.`,
      duration: Infinity
    })
    return false
  }
  return true
}

export function updateMalProfile(token, changes) {
  if (malToken?.token === token) {
    Object.assign(malToken, changes)
    localStorage.setItem('MALviewer', JSON.stringify(malToken))
  } else {
    profiles.update(profiles => profiles.map(profile => profile.token === token ? { ...profile, ...changes } : profile))
  }
}

export function updateScoreFormat(user) {
  const viewer = alToken?.viewer?.data?.Viewer
  const scoreFormat = user?.mediaListOptions?.scoreFormat
  if (!scoreFormat || viewer?.id !== user.id || viewer.mediaListOptions?.scoreFormat === scoreFormat) return
  viewer.mediaListOptions = { ...viewer.mediaListOptions, scoreFormat }
  localStorage.setItem('ALviewer', JSON.stringify(alToken))
}

export function getProfileKey(profile) {
  return `${profile?.viewer?.data?.Viewer?.avatar ? 'anilist' : 'myanimelist'}:${profile?.viewer?.data?.Viewer?.id}`
}

export async function swapProfiles(profile, newProfile) {
  const currentProfile = isAuthorized()
  const isSameProfile = candidate => getProfileKey(candidate) === getProfileKey(profile)
  if (!isAuthorized() && profile != null) await cache.abandon(profile.viewer.data.Viewer.id)

  if (profile == null && profiles.value.length > 0) {
    let firstProfile
    profiles.update(profiles => {
        firstProfile = profiles[0]
        setViewer(firstProfile)
        return profiles.slice(1)
    })
  } else if (profile != null) {
    if (newProfile && isSameProfile(currentProfile)) {
      localStorage.setItem(alToken ? 'ALviewer' : 'MALviewer', JSON.stringify(profile))
    } else if (newProfile && profiles.value.some(isSameProfile)) {
      profiles.update(profiles => profiles.map(p => isSameProfile(p) ? profile : p))
    } else {
      if (currentProfile) profiles.update(currentProfiles => [currentProfile, ...currentProfiles])
      setViewer(profile)
      profiles.update(profiles => profiles.filter(p => !isSameProfile(p)))
    }
  } else {
    await cache.abandon('default')
    localStorage.removeItem(alToken ? 'ALviewer' : 'MALviewer')
    alToken = null
    malToken = null
  }
  location.reload()
}

function setViewer (profile) {
  localStorage.removeItem(alToken ? 'ALviewer' : 'MALviewer')
  if (profile?.viewer?.data?.Viewer?.avatar) {
    alToken = profile
    malToken = null
  } else {
    malToken = profile
    alToken = null
  }
  localStorage.setItem(profile.viewer?.data?.Viewer?.avatar ? 'ALviewer' : 'MALviewer', JSON.stringify(profile))
}
