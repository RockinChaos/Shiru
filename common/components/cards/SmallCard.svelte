<script>
  import { onMount, onDestroy } from 'svelte'
  import PreviewCard from '@/components/cards/PreviewCard.svelte'
  import { airingAt, getAiringInfo, formatMap } from '@/modules/anime/anime.js'
  import { createListener } from '@/modules/util.js'
  import { hoverClick, getInteractionMethod } from '@/modules/lib/click.js'
  import SmartImage from '@/components/visual/SmartImage.svelte'
  import AudioLabel from '@/components/AudioLabel.svelte'
  import CardStatus from '@/components/cards/CardStatus.svelte'
  import { anilistClient, currentYear } from '@/modules/providers/anilist/anilist.js'
  import { CalendarDays, Tv, ThumbsUp, ThumbsDown } from '@/modules/lib/icons.js'
  import { mediaCache, fromCache } from '@/modules/cache.js'
  import { settings } from '@/modules/settings.js'
  import { modal } from '@/modules/navigation.js'
  import { writable } from 'simple-store-svelte'

  /** @type {{
   *   data: import('@/modules/providers/anilist/al.d.ts').Media,
   *   animation?: 'enter' | 'update' | 'none',
   *   cardKey?: string,
   *   type?: any,
   *   variables?: any
   * }} */
  const { data, animation = 'enter', cardKey = undefined, type = null, variables = null } = $props()

  let previousMedia
  const media = $derived.by(() => {
    previousMedia = fromCache($mediaCache, previousMedia ?? mediaCache.value[data?.id])
    return previousMedia
  })
  function viewMedia() {
    clearTimeouts()
    if (variables?.fileEdit) variables.fileEdit(media)
    else modal.open(modal.ANIME_DETAILS, media)
  }

  const { reactive, init } = createListener(['btn', 'scoring', 'mute', 'preview-safe-area'])

  let preview = $state(false)
  let ignoreFocus = false
  function setHoverState(state, tapped = false) {
    const focused = document.activeElement
    if (container && focused?.offsetParent != null && (container.contains(focused)) && (!previewCard || !previewCard.contains(focused))) ignoreFocus = true
    if (settings.value.cardPreview) preview = state
    else if (state && tapped) viewMedia()
  }

  let container = $state()
  let previewCard = $state()
  let focusTimeout = $state()
  let blurTimeout
  function handleFocus() {
    if (ignoreFocus || preview || !['keyboard', 'dpad'].includes(getInteractionMethod())) return
    clearTimeouts()
    focusTimeout = setTimeout(() => {
      if (settings.value.cardPreview) {
        preview = true
        ignoreFocus = true
        document.addEventListener('pointerup', handleOutsideClick)
      }
    }, 800)
    focusTimeout.unref?.()
  }
  function handleBlur() {
    clearTimeouts()
    blurTimeout = setTimeout(() => {
      const focused = document.activeElement
      const stillFocused = focused?.offsetParent != null
      if (!stillFocused && container?.matches(':hover')) return
      const lostFocus = container && (!stillFocused || !container.contains(focused))
      const lostPreviewFocus = previewCard && (!stillFocused || !previewCard.contains(focused))
      if (lostFocus && lostPreviewFocus) {
        preview = false
        ignoreFocus = false
        document.removeEventListener('pointerup', handleOutsideClick)
      } else if (lostFocus || (previewCard && previewCard.contains(focused))) ignoreFocus = false
    })
    blurTimeout.unref?.()
  }
  function handleOutsideClick(event) {
    if (container && previewCard && !container.contains(event.target) && !previewCard.contains(event.target)) {
      preview = false
      ignoreFocus = false
      document.removeEventListener('pointerup', handleOutsideClick)
    }
  }
  function clearTimeouts() {
    clearTimeout(focusTimeout)
    clearTimeout(blurTimeout)
  }

  let airingInterval
  const airingInfo = writable(null)
  onMount(() => {
    container.addEventListener('focusout', handleBlur)
    const _airingAt = media && variables?.scheduleList && airingAt(media, variables)
    if (_airingAt) {
      airingInfo.set(getAiringInfo(_airingAt))
      airingInterval = setInterval(() => (airingInfo.set(getAiringInfo(_airingAt))), 60_000)
      airingInterval.unref?.()
    }
  })
  onDestroy(() => {
    document.removeEventListener('pointerup', handleOutsideClick)
    container?.removeEventListener?.('focusout', handleBlur)
    init(false)
    clearTimeouts()
    clearTimeout(airingInterval)
  })
  $effect(() => init(preview))
  $effect(() => {
    if (preview) clearTimeout(focusTimeout)
  })
