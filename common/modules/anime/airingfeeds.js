import { toast } from '@/modules/lib/toast.js'
import { writable } from 'simple-store-svelte'
import { anilistClient } from '@/modules/providers/anilist/anilist.js'
import { malDubs } from '@/modules/anime/animedubs.js'
import { isSubbedProgress } from '@/modules/anime/animeprogress.js'
import { settings, isAuthorized, alToken, malToken } from '@/modules/settings.js'
import { cache, caches, mapStatus } from '@/modules/cache.js'
import { handlePlay } from '@/modules/player/playback.js'
import { getEpisodeMetadataForMedia } from '@/modules/episodes.js'
import { queueNotification } from '@/modules/notification/manager.js'
import { airingSchedule } from '@/modules/anime/airingschedule.js'
import Helper from '@/modules/providers/helper.js'
import equal from 'fast-deep-equal/es6'
import { hasNextPage } from '@/modules/navigation.js'
import Debug from 'debug'
const debug = Debug('ui:airingfeeds')

/** Refreshes the release feeds and builds their cards and notifications. */
class AiringFeeds {
    jitter = 27_000 + Math.random() * (60_000 - 27_000)
    subAiredListsCache = writable({})
    dubAiredListsCache = writable({})
    hentaiAiredListsCache = writable({})

    constructor() {
        setTimeout(() => {
            this.findNewNotifications()
            this.findNewDelayedEpisodes()
        }, 3_000).unref?.()

        /**
         * Schedule the next manifest and feed update check.
         *
         * Calculates the next 5-minute mark and sets a timeout to run {@link checkManifestAndFeeds}
         * shortly after, using a small jitter. This ensures checks run regularly without all requests hitting at the exact same time across all users of the app.
         */
        const scheduleNextCheck = () => {
            const now = new Date()
            const nextFiveMinute = new Date(now.getTime())
            nextFiveMinute.setSeconds(0, 0)
            nextFiveMinute.setMinutes(Math.floor(now.getMinutes() / 5) * 5 + 5)
            setTimeout(checkManifestAndFeeds, (nextFiveMinute.getTime() - now.getTime()) + this.jitter).unref?.()
        }

        /**
         * Check update manifest for schedule/feed changes.
         * TTL for GitHub raw cache is usually 300s (5 minutes), so have to set a threshold above it with some jitter.
         */
        const checkManifestAndFeeds = async () => {
            try {
                debug(`Checking for changes to manifest`)
                const manifest = await airingSchedule.manifestChanged()
                if (!manifest.changed) return
                debug(`Manifest changes detected, updating feeds that have changed.`)
                const feedTypes = [
                    { key: 'subbed', route: 'sub', title: 'Subbed Releases' },
                    { key: 'dubbed', route: 'dub', title: 'Dubbed Releases' },
                    { key: 'hentai', route: 'hentai', title: 'Hentai Releases' }
                ]
                for (const feed of feedTypes.filter(feed => feed.key !== 'hentai')) {
                    if (manifest.force || manifest.previousManifest?.[feed.key]?.schedule !== manifest.currentManifest?.[feed.key]?.schedule) {
                        try {
                            const newFeed = await airingSchedule.feedChanged(feed.route, true, true, manifest)
                            const airingLists = airingSchedule[`${feed.route}AiringLists`]
                            if (newFeed && !equal(await airingLists.value, newFeed)) airingLists.value = Promise.resolve(newFeed)
                        } catch (error) {
                            debug(`Failed to update ${feed.key} schedule at the scheduled interval, this is likely a temporary connection issue.`, error)
                        }
                    }
                }
                if (manifest.force || feedTypes.filter(feed => feed.key !== 'hentai').some(feed => manifest.previousManifest?.[feed.key]?.schedule !== manifest.currentManifest?.[feed.key]?.schedule)) {
                    this.findNewNotifications()
                    this.findNewDelayedEpisodes()
                }
                for (const { key, route, title } of feedTypes) {
                    if (route === 'hentai' && settings.value.adult !== 'hentai') continue
                    if (!settings.value.homeSections.some(([sectionTitle]) => sectionTitle === title)) continue
                    if (!manifest.force && manifest.previousManifest?.[key]?.episodes === manifest.currentManifest?.[key]?.episodes) continue
                    airingSchedule.feedChanged(route, false, true, manifest)
                        .catch(error => debug('Failed to update episode feed for ' + title, error))
                }
            } catch (error) {
                debug(`Failed to check update manifest for changes, will try again later...`, error)
            } finally {
                scheduleNextCheck()
            }
        }

        scheduleNextCheck()
    }

