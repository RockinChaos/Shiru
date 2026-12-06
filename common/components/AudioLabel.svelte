<script module>
    /** @type {WeakMap<any[], { length: number, index: any }>} */
    const listIndexes = new WeakMap()

    /**
     * Builds a lookup once per list instead of every card scanning the whole list.
     * Rebuilt if the list length changes. Each list is only ever indexed one way.
     * @template T
     * @param {any[] | null | undefined} list
     * @param {(list: any[]) => T} build
     * @returns {T | null}
     */
    function indexed(list, build) {
        if (!Array.isArray(list)) return null
        const cached = listIndexes.get(list)
        if (cached?.length === list.length) return cached.index
        const index = build(list)
        listIndexes.set(list, { length: list.length, index })
        return index
    }
</script>
<script>
    import { settings } from '@/modules/settings.js'
    import { malDubs } from '@/modules/anime/animedubs.js'
    import { airingSchedule } from '@/modules/anime/airingschedule.js'
    import { getMediaMaxEp } from '@/modules/episodes.js'
    import { matchPhrase, resizeObserver } from '@/modules/util.js'
    import { writable } from 'simple-store-svelte'
    import { Mic, MicOff, Captions, ClockFading, Adult } from '@/modules/lib/icons.js'
    import Debug from 'debug'
    const debug = Debug('ui:audio-label')

    /** @type {{
     *   media?: import('@/modules/providers/anilist/al.d.ts').Media,
     *   data?: any,
     *   style?: string,
     *   banner?: boolean,
     *   viewAnime?: boolean,
     *   episode?: boolean,
     *   episodeList?: boolean,
     *   dubbed?: boolean,
     *   subbed?: boolean
     * }} */
    const {
        media = null,
        data = null,
        style = '',
        banner = false,
        viewAnime = false,
        episode = false,
        episodeList = false,
        dubbed = false,
        subbed = false
    } = $props()

    const { dubLists } = malDubs
    const { dubAiredLists, dubAiring } = airingSchedule

    const isDubbed = writable(false)
    const isPartial = writable(false)
    const DubIcon = $derived($isDubbed ? Mic : MicOff)

    let dubEpisodes = $state(null)
    async function getDubEpisodes(airedList, schedule, target) {
        if (banner || !target) return
        const aired = await airedList
        if (target !== media || airedList !== dubAiredLists.value || schedule !== dubAiring.value) return
        const airedCount = indexed(aired, list => list.reduce((counts, ep) => counts.set(ep.id, (counts.get(ep.id) || 0) + 1), new Map()))?.get(media.id) || 0
        // A dub on the schedule with no aired episodes yet is in production, so it shows '0' instead of every episode as dubbed.
        const episodes = String((($isDubbed || $isPartial) && airedCount) || (indexed(schedule, list => new Set(list.map(entry => entry.media?.media?.id)))?.has(media.id) && '0') || (!$isPartial && media.status !== 'RELEASING' && media.status !== 'NOT_YET_RELEASED' && Number(media.seasonYear || 0) < 2025 && getMediaMaxEp(media)) || '')
        if (dubEpisodes !== episodes) dubEpisodes = episodes
    }

    async function setLabel(list, target, parseObject) {
        if (!target?.idMal) {
            isDubbed.set(false)
            isPartial.set(false)
            return
        }
        const dubs = await list
        if (target !== media || list !== dubLists.value) return
        const episodeOrMedia = !episode || await malDubs.isDubMedia(parseObject, target)
        if (target !== media || list !== dubLists.value || parseObject !== data?.parseObject) return
        isDubbed.set(episodeOrMedia && (indexed(dubs?.dubbed, list => new Set(list))?.has(target.idMal) ?? false))
        isPartial.set(episodeOrMedia && (indexed(dubs?.incomplete, list => new Set(list))?.has(target.idMal) ?? false))
        await getDubEpisodes(dubAiredLists.value, dubAiring.value, target)
    }

    const markFirstInRow = resizeObserver((node) => {
        const items = Array.from(node.querySelectorAll('.audio-label'))
        if (!items.length) return
        items.forEach(i => i.classList.remove('first-audio'))
        const rows = {}
        items.forEach(item => {
            const top = item.offsetTop
            if (!rows[top]) rows[top] = []
            rows[top].push(item)
        })
        Object.values(rows).forEach(rowItems => rowItems[0]?.classList.add('first-audio'))
    })
    $effect(() => getDubEpisodes($dubAiredLists, $dubAiring, media).catch(error => debug('Could not load dub episodes', error)))
    $effect(() => setLabel($dubLists, media, data?.parseObject).catch(error => debug('Could not load dub information', error)))