</script>

<div bind:this={container} data-card-key={cardKey} class='d-flex px-md-20 px-sm-10 px-5 py-20 position-relative small-card-ct' class:no-feedback={!$reactive} use:hoverClick={[viewMedia, setHoverState, viewMedia, true]} onfocus={handleFocus}>
  {#if preview}
    <PreviewCard {media} {type} _variables={variables} bind:element={previewCard}/>
  {/if}
  <div class='item w-full load-in small-card d-flex flex-column cursor-pointer' class:update-in={animation === 'update'} class:no-animation={animation === 'none'} class:airing={$airingInfo?.episode?.match(/out for/i)}>
    {#if $airingInfo}
      <div class='w-full text-center pb-10'>
        {$airingInfo.episode}<br />
        <span class='font-weight-bold {$airingInfo.episode.match(/out for/i) ? `text-success` : `text-light`}'>{$airingInfo.time}</span>
      </div>
    {/if}
    <div class='d-inline-block position-relative mb-11'>
      <span class='airing-badge rounded-10 font-weight-semi-bold text-light bg-success' class:d-none={!$airingInfo?.episode?.match(/out for/i)}>AIRING</span>
      <SmartImage class='d-inline-block img-cover cover-ratio w-full h-full card-img' color={media.coverImage?.color || 'var(--tertiary-color)'} images={[media.coverImage.extraLarge, media.coverImage?.medium, 'no_image_cover.jpg']}/>
      {#if !variables?.scheduleList}
        <AudioLabel {media} scaled={true} />
      {/if}
    </div>
    {#if type || type === 0}
      <div class='context-type d-flex align-items-center'>
        {#if Number.isInteger(type) && type >= 0}
          <ThumbsUp fill='currentColor' class='pr-5 pb-5 {type === 0 ? `text-muted` : `text-success`}' size='2rem' />
        {:else if Number.isInteger(type) && type < 0}
          <ThumbsDown fill='currentColor' class='text-danger pr-5 pb-5' size='2rem' />
        {/if}
        {(Number.isInteger(type) ? Math.abs(type).toLocaleString() + (type >= 0 ? ' like' : ' dislike') + ((type !== 1 && type !== -1) ? 's' : '') : type)}
      </div>
    {/if}
    <div class='text-white font-weight-bold card-title line-clamp-2 overflow-hidden flex-shrink-0' class:has-status={media.mediaListEntry?.status} class:mb-10={type || type === 0}>
      <CardStatus status={media.mediaListEntry?.status} />
      {anilistClient.title(media)}
    </div>
    <div class='card-details font-size-125 font-weight-medium d-flex flex-row pt-5 mt-auto justify-content-between w-full text-muted'>
      <div class='d-flex align-items-center gap-5 pr-5 min-w-0'>
        <CalendarDays class='flex-shrink-0' size='1.3rem' strokeWidth='2.25' />
        <span class='line-height-1 text-capitalize text-truncate'><span class='season'>{media.season?.toLowerCase()}</span> {media.seasonYear || media.startDate?.year || (media.status === 'NOT_YET_RELEASED' && 'TBA') || (media.status === 'RELEASING' && currentYear) || 'N/A'}</span>
      </div>
      <div class='d-flex align-items-center gap-5 text-right min-w-0'>
        <span class='line-height-1 text-truncate'>{formatMap[media.format]}</span>
        <Tv class='flex-shrink-0' size='1.3rem' strokeWidth='2.25' />
      </div>
    </div>
  </div>
</div>

<style>
  .airing::before {
    inset: -1.3rem;
    border-radius: .4rem;
  }
  .airing-badge {
    right: -1rem;
  }
  .small-card-ct:hover:has(> :global(.card-preview)) {
    z-index: 30;
    /* fixes transform scaling on click causing z-index issues */
  }
  .card-details {
    container-type: inline-size;
  }
  .card-details :global(svg) {
    opacity: .75;
  }
  @container (max-width: 17.7rem) {
    .season {
      display: none;
    }
  }
</style>