    async findNewDelayedEpisodes() { // currently only dubs are handled as they typically get delayed...
        debug('Checking for delayed dub episodes...')
        const delayedEpisodes = (await airingSchedule.dubAiringLists.value)?.filter(entry => new Date(entry.delayedFrom) <= new Date() && new Date(entry.delayedUntil) > new Date()).flatMap(entry => Array.from({ length: entry.episodeNumber - (entry.subtractedEpisodeNumber || entry.episodeNumber) + 1 }, (_, i) => (entry.subtractedEpisodeNumber || entry.episodeNumber) + i)?.filter(episode => !cache.getEntry(caches.NOTIFICATIONS, 'delayedDubs').includes(`${entry?.media?.media?.id}:${episode}:${entry.delayedUntil}`))?.map(episode => ({ ...entry, episodeNumber: episode, subtractedEpisodeNumber: undefined })))
        debug(`Found ${delayedEpisodes?.length} new delayed episodes${delayedEpisodes?.length ? '.. notifying!' : ''}`)
        if (!delayedEpisodes?.length) return
        const refreshIDs = [...new Set(delayedEpisodes.map(entry => entry?.media?.media.id).filter(id => id && (malToken || !cache.getMedia(id)?.id)))]
        if (refreshIDs.length) await anilistClient.searchAllIDS({ id: refreshIDs })
        for (const entry of delayedEpisodes) {
            const media = entry?.media?.media
            const cachedMedia = await anilistClient.requestMedia(media?.id)
            const notify = (cache.getEntry(caches.NOTIFICATIONS, `lastDub`) > 0) && !settings.value.releasesNotifyDisabled?.[cachedMedia?.mediaListEntry?.status || 'NOTONLIST']?.includes('Dub') && ((!cachedMedia?.mediaListEntry && settings.value.releasesNotify?.includes('NOTONLIST')) || (cachedMedia?.mediaListEntry && settings.value.releasesNotify?.includes(cachedMedia?.mediaListEntry?.status)))
            if (notify && media.format !== 'MUSIC') {
                queueNotification({
                    id: media?.id,
                    idMal: media?.idMal ?? cachedMedia?.idMal,
                    title: anilistClient.title(media),
                    message: `Episode ${entry.episodeNumber} has been delayed until ` + (entry?.delayedIndefinitely && !entry.status?.toUpperCase()?.includes('FINISHED') ? 'further notice, production has been suspended' : entry.delayedIndefinitely ? 'further notice, this is determined to be a partial dub so this episode will likely not be dubbed' : (new Date(entry?.delayedUntil).toLocaleString('en-US', {
                        weekday: 'long',
                        year: 'numeric',
                        month: 'short',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: true
                    }))) + '!',
                    icon: media?.coverImage?.medium,
                    iconXL: media?.coverImage?.extraLarge,
                    heroImg: media?.bannerImage || (media?.trailer?.id && `https://i.ytimg.com/vi/${media?.trailer?.id}/hqdefault.jpg`),
                    episode: entry?.episodeNumber,
                    timestamp: Math.floor(new Date().getTime() / 1000) - 5,
                    format: media?.format,
                    delayed: true,
                    dub: true,
                    click_action: 'VIEW',
                    button: [{ text: 'View Anime', activation: `shiru://anime/${media?.id}` }],
                    activation: {
                        type: 'protocol',
                        launch: `shiru://anime/${media?.id}`
                    }
                })
            }
            cache.setEntry(caches.NOTIFICATIONS, 'delayedDubs', (current) => [...current, `${media?.id}:${entry.episodeNumber}:${entry.delayedUntil}`])
        }
    }

