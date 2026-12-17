<script>
  import { onMount, onDestroy } from 'svelte'
  import { airingAt, getAiringInfo } from '@/modules/anime/anime.js'
  import { click, blockPointerEvents, hoverIntent } from '@/modules/lib/click.js'
  import SmartImage from '@/components/visual/SmartImage.svelte'
  import AudioLabel from '@/components/AudioLabel.svelte'
  import Scoring from '@/components/Scoring.svelte'
  import FavouriteButton from '@/components/FavouriteButton.svelte'
  import CardStatus from '@/components/cards/CardStatus.svelte'
  import MediaBadges from '@/components/cards/MediaBadges.svelte'
  import RatingTags from '@/components/cards/RatingTags.svelte'
  import Genres from '@/components/cards/Genres.svelte'
  import { anilistClient } from '@/modules/providers/anilist/anilist.js'
  import { clampLines, coverAccent, plainDescription, trackScoring, trailerImages } from '@/modules/util.js'
  import { mediaCache, fromCache } from '@/modules/cache.js'
  import { settings, isAuthorized, alToken } from '@/modules/settings.js'
  import { modal } from '@/modules/navigation.js'
  import { writable } from 'simple-store-svelte'

  /** @type {{ data: import('@/modules/providers/anilist/al.d.ts').Media, animation?: 'enter' | 'update' | 'none', cardKey?: string, variables?: any }} */
  const { data, animation = 'enter', cardKey = undefined, variables = null } = $props()

  let previousMedia
  const media = $derived.by(() => {
    previousMedia = fromCache($mediaCache, previousMedia ?? mediaCache.value[data?.id])
    return previousMedia
  })
  const hasSpoiler = $derived($settings.spoilerStatus.includes(media?.mediaListEntry?.status ?? 'NOTONLIST'))
  const accent = $derived(coverAccent(media.coverImage?.color))
  let pointerOver = $state(false)
  let focusShown = $state(false)
  let scoringOpen = $state(false)
  const active = $derived(pointerOver || focusShown || scoringOpen)
  /** @param {HTMLElement} node */
  function trackPointer(node) {
    // Touch leaves when the finger lifts, so it counts as hovering until something else is touched.
    const touchedElsewhere = ({ target }) => { if (!node.contains(target)) endHover() }
    const intent = hoverIntent(node, () => { pointerOver = true })
    const endHover = () => {
      intent.cancel()
      pointerOver = false
      document.removeEventListener('pointerdown', touchedElsewhere, true)
    }
    node.addEventListener('pointerenter', ({ pointerType }) => {
      if (pointerType === 'touch') {
        pointerOver = true
        document.addEventListener('pointerdown', touchedElsewhere, true)
      } else intent.start()
    })
    node.addEventListener('pointerleave', ({ pointerType }) => { if (pointerType !== 'touch') endHover() })
    return { destroy: endHover }
  }

  function viewMedia() {
    if (variables?.fileEdit) variables.fileEdit(media)
    else modal.open(modal.ANIME_DETAILS, media)
  }
  /** @param {MouseEvent} event */
  function contextViewMedia(event) {
    event.preventDefault()
    if (!(/** @type {HTMLElement} */ (event.target)).closest('.full-actions')) viewMedia()
  }

  const clampDescription = clampLines(1.45)

  let airingInterval
  const airingInfo = writable(null)
  const airing = $derived(/out for/i.test($airingInfo?.episode))
  onMount(() => {
    const _airingAt = media && variables?.scheduleList && airingAt(media, variables)
    if (_airingAt) {
      airingInfo.set(getAiringInfo(_airingAt))
      airingInterval = setInterval(() => (airingInfo.set(getAiringInfo(_airingAt))), 60_000)
      airingInterval.unref?.()
    }
  })
  onDestroy(() => clearTimeout(airingInterval))
</script>

