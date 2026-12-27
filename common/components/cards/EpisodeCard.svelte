<script module>
  import SmartImage from '@/components/visual/SmartImage.svelte'
  import AudioLabel from '@/components/AudioLabel.svelte'
  import EpisodePreviewCard from '@/components/cards/EpisodePreviewCard.svelte'
  import CardStatus from '@/components/cards/CardStatus.svelte'
  import { RefreshCwOff, Play, Search } from '@/modules/lib/icons.js'
  import { onDestroy, onMount, untrack } from 'svelte'
  import { writable } from 'simple-store-svelte'
  import { playActive } from '@/components/TorrentButton.svelte'
  import { createListener, since, isValidNumber, coverAccent, countdown } from '@/modules/util.js'
  const { reactive, init } = createListener(['torrent-button', 'episode-safe-area'])
  init(true)
  const completionSeen = {}
</script>
<script>
  import { formatMap } from '@/modules/anime/anime.js'
  import { episodesList, checkForZero } from '@/modules/episodes.js'
  import { hoverClick, getInteractionMethod } from '@/modules/lib/click.js'
  import { liveAnimeEpisodeProgress } from '@/modules/anime/animeprogress.js'
  import { anilistClient } from '@/modules/providers/anilist/anilist.js'
  import { mediaCache, fromCache } from '@/modules/cache.js'
  import { settings } from '@/modules/settings.js'
  import { modal } from '@/modules/navigation.js'
  /** @type {{ data: any, animation?: 'enter' | 'update' | 'none', cardKey?: string, section?: boolean }} */
  const { data, animation = 'enter', cardKey = undefined, section = false } = $props()

  let preview = $state(false)
  let ignoreFocus = false

  /** @type {import('@/modules/providers/anilist/al.d.ts').Media | null} */
  let previousMedia
  const media = $derived.by(() => {
    previousMedia = fromCache($mediaCache, previousMedia?.id === data.media?.id ? previousMedia : mediaCache.value[data.media?.id])
    return previousMedia
  })
  let zeroEpisode = $state(null)

  async function resolveZeroEpisode(currentMedia) {
    zeroEpisode = null
    const result = currentMedia?.id ? await checkForZero(currentMedia).catch(() => null) : null
    if (media === currentMedia) zeroEpisode = result
  }

  function viewMedia () {
    modal.open(modal.ANIME_DETAILS, media)
  }
  function setClickState() {
    const episode = isValidNumber(data.episode) ? data.episode : ((media?.episodes === 1 && media?.episodes) || (!media?.episodes && (media?.format === 'MOVIE' || media?.format === 'OVA' || media?.format === 'SPECIAL') && 1))
    isValidNumber(episode) ? (media ? playActive(data.hash, { media, episode: episode }, data.link, !data.link) : data.onclick()) : viewMedia()
  }
  function setHoverState (state, tapped) {
    if (!settings.value.cardPreview && state) {
      if (tapped) setClickState()
      return
    }
    const focused = document.activeElement
    if (container && focused?.offsetParent != null && (container.contains(focused)) && (!previewCard || !previewCard.contains(focused))) ignoreFocus = true
    preview = state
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
      document.removeEventListener('pointerup', handleOutsideClick)
    }
  }
  function clearTimeouts() {
    clearTimeout(focusTimeout)
    clearTimeout(blurTimeout)
  }

  let sinceInterval
  const timeSince = writable(null)
  onMount(() => {
    container.addEventListener('focusout', handleBlur)
    timeSince.set(data?.date && since(data?.date))
    sinceInterval = setInterval(() => (timeSince.set(data?.date && since(data?.date))), 60_000)
    sinceInterval.unref?.()
  })
  onDestroy(() => {
    document.removeEventListener('pointerup', handleOutsideClick)
    container?.removeEventListener?.('focusout', handleBlur)
    clearTimeouts()
    clearInterval(sinceInterval)
  })
  $effect(() => resolveZeroEpisode(media))
  const episodeRange = $derived(episodesList.handleArray(data?.episode, data?.parseObject?.file_name))
  const range = $derived(data?.episodeRange || data?.parseObject?.episodeRange || episodeRange)
  const lastEpisode = $derived(range?.last || (isValidNumber(data?.episode) && (data?.episode + (zeroEpisode ? 1 : 0))) || (media?.episodes === 1 && media?.episodes))
  const hasSpoiler = $derived($settings.spoilerStatus.includes(media?.mediaListEntry?.status ?? 'NOTONLIST'))
  const isSpoiler = $derived(hasSpoiler && (media?.mediaListEntry?.progress ?? 0) < lastEpisode)
  const episodeThumbnail = $derived(((data.similarity || ((!hasSpoiler || (media?.mediaListEntry?.progress >= lastEpisode || !['minimal', 'moderate', 'strict', 'hermit'].includes($settings.spoilers))))) && data.episodeData?.image) || media?.bannerImage || media?.coverImage.extraLarge || ' ')
  const watched = $derived(media?.mediaListEntry?.status === 'COMPLETED')
  const completed = $derived(!watched && media?.mediaListEntry?.progress >= lastEpisode)
  const fullProgress = $derived(watched || completed)
  const progress = $derived(liveAnimeEpisodeProgress(media?.id, data?.episode, completed))
  const duration = $derived(range && media?.duration ? media.duration * (range.last - range.first + 1) : data.episodeData?.length || media?.duration)
  const accent = $derived(coverAccent(media?.coverImage?.color))
  const streamingTitle = $derived.by(() => {
    if (!isValidNumber(data.episode)) return null
    const parsed = (media?.streamingEpisodes || []).map(ep => /Episode (\d+) - (.*)/.exec(ep.title)).filter(Boolean)
    if (parsed.some(match => Number(match[1]) === (media?.episodes + 1))) return null
    const title = parsed.find(match => Number(match[1]) === data.episode)?.[2]
    return title && !title.toLowerCase().trim().startsWith('episode') ? title : null
  })
  let malTitle = $state(null)
  $effect(() => {
    malTitle = null
    const idMal = media?.idMal
    const episode = data.episode
    if (data.episodeData?.title?.en || streamingTitle || !idMal || !isValidNumber(episode)) return
    let cancelled = false
    episodesList.getSingleEpisode(idMal, episode).then(res => { if (!cancelled) malTitle = res?.title || null }).catch(() => {})
    return () => { cancelled = true }
  })
  const episodeTitle = $derived(data.episodeData?.title?.en || streamingTitle || malTitle || data.episodeData?.title?.['x-jat'])
  const hideTitle = $derived(!!range || (isSpoiler && ['strict', 'hermit'].includes($settings.spoilers)))
  const upNext = $derived(!completed && !watched && ['CURRENT', 'REPEATING'].includes(media?.mediaListEntry?.status) && !range && isValidNumber(data.episode) && lastEpisode === (media?.mediaListEntry?.progress || 0) + 1)
  const episodeLabel = $derived.by(() => {
    if (range) return `Episodes ${range.first} ~ ${range.last}`
    if (media?.format === 'MOVIE' && (data.episode == null || (media.episodes || 1) === 1)) return 'Movie'
    if (Array.isArray(data.episode)) return null
    if (data.episode != null) return `Episode ${isValidNumber(data.episode) ? Number(data.episode) : data.episode.replace(/\D/g, '')}`
    const season = data.parseObject?.anime_title?.match(/S(\d{2})/)
    if (season) return `Season ${parseInt(season[1], 10)}`
    return data.similarity ? null : 'Batch'
  })
  const episodeTotal = $derived(range || episodeLabel?.startsWith('Episode ') ? (media?.episodes && media.episodes >= Number(range ? range.last : episodeLabel.slice(8)) ? media.episodes : '?') : null)
  const rowFallback = $derived(!episodeLabel && !data.date && media ? (media.episodes > 1 ? `${media.episodes} Episodes` : (media.format && formatMap[media.format])) : null)
  let celebrate = $state(false)
  let fillFrom = $state(0)
  $effect(() => {
    const key = media?.id && lastEpisode ? `${media.id}:${lastEpisode}` : null
    const done = completed
    const current = $progress
    if (!key) return
    untrack(() => {
      const seen = completionSeen[key]
      if (done && seen && !seen.done && !celebrate) {
        fillFrom = seen.progress
        celebrate = true
      }
      completionSeen[key] = { done, progress: done ? 100 : current || 0 }
    })
  })
  $effect(() => {
    if (preview) clearTimeout(focusTimeout)
  })
  $effect(() => {
    if (!preview) document.removeEventListener('pointerup', handleOutsideClick)
  })