    async findNewNotifications() {
        for (const type of ['Dub', 'Sub', 'Hentai']) {
            if (type === 'Hentai' && settings.value.adult !== 'hentai') return
            const key = `${type.toLowerCase()}Announce`
            const notifyKey = `announced${type}s`
            const airingListKey = `${type === 'Hentai' ? 'sub' : type.toLowerCase()}AiringLists`

            debug(`Checking for new ${type} Schedule notifications`)
            const newNotifications = (await airingSchedule[airingListKey].value)?.filter(entry => (entry?.unaired && ((type !== 'Hentai' && !(entry?.media?.media?.genres || entry?.genres)?.includes('Hentai')) || (type === 'Hentai' && (entry?.media?.media?.genres || entry?.genres)?.includes('Hentai'))) && !cache.getEntry(caches.NOTIFICATIONS, notifyKey).includes(entry?.media?.media?.id || entry?.id))).map(entry => entry?.media?.media || entry)
            debug(`Found ${newNotifications?.length} new ${type} notifications`)
            if (!newNotifications?.length) continue
            const uncachedIDs = [...new Set(newNotifications.map(media => media.id).filter(id => id && !cache.getMedia(id)?.id))]
            if (uncachedIDs.length) await anilistClient.searchAllIDS({ id: uncachedIDs })
            for (const media of newNotifications) {
                const cachedMedia = await anilistClient.requestMedia(media?.id)
                if (settings.value[key] !== 'none' && media?.id) {
                    const res = await Helper.getClient().userLists.value
                    const isFollowing = () => {
                        if (!res?.data && res?.errors) throw res.errors[0]
                        if (!isAuthorized()) return false
                        const mediaList = alToken
                            ? (res.data.MediaListCollection?.lists || []).find(({ status }) => status === 'CURRENT' || status === 'REPEATING' || status === 'COMPLETED' || status === 'PAUSED' || status === 'PLANNING')?.entries
                            : (res.data.MediaList || []).filter(({ node }) => node.my_list_status.status === mapStatus('CURRENT') || node.my_list_status.is_rewatching || node.my_list_status.status === mapStatus('COMPLETED') || node.my_list_status.status === mapStatus('PAUSED') || node.my_list_status.status === mapStatus('PLANNING'))
                        if (!mediaList) return false
                        return (cachedMedia?.relations?.edges?.map(edge => edge.node.id) || []).some(id => (alToken ? mediaList.map(({ media }) => media.id) : mediaList.map(({ node }) => node.id)).includes(id))
                    }
                    const notify = (cache.getEntry(caches.NOTIFICATIONS, `last${type}`) > 0) && (settings.value[key] === 'all' || isFollowing())
                    if (notify && media.format !== 'MUSIC') {
                        queueNotification({
                            id: media?.id,
                            idMal: media?.idMal ?? cachedMedia?.idMal,
                            title: anilistClient.title(media),
                            message: `${type === 'Dub' ? 'A dub has just been' : 'Was recently'} announced for ` + (new Date(type === 'Dub' ? media?.airingSchedule?.nodes?.[0]?.airingAt : media?.airingSchedule?.nodes?.[0]?.airingAt * 1000).toLocaleString('en-US', {
                                weekday: 'long',
                                year: 'numeric',
                                month: 'short',
                                day: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                                hour12: true
                            })) + '!',
                            icon: media?.coverImage?.medium,
                            iconXL: media?.coverImage?.extraLarge,
                            heroImg: media?.bannerImage || (media?.trailer?.id && `https://i.ytimg.com/vi/${media?.trailer?.id}/hqdefault.jpg`),
                            timestamp: Math.floor(new Date().getTime() / 1000) - 5,
                            format: media?.format,
                            dub: type === 'Dub',
                            click_action: 'VIEW',
                            button: [{ text: 'View Anime', activation: `shiru://anime/${media?.id}` }],
                            activation: {
                                type: 'protocol',
                                launch: `shiru://anime/${media?.id}`
                            }
                        })
                    }
                    cache.setEntry(caches.NOTIFICATIONS, notifyKey, (current) => [...current, media?.id])
                }
            }
        }
    }

    getMediaForRSS(page, perPage, type, background = false) {
        const res = this._getMediaForRSS(page, perPage, type, background)
        res.catch(error => {
            toast.error('Search Failed', {
                description: `Failed to load media for home feed for ${type}!\n` + error.message,
                respectLevel: true
            })
            debug(`Failed to load media for home feed for ${type}`, error.stack)
        })
        return Array.from({ length: perPage }, (_, i) => ({ type: 'episode', data: res.then(items => items[i]) }))
    }

