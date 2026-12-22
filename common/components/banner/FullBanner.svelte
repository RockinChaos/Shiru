<script module>
  let shownBefore = false
</script>

<script>
  import { untrack, onMount } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { airingAt, getAiringInfo } from '@/modules/anime/anime.js'
  import { isSubbedProgress } from '@/modules/anime/animeprogress.js'
  import { playMedia } from '@/modules/player/playback.js'
  import { anilistClient } from '@/modules/providers/anilist/anilist.js'
  import Helper from '@/modules/providers/helper.js'
  import { settings, isAuthorized } from '@/modules/settings.js'
  import { mediaCache, fromCache } from '@/modules/cache.js'
  import { click, drag } from '@/modules/lib/click.js'
  import SmartImage from '@/components/visual/SmartImage.svelte'
  import AudioLabel from '@/components/AudioLabel.svelte'
  import Scoring from '@/components/Scoring.svelte'
  import MediaBadges from '@/components/cards/MediaBadges.svelte'
  import DetailBadge from '@/components/cards/DetailBadge.svelte'
  import Genres from '@/components/cards/Genres.svelte'
  import TrailerModal from '@/modals/TrailerModal.svelte'
  import { Play, Info, Adult, TvMinimalPlay } from '@/modules/lib/icons.js'
  import { modal } from '@/modules/navigation.js'
  import { coverAccent, fitTitle, plainDescription, trackScoring, trailerImages } from '@/modules/util.js'
  import { writable } from 'simple-store-svelte'
  import FavouriteButton from '@/components/FavouriteButton.svelte'

  const { mediaList: latestList } = $props()

  const returning = shownBefore
  let skipFade = shownBefore

  const portrait = new MediaQuery('max-width: 576px')

  const current = writable(untrack(() => latestList[0]))
  const currentStatic = $derived($current)
  const mediaList = $derived.by(() => {
    const shown = untrack(() => current.value)
    return latestList.some(media => media.id === shown.id) ? latestList : [shown, ...latestList].slice(0, 6)
  })
  $effect(() => {
    const next = fromCache($mediaCache, $current) ?? mediaList[0]
    if (next !== $current) current.set(next)
  })
  const hasSpoiler = $derived($settings.spoilerStatus.includes(currentStatic?.mediaListEntry?.status ?? 'NOTONLIST'))

  let minute = $state(0)
  onMount(() => {
    shownBefore = true
    const interval = setInterval(() => minute++, 60_000)
    return () => clearInterval(interval)
  })
  let preferDub = $state(false)
  $effect(() => {
    let stale = false
    const choose = (dub) => { if (!stale) preferDub = dub }
    if ($settings.preferDubs) isSubbedProgress(currentStatic, Helper.getClient().userLists).then(subbed => choose(!subbed), () => choose(false))
    else choose(false)
    return () => { stale = true }
  })
  const airingInfo = $derived.by(() => {
    void minute
    if (!currentStatic) return null
    const dub = preferDub && airingAt(currentStatic, { hideSubs: true })
    return getAiringInfo(dub && !dub.delayedIndefinitely ? dub : airingAt(currentStatic))
  })

  const accent = $derived(coverAccent(currentStatic?.coverImage?.color))

  function currentIndex () {
    return mediaList.findIndex(media => media?.id === currentStatic?.id)
  }

  let pointerOver = $state(false)
  let scoringOpen = $state(false)
  const paused = $derived(pointerOver || scoringOpen || $modal[modal.TRAILER])

  function setCurrent (media) {
    if ($current?.id === media?.id) return
    current.set(mediaCache.value[media?.id] || media)
  }

  function nextMedia() {
    setCurrent(mediaList[(currentIndex() + 1) % mediaList.length])
  }

  function swipeMedia(deltaX) {
    if (deltaX < 0) nextMedia()
    else setCurrent(mediaList[(currentIndex() - 1 + mediaList.length) % mediaList.length])
  }

  function viewDetails() {
    modal.open(modal.ANIME_DETAILS, $current)
  }

  let closingEditor = false
  function tapBanner({ target }) {
    if (portrait.current && !closingEditor && !target.closest('.banner-actions, .banner-progress')) viewDetails()
  }

  let trailerMedia = $state.raw(null)
  function watchTrailer() {
    trailerMedia = currentStatic
    modal.open(modal.TRAILER)
  }

  function revealOnLoad(node) {
    if (skipFade) node.style.transition = 'none'
    skipFade = false
    const reveal = ({ target }) => {
      if (target instanceof HTMLImageElement && !target.src.startsWith('data:')) node.classList.add('loaded')
    }
    node.addEventListener('load', reveal, true)
    return { destroy: () => node.removeEventListener('load', reveal, true) }
  }
  function holdBehind() {
    return { duration: 1000 }
  }
</script>

