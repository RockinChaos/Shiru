import { printError, status, previousStatus } from '@/modules/networking.js'
import { cache, caches } from '@/modules/cache.js'
import { uniqueStore } from '@/modules/util.js'
import { writable } from 'simple-store-svelte'
import equal from 'fast-deep-equal/es6'
import Debug from 'debug'
const debug = Debug('ui:airingschedule')

/** Dub Schedule and Sub/Hentai Schedule */
class AiringSchedule {
    lastUpdated = writable()
    subAiring = writable([])
    dubAiring = writable([])
    subAiringLists = writable(Promise.resolve([]))
    dubAiringLists = writable(Promise.resolve([]))
    subAiredLists = writable()
    dubAiredLists = writable()
    hentaiAiredLists = writable()

    constructor() {
        this.lastUpdated.value = cache.cachedEntry(caches.QUERY_RSS, 'anischedule-manifest', true)?.then(value => value || {}) || {}
        this.lastUpdated.subscribe(lastUpdated => cache.cacheEntry(caches.QUERY_RSS, 'anischedule-manifest', { mappings: true }, lastUpdated, Date.now() + 315_000))

        this.subAiringLists.value = this.feedFromManifest('sub', true)
        this.dubAiringLists.value = this.feedFromManifest('dub', true)
        this.subAiredLists.value = this.feedFromManifest('sub')
        this.dubAiredLists.value = this.feedFromManifest('dub')
        this.hentaiAiredLists.value = this.feedFromManifest('hentai')

        this.dubAiringLists.subscribe(async value  => (this.dubAiring.value = await value))
        this.subAiringLists.subscribe(async value  => (this.subAiring.value = await value))

        uniqueStore(status).subscribe(value => {
            if (!(previousStatus.value.match(/offline/i) && value === 'online')) return
            for (const [list, type, schedule] of [['subAiringLists', 'sub', true], ['dubAiringLists', 'dub', true], ['subAiredLists', 'sub'], ['dubAiredLists', 'dub'], ['hentaiAiredLists', 'hentai']]) {
                Promise.resolve(this[list].value).catch(() => {
                    debug(`Back online, retrying ${list} as it previously failed to load`)
                    this[list].value = this.feedFromManifest(type, schedule)
                })
            }
        })
    }

    async getFeed(feed) {
        let res = {}
        try {
            res = await fetch(`${atob('aHR0cHM6Ly9yYXcuZ2l0aHVidXNlcmNvbnRlbnQuY29tL1JvY2tpbkNoYW9zL0FuaVNjaGVkdWxlL21hc3Rlci9yYXc=')}/${feed}.json?timestamp=${new Date().getTime()}`, { method: 'GET' })
        } catch (e) {
            if (!res || res.status !== 404) throw e
        }
        if (!res.ok && (res.status === 429 || res.status >= 500)) throw res
        let json = null
        try {
            json = await res.json()
        } catch (error) {
            if (res.ok) printError('Search Failed', 'Failed to fetch the anime schedule(s)!', error)
        }
        if (!res.ok) {
            if (json) {
                for (const error of json?.errors || []) printError('Search Failed', 'Failed to fetch the anime schedule(s)!', error)
            } else printError('Search Failed', 'Failed to fetch the anime schedule(s)!', res)
        }
        if (!json) throw res
        return json
    }

    async feedFromManifest(type, schedule = false) {
      const manifest = await this.manifestChanged()
      const feed = `${type.toLowerCase()}${!schedule ? '-episode-feed' : '-schedule'}`
      const cachedSchedule = await cache.cachedEntry(caches.QUERY_RSS, `${feed}`, true)
      if (!cachedSchedule || manifest.force || (manifest.changed && (manifest.previousManifest?.[type === 'sub' ? 'subbed' : type === 'dub' ? 'dubbed' : 'hentai']?.[schedule ? 'schedule' : 'episodes'] !== manifest.currentManifest?.[type === 'sub' ? 'subbed' : type === 'dub' ? 'dubbed' : 'hentai']?.[schedule ? 'schedule' : 'episodes']))) {
        return this.feedChanged(type, schedule, false, manifest)
      }
      return cachedSchedule
    }

    manifestCache = null
    manifestChanged() {
        const now = Date.now()
        if (this.manifestCache && this.manifestCache.expiry > now) return this.manifestCache.promise
        const promise = (async () => {
          const previousManifest = structuredClone(await this.lastUpdated.value)
          let lastUpdated
            try {
                lastUpdated = await this.getFeed('last-updated')
            } catch (error) {
                if (previousManifest) {
                    debug(`Failed to request last updated manifest, this is likely due to an outage... falling back to cached data.`)
                    return { changed: false }
                } else {
                    debug(`Failed to request last updated manifest, this is likely due to an outage and no cached data was found... allowing attempts to fetch direct from source.`)
                    return { changed: true, force: true }
                }
            }
            if (!equal(previousManifest, lastUpdated)) {
                return { changed: true, previousManifest, currentManifest: lastUpdated  }
            }
            return { changed: false }
        })().catch((error) => {
            this.manifestCache.promise = { changed: true, force: true }
            debug(`Failed to request last updated manifest, this is likely due to an outage and no cached data was found... allowing attempts to fetch direct from source.`, error)
        })
        this.manifestCache = { promise, expiry: now + 60_000 }
        return promise
    }

    _lastUpdatedLock = Promise.resolve()
    async feedChanged(type, schedule = false, updateStore = true, manifest = null) {
        const feed = `${type.toLowerCase()}${!schedule ? '-episode-feed' : '-schedule'}`
        let content
        try {
            content = await this.getFeed(`${feed}`)
        } catch (error) {
            const cachedEntry = await cache.cachedEntry(caches.QUERY_RSS, `${feed}`, true)
            if (cachedEntry) {
                debug(`Failed to request RSS schedule for ${feed}, this is likely due to an outage... falling back to cached data.`)
                content = cachedEntry
            }
            else throw error
        }
        const airedLists = this[`${type.toLowerCase()}AiredLists`]
        const res = !schedule && updateStore ? await airedLists.value : null
        if (!res || JSON.stringify(content) !== JSON.stringify(res)) {
            if (!schedule && updateStore) airedLists.value = content
            cache.cacheEntry(caches.QUERY_RSS, `${feed}`, { mappings: true }, content, Date.now() + 315_000)
            if (manifest?.currentManifest) {
                const feedKey = type === 'sub' ? 'subbed' : type === 'dub' ? 'dubbed' : 'hentai'
                const dataKey = schedule ? 'schedule' : 'episodes'
                this._lastUpdatedLock = this._lastUpdatedLock.then(async () => {
                    const previousManifest = (await this.lastUpdated.value) || {}
                    if (!previousManifest[feedKey]) previousManifest[feedKey] = {}
                    previousManifest[feedKey][dataKey] = manifest.currentManifest[feedKey]?.[dataKey] || previousManifest[feedKey][dataKey]
                    this.lastUpdated.value = Promise.resolve(previousManifest)
                })
                await this._lastUpdatedLock
            }
            return content
        }
        return null
    }
}

export const airingSchedule = new AiringSchedule()
