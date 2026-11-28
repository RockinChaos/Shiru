<script>
  import { onMount, onDestroy } from 'svelte'
  import PreviewCard from '@/components/cards/PreviewCard.svelte'
  import { airingAt, getAiringInfo, formatMap, statusColorMap } from '@/modules/anime/anime.js'
  import { createListener, baseFontSize, resizeObserver } from '@/modules/util.js'
  import { hoverClick, getInteractionMethod } from '@/modules/lib/click.js'
  import SmartImage from '@/components/visual/SmartImage.svelte'
  import AudioLabel from '@/components/AudioLabel.svelte'
  import { anilistClient, currentYear } from '@/modules/providers/anilist/anilist.js'
  import { CalendarDays, Tv, ThumbsUp, ThumbsDown } from '@/modules/lib/icons.js'
  import { mediaCache, fromCache } from '@/modules/cache.js'
  import { settings } from '@/modules/settings.js'
  import { modal } from '@/modules/navigation.js'
  import { writable } from 'simple-store-svelte'

  /** @type {{
   *   data: import('@/modules/providers/anilist/al.d.ts').Media,
   *   type?: any,
   *   variables?: any
   * }} */
  const { data, type = null, variables = null } = $props()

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

  const baseWidth = $derived(19 * $baseFontSize)
  let imageWidth = $state()
  const trackWidth = resizeObserver((_, entry) => {
    const width = entry.contentRect.width
    if (Math.abs(width - imageWidth) < 1) return
    imageWidth = width
  })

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
    clearTimeouts()
    clearTimeout(airingInterval)
  })
  $effect(() => init(preview))
  $effect(() => {
    if (preview) clearTimeout(focusTimeout)
  })

  const scale = $derived(Math.max(imageWidth && baseWidth ? Math.min(imageWidth / baseWidth, .9) : .9, .75))
</script>

<div bind:this={container} class='d-flex px-md-20 px-sm-10 px-5 py-20 position-relative small-card-ct' class:not-reactive={!$reactive} use:hoverClick={[viewMedia, setHoverState, viewMedia, true]} onfocus={handleFocus}>
  {#if preview}
    <PreviewCard {media} {type} _variables={variables} bind:element={previewCard}/>
  {/if}
  <div class='item load-in small-card d-flex flex-column pointer' class:airing={$airingInfo?.episode?.match(/out for/i)}>
    {#if $airingInfo}
      <div class='w-full text-center pb-10'>
        {$airingInfo.episode}<br />
        <span class='font-weight-bold {$airingInfo.episode.match(/out for/i) ? `text-success` : `text-light`}'>{$airingInfo.time}</span>
      </div>
    {/if}
    <div use:trackWidth class='d-inline-block position-relative mb-5'>
      <span class='airing-badge rounded-10 font-weight-semi-bold text-light bg-success' class:d-none={!$airingInfo?.episode?.match(/out for/i)}>AIRING</span>
      <SmartImage class='d-inline-block cover-img cover-ratio w-full h-full rounded' color={media.coverImage?.color || 'var(--tertiary-color)'} images={[media.coverImage.extraLarge, media.coverImage?.medium, 'no_image_cover.jpg']}/>
      {#if !variables?.scheduleList}
        <AudioLabel {media} style='transform: scaleY(-1) scale({scale}) !important; transform-origin: right !important; width: {100 / scale}% !important; bottom: {.4 * scale}rem !important;' />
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
    <div class='text-white font-weight-very-bold font-size-16 title overflow-hidden' class:mb-10={type || type === 0}>
      {#if media.mediaListEntry?.status}
        <div style:--statusColor={statusColorMap[media.mediaListEntry.status]} class='list-status-circle d-inline-flex overflow-hidden mr-5' title={media.mediaListEntry.status}></div>
      {/if}
      {anilistClient.title(media)}
    </div>
    <div class='d-flex flex-row mt-auto font-weight-medium justify-content-between w-full text-muted'>
      <div class='d-flex align-items-center pr-5'>
        <CalendarDays class='pr-5' size='2.6rem' />
        <span class='line-height-1'>{media.seasonYear || media.startDate?.year || (media.status === 'NOT_YET_RELEASED' && 'TBA') || (media.status === 'RELEASING' && currentYear) || 'N/A'}</span>
      </div>
      <div class='d-flex align-items-center text-nowrap text-right'>
        <span class='line-height-1'>{formatMap[media.format]}</span>
        <Tv class='pl-5' size='2.6rem' />
      </div>
    </div>
  </div>
</div>

<style>
  .airing::before {
    content: '';
    position: absolute;
    inset: -1.3rem;
    border-radius: .4rem;
    pointer-events: none;
    animation: airing-pulse 3.5s infinite;
    will-change: box-shadow, opacity;
  }
  @keyframes airing-pulse {
    0%   { box-shadow: 0 0 0 0 var(--success-color); opacity: 0.9; }
    25%  { box-shadow: 0 0 0 .7rem var(--dark-color); opacity: 0.6; }
    40% { box-shadow: 0 0 0 0 var(--dark-color); opacity: 0.4; }
    100% { box-shadow: 0 0 0 0 var(--dark-color); opacity: 0; }
  }
  .airing-badge {
    position: absolute;
    top: -1rem;
    right: -1rem;
    font-size: 1rem;
    padding: .35rem .9rem;
    box-shadow: 0 .2rem .5rem hsla(var(--black-color-hsl), 0.2);
  }
  .small-card-ct:hover {
    z-index: 30;
    /* fixes transform scaling on click causing z-index issues */
  }
  .title {
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    line-height: 1.2;
  }
  .item {
    width: 100%;
    aspect-ratio: 152/296;
  }
  .list-status-circle {
    background: var(--statusColor);
    height: 1.1rem;
    width: 1.1rem;
    border-radius: 50%;
  }
</style>
