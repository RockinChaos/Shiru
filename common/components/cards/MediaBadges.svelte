<script>
  import { formatMap } from '@/modules/anime/anime.js'
  import { getMediaMaxEp } from '@/modules/episodes.js'
  import { currentYear } from '@/modules/providers/anilist/anilist.js'
  import { Tv, Clapperboard, Timer, CalendarDays } from '@/modules/lib/icons.js'
  import { settings } from '@/modules/settings.js'
  import { batchLayout, onWidthChange } from '@/modules/util.js'
  import DetailBadge from '@/components/cards/DetailBadge.svelte'

  /** @type {{ media: import('@/modules/providers/anilist/al.d.ts').Media, hasSpoiler?: boolean, class?: string, children?: import('svelte').Snippet }} */
  const { media, hasSpoiler = false, class: className = '', children } = $props()

  const maxEp = $derived(getMediaMaxEp(media))
  const watching = $derived(['CURRENT', 'REPEATING', 'PAUSED', 'DROPPED'].includes(media.mediaListEntry?.status) && media.mediaListEntry?.progress)

  /** @param {HTMLElement} node */
  function fitEpisodes(node) {
    const measure = () => {
      const items = /** @type {HTMLElement[]} */ ([...node.children])
      const wraps = items.some(item => item.offsetTop > items[0].offsetTop)
      return () => node.classList.toggle('short-episodes', wraps)
    }
    const fit = () => {
      node.classList.remove('short-episodes')
      batchLayout(measure)
    }
    fit()
    // Extra badges can show up late, like the dub status once it loads.
    const observer = children && new MutationObserver(fit)
    observer?.observe(node, { childList: true })
    const stopWidth = children && onWidthChange(node, fit)
    return { update: fit, destroy: () => { observer?.disconnect(); stopWidth?.() } }
  }
</script>

<div class='detail-badges text-white text-capitalize d-flex flex-wrap {className}' use:fitEpisodes={[media.mediaListEntry?.progress, maxEp, media.season, media.seasonYear]}>
  {#if media.format}
    <DetailBadge icon={Tv}>{formatMap[media.format]}</DetailBadge>
  {/if}
  {#if maxEp > 1 || (maxEp !== 1 && watching)}
    <DetailBadge icon={Clapperboard}>
      {watching ? media.mediaListEntry.progress + ' / ' : ''}{maxEp && maxEp !== 0 && !(media.mediaListEntry?.progress > maxEp) ? maxEp : '?'}
      <span class='ep-full'>Episodes</span><span class='ep-short'>Eps.</span>
    </DetailBadge>
  {:else if media.duration && (!hasSpoiler || !['hermit'].includes($settings.spoilers))}
    <DetailBadge icon={Timer}>{media.duration} Minutes</DetailBadge>
  {/if}
  {#if media.season || media.seasonYear || media.startDate?.year || media.status === 'RELEASING'}
    <DetailBadge icon={CalendarDays}>{[media.season?.toLowerCase(), (media.seasonYear || media.startDate?.year || currentYear)].filter(s => s).join(' ')}</DetailBadge>
  {:else if media.status === 'NOT_YET_RELEASED'}
    <DetailBadge icon={CalendarDays}>Not Released</DetailBadge>
  {/if}
  {@render children?.()}
</div>