</script>

<div bind:this={container} data-card-key={cardKey} class='d-flex p-20 pb-10 position-relative episode-card' class:mb-100={section} class:no-feedback={!$reactive} use:hoverClick={[setClickState, setHoverState, viewMedia]} onfocus={handleFocus}>
  {#if preview}
    <EpisodePreviewCard {data} {media} {zeroEpisode} episodeRange={range} {episodeLabel} {episodeTotal} {isSpoiler} completed={fullProgress} {duration} {accent} thumbnail={episodeThumbnail} progress={$progress} episodeTitle={hideTitle ? null : episodeTitle} bind:element={previewCard} />
  {/if}
  <div class='item w-360 max-w-full mx-auto load-in d-flex flex-column h-full cursor-pointer content-visibility-auto' class:update-in={animation === 'update'} class:no-animation={animation === 'none'} class:episode-watched={completed} class:episode-watched-delay={celebrate} style:--accent-hsl={accent?.hsl}>
    <div class='image h-200 w-full position-relative overflow-hidden text-white card-img' class:episode-celebrate={celebrate} style:--fill-from='{fillFrom}%'>
      <SmartImage class='img-cover w-full h-full position-absolute {!(data.episodeData?.image || media?.bannerImage) && media?.genres?.includes(`Hentai`) ? `cover-rotated cover-rotated-380` : ``}' color={media?.coverImage?.color || 'var(--tertiary-color)'} images={[episodeThumbnail, (!media ? '404_episode.jpg' : 'no_image_episode.jpg')]}/>
      <div class='episode-caption position-absolute bottom-0 left-0 right-0 z-10'>
        {#if episodeTitle && !hideTitle}
          <div class='episode-caption-title font-size-135 font-weight-bold line-clamp-2 overflow-hidden'>{episodeTitle}</div>
        {/if}
      </div>
      {#if data.failed}
        <div class='episode-failed icon-shadow position-absolute z-10 text-danger d-flex' role='img' data-toggle='tooltip' aria-label='Failed to resolve media'>
          <RefreshCwOff size='1.6rem' strokeWidth='2.4' />
        </div>
      {:else if data.similarity || upNext}
        {const ChipIcon = $derived(data.similarity ? Search : Play)}
        <div class='episode-chip position-absolute z-10 h-22 d-flex align-items-center gap-5 rounded font-weight-extra-bold text-dark text-nowrap'>
          <ChipIcon class='icon-raised' size='1.1rem' strokeWidth='3' />{data.similarity ? `${Math.round(data.similarity * 100)}% MATCH` : 'NEW'}
        </div>
      {/if}
      {#if duration && !(isSpoiler && ['hermit'].includes($settings.spoilers))}
        <span class='episode-length position-absolute z-10 h-22 d-flex align-items-center font-size-13 font-weight-bold line-height-1'>{range ? countdown(duration * 60) : `${duration}m`}</span>
      {/if}
      {#if fullProgress || $progress > 0}
        <div class='progress card-progress z-10'>
          <div class='progress-bar progress-grow' style='width: {fullProgress ? 100 : $progress}%'></div>
        </div>
      {/if}
    </div>
    <div class='episode-text pt-11'>
      <div class='episode-meta d-flex align-items-center justify-content-between'>
        <div class='d-flex align-items-center min-w-0 gap-5'>
          <div class='episode-label min-w-0 text-white font-weight-bold text-truncate'>
            {episodeLabel || rowFallback || ''}{#if episodeTotal}<span class='episode-total'>{` of ${episodeTotal}`}</span>{/if}
          </div>
          {#if !data.similarity}
            <AudioLabel {media} {data} banner={true} episode={true} icons={true} />
          {/if}
        </div>
        {#if data.date}
          <div class='text-muted text-nowrap'>{$timeSince}</div>
        {/if}
      </div>
      <div class='card-title line-clamp-2 text-white font-weight-bold overflow-hidden' class:has-status={media?.mediaListEntry?.status}>
        <CardStatus status={media?.mediaListEntry?.status} />
        {anilistClient.title(media) || data.parseObject?.anime_title}
      </div>
    </div>
  </div>
</div>

<style>
  .episode-card:hover:has(> :global(.card-preview)) {
    z-index: 30 !important;
    /* fixes transform scaling on click causing z-index issues */
  }
  .episode-watched .image :global(img) {
    filter: var(--episode-watched-filter);
  }
  .episode-watched .episode-caption,
  .episode-watched .episode-length,
  .episode-watched .episode-text {
    opacity: .5;
  }
  .episode-watched .card-progress {
    filter: saturate(.7) brightness(.8);
  }
  .episode-watched-delay .image :global(img),
  .episode-watched-delay .episode-caption,
  .episode-watched-delay .episode-length,
  .episode-watched-delay .episode-text,
  .episode-watched-delay .card-progress {
    transition: filter .4s ease .6s, opacity .4s ease .6s;
  }
  .item {
    contain-intrinsic-height: 25.7rem;
  }
  .episode-caption {
    padding: 5.5rem .9rem .7rem;
  }
  .episode-chip {
    top: 1rem;
    left: 1rem;
    padding: 0 .8rem 0 .7rem;
    font-size: 1.15rem;
    letter-spacing: .06em;
    background: hsla(var(--accent-hsl), .75);
    backdrop-filter: blur(4px);
    box-shadow: 0 .2rem .6rem hsla(var(--black-color-hsl), .25);
  }
  .episode-failed {
    top: 1.1rem;
    left: 1.2rem;
  }
  .episode-length {
    top: 1rem;
    right: 1.2rem;
    text-shadow: var(--episode-length-shadow);
  }
  .episode-celebrate .progress-bar {
    position: relative;
    animation: episode-fill .5s cubic-bezier(.22, 1, .36, 1) backwards, episode-glow .9s ease .4s;
  }
  .episode-celebrate .progress-bar::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, transparent, hsla(var(--white-color-hsl), .9), transparent);
    transform: translateX(-100%);
    animation: episode-shine .6s ease-in-out .45s;
  }
  @keyframes episode-fill {
    from { width: var(--fill-from, 0%) }
  }
  @keyframes episode-glow {
    40% { filter: brightness(1.8) }
  }
  @keyframes episode-shine {
    to { transform: translateX(100%) }
  }
</style>