{#key currentStatic}
  <div class='banner-layer position-absolute h-full w-full overflow-hidden z--1' use:revealOnLoad out:holdBehind>
    <SmartImage class={`img-cover position-absolute h-full w-full ${(!portrait.current && !(currentStatic.bannerImage || currentStatic.trailer?.id) && settings.value.adult === 'hentai' && settings.value.hentaiBanner) ? 'banner-rotated' : ''}`} images={[...(portrait.current ? [currentStatic.coverImage?.extraLarge] : []), currentStatic.bannerImage, ...trailerImages(currentStatic.trailer?.id), currentStatic.coverImage?.extraLarge, 'no_image_banner.jpg']}/>
  </div>
{/key}
<div class='gradient-left z--1 h-full position-absolute top-0 left-0' style:--accent-hsl={accent?.hsl}></div>
<div class='gradient-bottom z--1 position-absolute top-0 w-full'></div>
<div class='pl-20 pb-20 justify-content-end d-flex flex-column h-full banner max-w-full cursor-grab' class:returning class:paused role='presentation' onclick={tapBanner} onpointerdowncapture={() => { closingEditor = scoringOpen }} onpointerenter={(event) => { if (event.pointerType !== 'touch') pointerOver = true }} onpointerleave={() => { pointerOver = false }} style:--accent-hsl={accent?.hsl} style:--accent-hover-hsl={accent?.hover} use:drag={swipeMedia}>
  <div class='banner-title cursor-default'>
    <div class='title font-weight-bold text-white w-full' use:fitTitle={anilistClient.title(currentStatic)}>{anilistClient.title(currentStatic)}</div>
  </div>
  {#if airingInfo}
    <div class='banner-airing mt-3 font-weight-semi-bold cursor-default'>{airingInfo.episode} <span class='airing-time font-weight-extra-bold'>{airingInfo.time}</span></div>
  {/if}
  <Genres genres={currentStatic.genres} class='banner-genres mt-11 cursor-default'/>
  <MediaBadges media={currentStatic} {hasSpoiler} class='banner-details cursor-default'>
    {#if currentStatic.isAdult}
      <DetailBadge icon={Adult}>Rated 18+</DetailBadge>
    {/if}
    <AudioLabel media={currentStatic} banner={true} />
  </MediaBadges>
  {#if currentStatic.description}
    <div class='description mt-11 line-clamp-5 overflow-hidden cursor-default' class:text-spoiler={hasSpoiler && ['strict', 'hermit'].includes($settings.spoilers)}>
      {plainDescription(currentStatic.description)}
    </div>
  {/if}
  <div class='banner-actions d-flex flex-row cursor-default' use:trackScoring={(open) => { scoringOpen = open }}>
    <div class='play-group d-flex'>
      <button type='button' class='btn btn-secondary play-btn no-scale text-dark font-weight-bold shadow-none border-0 d-flex align-items-center' aria-label='Watch' use:click={() => playMedia(currentStatic)}>
        <Play class='play-icon mr-10' size='1.7rem' strokeWidth='2.2' />
        <span>{$current.mediaListEntry?.progress ? $current.mediaListEntry?.status === 'COMPLETED' ? 'Rewatch Now' : 'Continue Watching' : 'Watch Now'}</span>
      </button>
      {#if isAuthorized()}
        <Scoring media={$current} class='play-group-list' />
      {/if}
    </div>
    <FavouriteButton media={$current} class='ml-10 fav-tint'/>
    {#if !portrait.current}
      <button type='button' class='btn btn-square details-btn ml-10 shadow-none border-0 d-flex align-items-center justify-content-center' data-toggle='tooltip' data-placement='top' data-title='View Details' aria-label='View Details' use:click={viewDetails}>
        <Info size='1.8rem' strokeWidth='2.2' />
      </button>
      {#if currentStatic.trailer?.id}
        <button type='button' class='btn btn-square details-btn ml-10 shadow-none border-0 d-flex align-items-center justify-content-center' data-toggle='tooltip' data-placement='top' data-title='Watch Trailer' aria-label='Watch Trailer' use:click={watchTrailer}>
          <TvMinimalPlay size='1.7rem' strokeWidth='2.2' />
        </button>
      {/if}
    {/if}
  </div>
  <div class='banner-progress d-flex'>
    {#each mediaList as media (media.id)}
      {const active = $derived(currentStatic?.id === media?.id)}
      {const disabled = $derived(active || null)}
      <div class='pt-10 pb-10 badge-wrapper' aria-hidden='true' {disabled} class:cursor-pointer={!active} class:cursor-default={active} use:click={() => setCurrent(media)}>
        <div class='rounded mr-10 progress-badge overflow-hidden progressive' {disabled} class:active style:width={active ? '5.6rem' : '2.8rem'}>
          <div class='progress-content h-full' onanimationend={nextMedia}></div>
        </div>
      </div>
    {/each}
  </div>
</div>
{#if trailerMedia && !$modal[modal.ANIME_DETAILS]}
  <TrailerModal staticMedia={trailerMedia} showButton={false} />
{/if}

<style>
  .gradient-bottom {
    bottom: -1px;
    background: var(--banner-gradient-bottom);
  }
  .gradient-left {
    width: min(120rem, 100%);
    background: linear-gradient(90deg, hsla(var(--accent-hsl), var(--banner-accent-gradient-opacity)), hsla(var(--accent-hsl), 0) 80%), var(--banner-gradient-left);
    /* Narrow screens only show the darker part of the fade, since the text spans the whole banner there. */
    background-size: max(100%, 100rem) 100%;
  }
  .banner {
    touch-action: pan-y;
  }
  .banner > :global(*) {
    flex-shrink: 0;
    max-width: calc(100% - 2rem);
  }
  .banner-airing,
  .banner-title,
  .banner > :global(.banner-genres),
  .description {
    text-shadow: var(--banner-text-shadow);
  }
  .banner-airing {
    font-size: 1.4rem;
    color: var(--text-color);
    line-height: 1.3;
  }
  .airing-time {
    color: hsl(var(--accent-hsl));
  }
  .banner-title {
    width: 90rem;
  }
  .title {
    font-size: 3.6rem;
    line-height: 1.2;
    vertical-align: top;
  }
  .banner-title :global(.title-wrap) {
    text-wrap: balance;
  }
  .banner-title :global(.title-compact) {
    font-size: 3rem;
  }
  .banner-title :global(.title-small) {
    font-size: 2.6rem;
  }
  .banner > :global(.banner-details) {
    row-gap: .4rem;
    margin-top: 1.2rem;
  }
  .banner > :global(.banner-details > .badge) {
    padding: .1rem .7rem;
    margin-bottom: .1rem;
    font-size: 1.35rem;
  }
  .banner > :global(.banner-genres) {
    width: 62rem;
    font-size: 1.2rem;
  }
  .description {
    width: 72rem;
    line-height: 1.5;
    color: hsla(var(--white-color-hsl), .7);
  }
  .banner-actions {
    margin: 1.4rem 0 .6rem;
  }
  .banner-actions .play-btn {
    min-width: 17rem;
    padding: 0 1.4rem;
  }
  .details-btn {
    color: var(--white-color);
    background-color: hsla(var(--white-color-hsl), .09);
  }
  /* The list button sits near the left edge, so its editor opens to the right. */
  .banner-actions :global(.play-group-list .modal.scoring) {
    top: 50%;
    margin: 0 0 0 4rem !important;
    translate: 0 -50%;
  }
  .progress-badge {
    height: .4rem;
    background: hsla(var(--white-color-hsl), .22);
    transition: width .8s ease, scale .2s ease;
  }
  .progress-badge.active .progress-content {
    background: hsl(var(--accent-hsl));
    animation: fill var(--banner-duration) steps(150);
    transform-origin: left;
    will-change: transform;
  }
  .paused .progress-content,
  .banner:has(:global(:focus-visible)) .progress-content {
    animation-play-state: paused !important;
  }

  @keyframes fill {
    from {
      transform: scaleX(0);
    }
    to {
      transform: scaleX(1);
    }
  }
  .banner-layer {
    opacity: 0;
    transition: opacity .8s ease;
  }
  .banner-layer:global(.loaded) {
    opacity: 1;
  }
  .banner {
    animation: fadeIn ease .8s;
    will-change: opacity;
  }
  .banner.returning {
    animation: none;
  }

  @keyframes fadeIn {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  /* Phones show the cover as a full width poster with everything centered below it. */
  @media (max-width: 576px) {
    .banner-layer {
      height: calc(100% - 4rem) !important;
    }
    .gradient-left {
      display: none;
    }
    .gradient-bottom {
      background: var(--banner-gradient-mobile);
    }
    .banner {
      padding-bottom: .4rem !important;
    }
    .banner > :global(*) {
      width: 100%;
      justify-content: center;
      text-align: center;
    }
    .title {
      font-size: 3.8rem;
    }
    .banner-title :global(.title-compact) {
      font-size: 3.2rem;
    }
    .banner-title :global(.title-small) {
      font-size: 2.9rem;
    }
    .banner-airing {
      font-size: 1.5rem;
    }
    .banner > :global(.banner-genres) {
      font-size: 1.3rem;
    }
    .banner > :global(.banner-details > .badge),
    .banner-actions > :global(.fav-tint) {
      background: linear-gradient(hsla(var(--accent-hsl), .2), hsla(var(--accent-hsl), .2)), var(--dark-color-light);
    }
    .description {
      -webkit-line-clamp: 3;
      line-clamp: 3;
      margin-top: 1rem;
      padding: 0 .4rem;
    }
    .banner-progress {
      padding-left: 1rem;
    }
    .play-group {
      --play-list-width: 5rem;
      flex: 1;
      max-width: 30rem;
      min-width: 0;
    }
    .play-group .play-btn {
      flex: 1;
      min-width: 0;
      height: 5rem;
      font-size: 1.7rem;
    }
    .play-group :global(.scoring-btn),
    .banner-actions > :global(.fav-tint) {
      width: 5rem;
      height: 5rem;
      flex-shrink: 0;
    }
    .banner-actions {
      position: relative;
    }
    .banner-actions :global(.play-group-list .modal.scoring) {
      top: auto;
      bottom: calc(100% + .8rem);
      left: 50%;
      width: 22.8rem !important;
      margin: 0 !important;
      padding: 1rem 2rem !important;
      translate: -50% 0;
    }
  }
</style>