<div data-card-key={cardKey} class='d-flex px-md-20 px-sm-10 px-5 py-10 position-relative justify-content-center full-card-ct' class:z-30={scoringOpen} role='button' tabindex='0' use:click={viewMedia} oncontextmenu={contextViewMedia} onfocusin={(event) => { focusShown = /** @type {HTMLElement} */ (event.target).matches(':focus-visible') }} onfocusout={() => { focusShown = false }}>
  <div class='card position-relative load-in m-0 p-0 cursor-pointer full-card rounded d-flex flex-column' class:card-active={active} use:trackPointer class:update-in={animation === 'update'} class:no-animation={animation === 'none'} style:--accent-hsl={accent?.hsl} style:--accent-hover-hsl={accent?.hover}>
    {#if !variables?.fileEdit && (isAuthorized() || alToken)}
      <div class='full-actions position-absolute d-flex gap-5 z-3' use:blockPointerEvents use:trackScoring={(open) => { scoringOpen = open }}>
        {#if isAuthorized()}
          <Scoring {media} class='full-list'/>
        {/if}
        <FavouriteButton {media} class='full-fav'/>
      </div>
    {/if}
    <div class='full-banner position-relative overflow-hidden flex-shrink-0'>
      {#if media.bannerImage}
        <SmartImage class='img-cover w-full h-full' color={media.coverImage?.color || 'var(--tertiary-color)'} images={[media.bannerImage, media.coverImage?.extraLarge, 'no_image_episode.jpg']}/>
      {:else}
        <SmartImage class='img-cover w-full h-full banner-blur' color={media.coverImage?.color || 'var(--tertiary-color)'} images={[media.coverImage?.extraLarge, media.coverImage?.medium, 'no_image_cover.jpg']}/>
        {#if media.trailer?.id}
          <SmartImage class='position-absolute top-0 left-0 img-cover w-full h-full' images={trailerImages(media.trailer.id)}/>
        {/if}
      {/if}
      <div class='banner-fade position-absolute left-0 right-0 bottom-0'>
        <div class='text-white font-weight-bold card-title font-size-18 line-clamp-2 overflow-hidden' class:has-status={media.mediaListEntry?.status}>
          <CardStatus status={media.mediaListEntry?.status} />
          {anilistClient.title(media)}
        </div>
      </div>
      <div class='banner-line position-absolute left-0 right-0 bottom-0 z-1'></div>
    </div>
    <div class='position-relative d-flex flex-grow-1'>
      <div class='full-tint position-absolute inset-0 pointer-events-none'></div>
      <div class='full-cover z-2 flex-shrink-0' class:airing>
        <span class='airing-badge z-2 rounded-10 font-weight-semi-bold text-light bg-success' class:d-none={!airing}>AIRING</span>
        <RatingTags {media} {hasSpoiler} class='cover-tags z-2'/>
        <SmartImage class='position-absolute top-0 left-0 img-cover w-full h-full card-img' color={media.coverImage?.color || 'var(--tertiary-color)'} images={[media.coverImage.extraLarge, media.coverImage?.medium, 'no_image_cover.jpg']}/>
        {#if !variables?.scheduleList}
          <AudioLabel {media} scaled={true} />
        {/if}
      </div>
      <div class='full-body d-flex flex-column flex-grow-1 min-w-0'>
        <MediaBadges {media} {hasSpoiler} class='full-details divider-card pb-8 flex-shrink-0' />
        <Genres genres={media.genres} class='full-genres mt-8'/>
        {#if media.description}
          <div class='description-space overflow-hidden' use:clampDescription>
            <div class='description font-size-125 line-clamp-4 overflow-hidden' class:text-spoiler={hasSpoiler && ['strict', 'hermit'].includes($settings.spoilers)}>
              {plainDescription(media.description)}
            </div>
          </div>
        {/if}
        {#if $airingInfo}
          <div class='airing-strip text-muted font-size-125 gap-10 d-flex align-items-center justify-content-between flex-shrink-0 text-nowrap'>
            <span class='font-size-135 font-weight-bold text-white text-truncate'>{$airingInfo.episode.replace(/\s+(in|out for|is)$/i, '')}</span>
            <span class='d-flex align-items-center gap-4 flex-shrink-0'>
              {$airingInfo.episode.match(/\s+(in|out for|is)$/i)?.[1] ?? ''}
              <span class='font-weight-bold {airing ? `text-success` : `text-white`}'>{$airingInfo.time}</span>
            </span>
          </div>
        {/if}
      </div>
    </div>
  </div>
</div>

<style>
  .full-cover.airing::before {
    inset: -.6rem;
    z-index: 0;
    border-radius: calc(var(--card-radius) + .4rem);
  }
  .airing-badge {
    left: -1rem;
  }
  .card {
    --card-tone: var(--text-color-muted);
    --badge-background: hsla(var(--white-color-hsl), .07);
    --accent-opacity: 0;
    --accent-fade: .25s ease;
    box-shadow: var(--card-shadow);
    transition: transform 0.2s ease;
    overflow: visible;
  }
  .card-active {
    --card-tone: hsl(var(--accent-hsl));
    --badge-background: hsla(var(--accent-hsl), var(--accent-tint-opacity));
    --accent-opacity: 1;
    --accent-fade: .1s ease;
    transform: scale(1.03);
    transition-duration: .1s;
  }
  .full-card-ct:has(.full-actions:active) {
    transform: none !important;
    filter: none !important;
    box-shadow: none !important;
  }
  .full-banner :global(.banner-blur) {
    filter: blur(8px) brightness(.75);
    transform: scale(1.2);
  }
  .banner-fade {
    padding: 4rem 1.6rem .9rem calc(var(--cover-width) + 3rem);
    background: var(--full-card-gradient);
  }
  .card-title {
    line-height: 1.2;
  }
  .banner-line {
    height: .2rem;
    background: var(--full-card-line-gradient);
  }
  .banner-line::after {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--accent-line-gradient);
  }
  .full-tint {
    border-radius: 0 0 var(--card-radius) var(--card-radius);
    background: linear-gradient(180deg, hsla(var(--accent-hsl), var(--accent-gradient-opacity)), hsla(var(--accent-hsl), 0) 12rem);
  }
  .banner-line::after,
  .full-tint,
  .full-cover :global(.cover-tags),
  .full-actions :global(.full-list) {
    opacity: var(--accent-opacity);
    transition: opacity var(--accent-fade);
  }
  .card:not(.card-active) :global(:is(.cover-tags, .full-list)) {
    pointer-events: none;
  }
  .full-cover :global(.card-img) {
    box-shadow: var(--card-cover-shadow);
  }
  .full-cover :global(.cover-tags),
  .full-actions {
    top: .8rem;
    right: .8rem;
  }
  .airing-strip {
    margin-top: auto;
    padding: .7rem 0 1rem;
    border-top: 1px solid var(--card-divider);
  }
  .description-space + .airing-strip {
    margin-top: .8rem;
  }
  .full-body :global(.full-details > .badge) {
    background-color: var(--badge-background);
    transition: background-color var(--accent-fade);
  }
  .full-body :global(:is(.detail-icon, .full-genres)) {
    color: var(--card-tone);
    transition: color var(--accent-fade);
  }
  .description-space {
    margin-top: .6rem;
  }
  .description {
    color: hsla(var(--white-color-hsl), .68);
  }
  .full-actions :global(.full-list .modal.scoring) {
    top: -1.8rem !important;
    bottom: auto !important;
    left: auto !important;
    right: calc(100% + .6rem) !important;
    width: 20rem !important;
    margin: 0 !important;
    padding: 1rem 2rem !important;
    cursor: auto;
  }
  .full-actions :global(.btn.full-fav) {
    --tertiary-color: hsl(var(--accent-hsl));
    color: var(--white-color);
    background-color: transparent;
    filter: var(--art-overlay-shadow);
    transition: background-color .2s ease, color .25s ease, scale .2s ease, transform .15s ease;
  }
  .card-active .full-actions :global(.btn.full-fav) {
    color: hsl(var(--accent-hsl));
    background-color: color-mix(in srgb, hsl(var(--accent-hsl)) 30%, hsla(var(--black-color-hsl), .6));
    filter: none;
  }
  @media (hover: hover) {
    .card-active .full-actions :global(.btn.full-fav:hover) {
      background-color: color-mix(in srgb, hsl(var(--accent-hsl)) 42%, hsla(var(--black-color-hsl), .6));
    }
  }
</style>