    async _getMediaForRSS(page, perPage, type, background = false) {
        debug(`Getting media for schedule feed (${type}) page ${page} perPage ${perPage}`)
        const currentTime = Math.floor(Date.now() / 1000)
        const route = type.toLowerCase()
        const airedLists = airingSchedule[`${route}AiredLists`]
        let res = (await airedLists.value) || []
        const section = settings.value.homeSections.find(s => s[0] === `${type}${type === `Hentai` ? `` : `bed`} Releases`)
        if (section && section[2].length > 0) res = res.filter(episode => section[2].includes(episode.format) && (section[2].includes('TV_SHORT') || !episode.duration || (episode.duration >= 12)))
        const filteredRes = await Promise.all(res.map(async episode => {
            if (!settings.value.preferDubs) return true
            const media = await anilistClient.requestMedia(episode.id)
            if (media?.status === 'FINISHED' && !['CURRENT', 'REPEATING'].includes(media.mediaListEntry?.status)) return true
            if (!(await malDubs.isDubMedia(episode))) return true
            const currentMedia = await anilistClient.requestMedia(episode.id)
            if (!currentMedia) return true
            const subbed = await isSubbedProgress(currentMedia, Helper.getClient().userLists)
            return type === 'Dub' ? !subbed : subbed
        }))
        res = res.filter((_, index) => filteredRes[index])
        const cachedAiredLists = this[`${type.toLowerCase()}AiredListsCache`].value[`${page}-${perPage}`]
        const paginatedLists = res.slice((page - 1) * perPage, page * perPage) || []
        const ids = paginatedLists.map(({ id }) => id).filter(Boolean)

        if (!background) hasNextPage.value = ids.length === perPage
        if (!ids.length || (type === 'Hentai' && settings.value.adult !== 'hentai')) return []

        if (cachedAiredLists && JSON.stringify(cachedAiredLists.airedLists) === JSON.stringify(res)) return cachedAiredLists.results
        debug(`Episode Feed (${type}) has changed, updating`)

        const missedIDS = res.filter(media => cache.getEntry(caches.NOTIFICATIONS, `last${type}`) > 0 && ((Math.floor(new Date(media.episode.airedAt).getTime() / 1000) >= cache.getEntry(caches.NOTIFICATIONS, `last${type}`)) || (Math.floor(new Date(media.episode.addedAt).getTime() / 1000) >= cache.getEntry(caches.NOTIFICATIONS, `last${type}`)))).filter(media => !ids.includes(media.id)).sort((a, b) => new Date(b.episode.addedAt) - new Date(a.episode.addedAt)).slice(0, 300).map(media => media.id).filter(Boolean)
        const medias = await anilistClient.searchAllIDS({ id: Array.from(new Set([...ids, ...missedIDS])) })
        if (!medias?.data && medias?.errors) throw medias.errors[0]

        const items = {
            ...medias,
            data: {
                ...medias.data,
                Page: {
                    ...medias.data.Page,
                    media: paginatedLists.map(({ id, episode }) => {
                        return {
                            ...Object.fromEntries(medias?.data?.Page?.media.map(media => [media.id, media]))[id],
                            episode: episode
                        }
                    })
                }
            }
        }
        const combinedItems = {
            ...medias,
            data: {
                ...medias.data,
                Page: {
                    ...medias.data.Page,
                    media: [
                        ...items.data.Page.media,
                        ...res.filter(({id}) => missedIDS.includes(id)).filter(({ id, episode }) => !paginatedLists.some(item => item.id === id && item.episode === episode)).map(({id, episode}) => {
                        return {
                            ...Object.fromEntries(medias?.data?.Page?.media.map(media => [media.id, media]))[id],
                            episode: episode
                        }
                    })]
                }
            }
        }

        // Filter out undefined media, this will only ever occur if the media isAdult or is Genre Hentai and the user doesn't have the adult or hentai setting enabled.
        items.data.Page.media = items.data.Page.media.filter(entry => entry && entry.id)
        combinedItems.data.Page.media = combinedItems.data.Page.media.filter(entry => entry && entry.id)

        const results = this.structureResolveResults(items, type)
        if (type === 'Dub' || type === 'Sub' || type === 'Hentai') {
            const lastNotified = cache.getEntry(caches.NOTIFICATIONS, `last${type}`)
            const newReleases = combinedItems?.data?.Page?.media?.filter(media => {
                const airedAt = Math.floor(new Date(media.episode.airedAt).getTime() / 1_000)
                const addedAt = Math.floor(new Date(media.episode.addedAt).getTime() / 1_000)
                // skip if more than 10 minutes in the future, likely a bad entry...
                return (!(airedAt > currentTime + 600) && airedAt >= lastNotified) || (!(addedAt > currentTime + 600) && addedAt >= lastNotified)
            })
            debug(`Found ${newReleases?.length} new ${type} releases, notifying...`)
            if (newReleases && settings.value.releasesNotify?.length > 0 && lastNotified > 0) {
                for (const media of newReleases) {
                    const addedAt = Math.floor(new Date(media.episode.addedAt).getTime() / 1000)
                    const notify = !settings.value.releasesNotifyDisabled?.[media?.mediaListEntry?.status || 'NOTONLIST']?.includes(type) && ((!media?.mediaListEntry && settings.value.releasesNotify?.includes('NOTONLIST')) || (media?.mediaListEntry && settings.value.releasesNotify?.includes(media?.mediaListEntry?.status)))
                    debug(`Attempting to notify for ${media?.id}:${media?.title?.userPreferred}...`)
                    if (notify && (type === 'Dub' || !settings.value.preferDubs || (media?.status === 'FINISHED' && !['CURRENT', 'REPEATING']?.includes(media?.mediaListEntry?.status)) || !(await malDubs.isDubMedia(media)) || await isSubbedProgress(media, Helper.getClient().userLists)) && media.format !== 'MUSIC') {
                        queueNotification({
                            id: media?.id,
                            idMal: media?.idMal,
                            title: anilistClient.title(media),
                            message: `${media.format !== 'MOVIE' ? `${media?.episodes === media?.episode?.aired ? `The wait is over! ` : ''}Episode ${media?.episode?.aired}` : `The Movie`} (${type}) is out in ${type === 'Dub' ? 'the United States' : 'Japan'}, ${media.format !== 'MOVIE' && media?.episodes === media?.episode?.aired ? `this season should be available to binge soon!` : media.format !== 'MOVIE' ? `it should be available soon.` : `, if this is a theatrical release it will likely a few months before it is available for streaming.`}`,
                            icon: media?.coverImage?.medium,
                            iconXL: media?.coverImage?.extraLarge,
                            heroImg: media?.bannerImage || (media?.trailer?.id && `https://i.ytimg.com/vi/${media?.trailer?.id}/hqdefault.jpg`),
                            episode: media?.episode?.aired,
                            timestamp: addedAt,
                            format: media?.format,
                            dub: type === 'Dub',
                            click_action: 'PLAY',
                            button: [{ text: 'View Anime', activation: `shiru://anime/${media?.id}` }],
                            activation: {
                                type: 'protocol',
                                launch: `shiru://anime/${media?.id}`
                            }
                        })
                        debug(`Successfully notified for ${media?.id}:${media?.title?.userPreferred}!`)
                    } else {
                        debug(`Failed to notify for ${media?.id}:${media?.title?.userPreferred}:${notify}:${(type === 'Dub' || !settings.value.preferDubs || (media?.status === 'FINISHED' && !['CURRENT', 'REPEATING']?.includes(media?.mediaListEntry?.status)) || !(await malDubs.isDubMedia(media)) || await isSubbedProgress(media, Helper.getClient().userLists))}:${(media.format !== 'MUSIC')}`)
                    }
                }
            }
            if ((newReleases?.length > 0) || (lastNotified <= 1)) cache.setEntry(caches.NOTIFICATIONS, `last${type}`, currentTime)
        }

        this[`${type.toLowerCase()}AiredListsCache`].value[`${page}-${perPage}`] = {
            airedLists: res,
            results
        }

        return results
    }

    async structureResolveResults (items, type) {
        const results = items?.data?.Page?.media?.map((media) => ({ media, episode: media.episode.aired, date: new Date(media.episode.airedAt) }))
        return results.filter(result => result.media && result.media.id).map(async (result) => {
            const res = {
                ...result,
                parseObject: {
                    audio_term: (type === 'Dub' ? 'English Audio' : 'Japanese Audio')
                },
                episodeData: undefined,
                onclick: undefined
            }
            try {
                res.episodeData = (await getEpisodeMetadataForMedia(res.media))?.[res.episode]
            } catch (error) {
                debug(`Warn: failed fetching episode metadata for ${res.media.title?.userPreferred} episode ${res.episode}: ${error.stack} on feed (${type})`, error)
            }
            res.onclick = () => {
                handlePlay(res.media?.id, res.episode, true)
                return true
            }
            if (res.media?.format === 'MOVIE' && (res.media?.episodes ?? 0) <= 1) delete res.episode
            return res
        })
    }
}

export const airingFeeds = new AiringFeeds()
