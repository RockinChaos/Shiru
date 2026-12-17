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
    import { matchPhrase, baseFontSize, batchLayout } from '@/modules/util.js'
    import { writable } from 'simple-store-svelte'
    import { Mic, MicOff, Captions, ClockFading, Adult } from '@/modules/lib/icons.js'
    import DetailBadge from '@/components/cards/DetailBadge.svelte'
    import Debug from 'debug'
    const debug = Debug('ui:audio-label')

    /** @type {{
     *   media?: import('@/modules/providers/anilist/al.d.ts').Media,
     *   data?: any,
     *   scaled?: boolean,
     *   banner?: boolean,
     *   episode?: boolean,
     *   episodeList?: boolean,
     *   dubbed?: boolean,
     *   subbed?: boolean,
     *   icons?: boolean
     * }} */
    const {
        media = null,
        data = null,
        scaled = false,
        banner = false,
        episode = false,
        episodeList = false,
        dubbed = false,
        subbed = false,
        icons = false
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

    /** @param {HTMLElement} node */
    function markFirstInRow(node) {
        const measure = () => {
            const rows = {}
            for (const item of node.querySelectorAll('.audio-label')) (rows[item.offsetTop] ||= []).push(item)
            const tops = Object.keys(rows).map(Number).sort((a, b) => a - b)
            return () => tops.forEach((top, row) => rows[top].forEach((item, i) => {
                item.classList.toggle('first-audio', i === 0)
                item.classList.toggle('last-audio', i === rows[top].length - 1)
                item.classList.toggle('row-above', row < tops.length - 1)
                item.classList.toggle('row-below', row > 0)
            }))
        }
        const mark = () => batchLayout(measure)
        mark()
        const observer = new ResizeObserver(mark)
        observer.observe(node)
        return { update: mark, destroy: () => observer.disconnect() }
    }

    const baseWidth = $derived(19 * $baseFontSize)
    let coverWidth = $state()
    const scale = $derived(.95 * Math.max(coverWidth && baseWidth ? Math.min(coverWidth / baseWidth, .9) : .9, .75))
    /** @param {HTMLElement} node */
    function trackCover(node) {
        if (!scaled) return
        const observer = new ResizeObserver(([entry]) => {
            const width = entry.contentRect.width
            if (Math.abs(width - coverWidth) < 1) return
            coverWidth = width
        })
        observer.observe(node.parentElement)
        return { destroy: () => observer.disconnect() }
    }
    $effect(() => getDubEpisodes($dubAiredLists, $dubAiring, media).catch(error => debug('Could not load dub episodes', error)))
    $effect(() => setLabel($dubLists, media, data?.parseObject).catch(error => debug('Could not load dub information', error)))
</script>
{#snippet label(Icon, color, count = 0, layer = 1, size = '1.8rem')}
    <div class='audio-label text-dark font-weight-bold line-height-1 d-flex align-items-center position-relative h-full' class:icon-only={!count} class:vertical-flip={!episodeList} style:--tab={color} style:z-index={layer}>
        <Icon {size} strokeWidth={size === '2rem' ? 1.5 : 2} />
        {#if count}<span class='ml-3 mt-2'>{count}</span>{/if}
    </div>
{/snippet}
{#if settings.value.cardAudio && (media || banner || episodeList)}
    {#if !banner && !episodeList}
        {const dubCount = $derived(Number(dubEpisodes) || 0)}
        {const subCount = $derived(Math.max(Number(media.status !== 'NOT_YET_RELEASED' && media.status !== 'CANCELLED' && getMediaMaxEp(media, (media.status !== 'FINISHED'))) || 0, dubCount))}
        <div use:markFirstInRow={[$isDubbed, $isPartial, dubEpisodes, media.mediaListEntry?.progress, media.isAdult]} use:trackCover class='audio-tabs audio-tab-row mb--7 position-absolute right-0 d-flex flex-row-reverse flex-wrap align-items-end justify-content-start h-20 z-1' style:--label-scale={scaled ? scale : undefined}>
            {@render label(Captions, 'var(--septenary-color)', subCount, 5, '2rem')}
            {#if $isDubbed || ($isPartial && dubCount)}
                {@render label(DubIcon, $isPartial ? 'var(--octonary-color)' : 'var(--senary-color)', dubCount, 4)}
            {/if}
            {#if media.mediaListEntry?.progress}
                {@render label(ClockFading, 'var(--current-color)', media.mediaListEntry.progress, 3)}
            {/if}
            {#if $isPartial && !dubCount}
                {@render label(MicOff, 'var(--octonary-color)', 0, 2)}
            {/if}
            {#if media.isAdult}
                {@render label(Adult, 'var(--quinary-color)')}
            {/if}
        </div>
    {:else if episodeList}
        <div use:markFirstInRow={[dubbed, subbed]} class='audio-tabs-list audio-tab-row position-absolute bottom-0 right-0 d-flex flex-row-reverse h-20 z-1'>
            {#if subbed}
                {@render label(Captions, 'var(--septenary-color)', 0, 5, '2rem')}
            {/if}
            {#if dubbed}
                {@render label(Mic, 'var(--senary-color)', 0, 4)}
            {/if}
        </div>
    {:else}
        {const multiAudio = $derived((matchPhrase(data?.parseObject?.file_name, ['Multi Audio', 'Dual Audio'], 3) || matchPhrase(data?.parseObject?.file_name, ['Dual'], 1)) || (banner && !episode && ($isDubbed || $isPartial)))}
        {const dubText = $derived($isDubbed ? 'Dub' : $isPartial ? 'Partial Dub' : '')}
        {const subText = $derived(!dubText || multiAudio ? 'Sub' : '')}
        {#if icons}
            <span class='d-inline-flex align-items-center audio-icons' role='img' aria-label={[dubText, subText].filter(Boolean).join(' | ')}>
                {#if dubText}
                    <DubIcon size='1.5rem' strokeWidth='2' class='icon-raised {$isDubbed ? `audio-dub text-senary` : `audio-partial text-octonary`}' />
                {/if}
                {#if subText}
                    <Captions size='1.5rem' strokeWidth='1.7' class='icon-raised audio-sub' />
                {/if}
            </span>
        {:else}
            {#if subText}
                <DetailBadge icon={Captions}>{subText}</DetailBadge>
            {/if}
            {#if dubText}
                <DetailBadge icon={DubIcon}>{dubText}</DetailBadge>
            {/if}
        {/if}
    {/if}
{/if}

<style>
    .audio-tab-row {
        --shadow-direction: 1;
        filter: drop-shadow(-.1rem calc(.15rem * var(--shadow-direction)) .15rem hsla(var(--black-color-hsl), .45)) drop-shadow(-.15rem calc(.3rem * var(--shadow-direction)) .5rem hsla(var(--black-color-hsl), .3));
    }
    /* Flipped so extra rows stack upward, which flips the shadow too. */
    .audio-tabs {
        --shadow-direction: -1;
        --label-scale: 1;
        bottom: calc(var(--label-scale) * 1rem - .75rem);
        width: calc(100% / var(--label-scale));
        margin-right: calc(.3rem * var(--label-scale) - .45rem);
        transform: scaleY(-1) scale(var(--label-scale));
        transform-origin: right;
    }
    .audio-tabs-list {
        margin-right: .3rem;
    }
    .audio-label {
        padding: 0 1rem;
        margin-right: -.3rem;
    }
    .audio-label.icon-only:not(:first-child) {
        padding-right: .5rem;
    }
    .audio-label::before {
        content: '';
        position: absolute;
        top: -1px;
        bottom: 0;
        left: 0;
        right: calc(.3rem - 1px);
        z-index: -1;
        background: var(--audio-tab-shine), var(--tab);
        transform-origin: bottom left;
        transform: skewX(-22deg);
    }
    .audio-tab-row :global(.audio-label.first-audio) {
        --tab-top-radius: var(--border-radius);
        --tab-bottom-radius: var(--border-radius);
        clip-path: inset(-1px 0 -1px -3rem round 0 var(--tab-top-radius) var(--tab-bottom-radius) 0);
    }
    .audio-tab-row :global(.audio-label.row-above) {
        --tab-top-radius: 0;
    }
    .audio-tab-row :global(.audio-label.row-below) {
        --tab-bottom-radius: 0;
    }
    .audio-tab-row :global(.audio-label.first-audio)::before {
        right: -1rem;
    }
    .audio-tab-row :global(.audio-label.last-audio)::before {
        border-radius: .35rem 0 0 .35rem;
    }
    .audio-icons > :global(* + *) {
        margin-left: .05rem;
    }
    .audio-icons :global(.audio-dub:first-child) {
        margin-left: -.14rem;
    }
    .audio-icons :global(.audio-partial:first-child) {
        margin-left: .06rem;
    }
    .audio-icons :global(.audio-sub) {
        color: color-mix(in srgb, var(--septenary-color) 70%, white);
    }
</style>