</script>
{#if settings.value.cardAudio && (media || banner || episodeList)}
    {#if !banner && !episodeList}
        {const subEpisodes = $derived(String(media.status !== 'NOT_YET_RELEASED' && media.status !== 'CANCELLED' && getMediaMaxEp(media, (media.status !== 'FINISHED')) || (Number(dubEpisodes) > 0 && dubEpisodes) || ''))}
        <div use:markFirstInRow class='position-absolute bottom-0 right-0 w-full d-flex flex-row-reverse flex-wrap align-items-end justify-content-start h-20 vertical-flip z-1' {style} class:mb--7={!viewAnime} class:mb--3={viewAnime}>
            <div class='audio-label px-10 text-dark rounded-right font-weight-bold d-flex align-items-center vertical-flip h-full bg-septenary slant mrl-1 z-5'>
                <Captions size='2rem' strokeWidth='1.5' />
                <span class='d-flex align-items-center line-height-1' class:ml-3={(subEpisodes && subEpisodes.length > 0) || (dubEpisodes && Number(dubEpisodes) > 0)}><div class='line-height-1 mt-2'>{#if subEpisodes && (!dubEpisodes || (Number(subEpisodes) >= Number(dubEpisodes)))}{Number(subEpisodes)}{:else if dubEpisodes && (Number(dubEpisodes) > 0)}{Number(dubEpisodes)}{/if}</div></span>
            </div>
            {#if $isDubbed || ($isPartial && dubEpisodes && Number(dubEpisodes) > 0)}
                <div class='audio-label pl-10 pr-20 text-dark rounded-right font-weight-bold d-flex align-items-center vertical-flip h-full slant z-4 bg-senary' class:bg-octonary={$isPartial} class:w-icon={!dubEpisodes || dubEpisodes.length === 0 || Number(dubEpisodes) === 0} class:w-text={dubEpisodes && dubEpisodes.length > 0 && Number(dubEpisodes) > 0}>
                    <DubIcon size='1.8rem' strokeWidth='2' />
                    <span class='d-flex align-items-center line-height-1 ml-2'><div class='line-height-1 mt-2'>{#if Number(dubEpisodes) > 0}{Number(dubEpisodes)}{/if}</div></span>
                </div>
            {/if}
            {#if media.mediaListEntry?.progress}
                <div class='audio-label pl-10 pr-20 text-dark rounded-right font-weight-bold d-flex align-items-center vertical-flip h-full slant w-icon w-text bg-current z-3'>
                    <ClockFading size='1.8rem' strokeWidth='2' />
                    <span class='d-flex align-items-center line-height-1 ml-2'><div class='line-height-1 mt-2'>{Number(media.mediaListEntry?.progress)}</div></span>
                </div>
            {/if}
            {#if $isPartial && (!dubEpisodes || Number(dubEpisodes) <= 0)}
                <div class='audio-label pl-10 pr-20 text-dark rounded-right font-weight-bold d-flex align-items-center vertical-flip h-full slant z-2 bg-octonary' class:w-icon={!dubEpisodes || dubEpisodes.length === 0 || Number(dubEpisodes) === 0} class:w-text={dubEpisodes && dubEpisodes.length > 0 && Number(dubEpisodes) > 0}>
                    <MicOff size='1.8rem' strokeWidth='2' />
                    <span class='d-flex align-items-center line-height-1 ml-2'><div class='line-height-1 mt-2'>{#if Number(dubEpisodes) > 0}{Number(dubEpisodes)}{/if}</div></span>
                </div>
            {/if}
            {#if media.isAdult}
                <div class='audio-label pl-10 pr-15 text-dark rounded-right font-weight-bold d-flex align-items-center vertical-flip h-full lg-slant bg-quinary mrl-2 z-1'>
                    <Adult size='2rem' strokeWidth='1.8' />
                </div>
            {/if}
        </div>
    {:else if episodeList}
        <div class='position-absolute bottom-0 right-0 d-flex'>
            {#if dubbed}
                <div class='pl-10 pr-20 text-dark font-weight-bold d-flex align-items-center h-full bg-senary slant w-icon'>
                    <Mic size='1.8rem' strokeWidth='2' />
                </div>
            {/if}
            {#if subbed}
                <div class='px-10 z-10 text-dark rounded-right font-weight-bold d-flex align-items-center h-full bg-septenary slant mrl-1'>
                    <Captions size='2rem' strokeWidth='1.5' />
                </div>
            {/if}
        </div>
    {:else if !viewAnime}
        {const multiAudio = $derived((matchPhrase(data?.parseObject?.file_name, ['Multi Audio', 'Dual Audio'], 3) || matchPhrase(data?.parseObject?.file_name, ['Dual'], 1)) || (banner && !episode && ($isDubbed || $isPartial)))}
        {$isDubbed ? `Dub${ multiAudio ? ' | Sub' : ''}` : $isPartial ? `Partial Dub${ multiAudio ? ' | Sub' : ''}` : 'Sub'}
    {/if}
{/if}

<style>
    .w-icon {
        margin-right: -2rem;
    }
    .w-text {
        margin-right: -1.3rem;
    }
    .ml-2 {
        margin-left: 0.2rem;
    }
    .ml-3 {
        margin-left: 0.3rem;
    }
    .mrl-1 {
        margin-right: -.3rem;
    }
    .mrl-2 {
        margin-right: -1.3rem;
    }
    .slant {
        clip-path: polygon(15% -1px, 100% 0, 100% 100%, 0% calc(100% + 1px));
    }
    .lg-slant {
        clip-path: polygon(21% -1px, 100% 0, 100% 100%, 0% calc(100% + 1px));
    }
</style>
