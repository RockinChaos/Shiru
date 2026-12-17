<script>
  import { playMedia } from '@/modules/player/playback.js'
  import { anilistClient } from '@/modules/providers/anilist/anilist.js'
  import { fadeIn, fadeOut, clampToViewport, clampLines, coverAccent, fitTitle, plainDescription, trailerImages } from '@/modules/util.js'
  import { episodesList } from '@/modules/episodes.js'
  import { click, blockPointerEvents } from '@/modules/lib/click.js'
  import SmartImage from '@/components/visual/SmartImage.svelte'
  import Scoring from '@/components/Scoring.svelte'
  import FavouriteButton from '@/components/FavouriteButton.svelte'
  import MediaBadges from '@/components/cards/MediaBadges.svelte'
  import RatingTags from '@/components/cards/RatingTags.svelte'
  import Genres from '@/components/cards/Genres.svelte'
  import { Play, VolumeX, Volume2, ThumbsUp, ThumbsDown, CalendarDays } from '@/modules/lib/icons.js'
  import { settings, isAuthorized } from '@/modules/settings.js'
  import { ELECTRON } from '@/modules/bridge.js'
  import { SUPPORTS } from '@/modules/support.js'

  /** @type {{
   *   media: import('@/modules/providers/anilist/al.d.ts').Media,
   *   element: any,
   *   _variables: any,
   *   type?: any
   * }} */
  let {
    media = $bindable(),
    element = $bindable(),
    _variables,
    type = null
  } = $props()

  const hasSpoiler = $derived(media?.mediaListEntry?.status && $settings.spoilerStatus.includes(media.mediaListEntry.status ?? 'NOTONLIST'))
  const accent = $derived(coverAccent(media.coverImage?.color))

  let hide = $state(true)
  let animating = $state(true)

  /** @param {import('@/modules/providers/anilist/al.d.ts').Media} media */
  function getPlayButtonText (media) {
    if (media.mediaListEntry) {
      const { status, progress } = media.mediaListEntry
      if (progress) {
        if (status === 'COMPLETED') {
          return 'Rewatch Now'
        } else {
          return 'Continue Watching'
        }
      }
    }
    return 'Watch Now'
  }
  const playButtonText = $derived(getPlayButtonText(media))
  function play() {
    if (media.status === 'NOT_YET_RELEASED') return
    playMedia(media)
  }
  let muted = $state(true)
  function toggleMute() {
    muted = !muted
  }

  const clampDescription = clampLines(1.4, 1.2)
</script>

<div class='position-absolute h-full absolute-container card-preview d-flex flex-column top-0 bottom-0 m-auto bg-dark-light z-30 cursor-pointer will-transform-opacity overflow-hidden' style:--accent-hsl={accent?.hsl} style:--accent-hover-hsl={accent?.hover} use:clampToViewport in:fadeIn out:fadeOut onintroend={() => (animating = false)} bind:this={element} onscroll={(e) => (e.target.scrollTop = 0)}>
  <div class='banner position-relative bg-black flex-shrink-0'>
    <div class='ratio-16-9 w-full h-full trailer-frame'>
      <SmartImage class='img-cover w-full h-full' images={[media.bannerImage, ...trailerImages(media.trailer?.id), media.coverImage?.extraLarge, 'no_image_episode.jpg' ]}/>
      {#await (media.trailer?.id && media) || episodesList.getMedia(media.idMal) then trailer}
        {const trailerId = $derived(trailer?.trailer?.id || trailer?.data?.trailer?.youtube_id)}
        {#if trailerId}
          {#await ELECTRON.getYouTube() then youtubeServer}
            <div style='transition: opacity .3s' class:transparent={hide}>
              <SmartImage class='position-absolute top-0 left-0 w-full h-full img-cover blur-6' images={trailerImages(trailerId)}/>
              <button type='button' class='position-absolute z-10 top-0 right-0 mx-15 btn-square bg-transparent shadow-none border-0 rounded cursor-pointer mute' data-toggle='tooltip' data-placement='left' aria-label={muted ? 'Unmute' : 'Mute'} use:click={toggleMute}>
                {#if muted}
                  <VolumeX size='2.2rem' fill='currentColor' data-tooltip-anchor/>
                {:else}
                  <Volume2 size='2.2rem' fill='currentColor' data-tooltip-anchor/>
                {/if}
              </button>
              {#if !animating}
                <iframe
                    class='w-full border-0 position-absolute left-0 preview-trailer pointer-events-none'
                    class:preview-trailer-large={!SUPPORTS.hideTrailerControls}
                    tabindex='-1'
                    title={media.title.userPreferred}
                    loading='lazy'
                    allow='autoplay'
                    allowfullscreen
                    onload={() => { setTimeout(() => (hide = false), 300).unref?.() }}
                    referrerpolicy='strict-origin-when-cross-origin'
                    src={`${youtubeServer}/embed/${trailerId}?autoplay=1&controls=0&mute=${muted ? 1 : 0}&disablekb=1&loop=1&vq=medium&playlist=${trailerId}&cc_lang_pref=ja`}
                ></iframe>
              {/if}
            </div>
          {/await}
        {/if}
      {/await}
      <RatingTags {media} {hasSpoiler} placement={media.isAdult ? 'bottom' : 'right'} class='trailer-tags top-0 left-0 z-10 opacity-90'/>
    </div>
  </div>
  <div class='w-full px-20 pt-5 preview-body d-flex flex-column flex-grow-1'>
    {#if type || type === 0}
      <div class='card-caps mt-2 gap-4 d-flex align-items-center overflow-hidden text-nowrap flex-shrink-0'>
        {#if Number.isInteger(type) && type < 0}
          <ThumbsDown class='icon-raised' fill='currentColor' strokeWidth='0' size='1.2rem'/>
        {:else if Number.isInteger(type)}
          <ThumbsUp class='icon-raised' fill='currentColor' strokeWidth='0' size='1.2rem'/>
        {/if}
        {Number.isInteger(type) ? Math.abs(type).toLocaleString() + (type >= 0 ? ' like' : ' dislike') + ((type !== 1 && type !== -1) ? 's' : '') : type}
      </div>
    {/if}
    <div class='font-scale-20 font-weight-bold text-truncate d-inline-block w-full text-white flex-shrink-0' use:fitTitle={anilistClient.title(media)}>
      {anilistClient.title(media)}
    </div>
    <div class='details-wrap text-truncate mt-2 pb-10 flex-shrink-0'>
      <MediaBadges {media} {hasSpoiler} />
    </div>
    {#if !_variables?.fileEdit}
      <div class='preview-actions divider-card flex-shrink-0'>
        <div class='d-flex flex-row'>
          <div aria-hidden='true' class='position-absolute preview-safe-area mt--10 ml--10 w-full h-50 bg-transparent border-0 shadow-none no-feedback' use:blockPointerEvents></div>
          <div class='play-group d-flex flex-grow-1 min-w-0'>
            <button type='button' class='btn btn-secondary play-btn no-scale flex-grow-1 min-w-0 text-dark font-weight-bold shadow-none border-0 d-flex align-items-center z-1' use:click={play} disabled={media.status === 'NOT_YET_RELEASED'}>
              {#if media.status === 'NOT_YET_RELEASED'}
                <CalendarDays class='play-icon mr-10 z-10 flex-shrink-0' size='1.7rem' strokeWidth='2.2'/>
                <span class='text-truncate'>Not Yet Released</span>
              {:else}
                <Play class='play-icon mr-10 z-10 flex-shrink-0' size='1.7rem' strokeWidth='2.2'/>
                <span class='text-truncate'>{playButtonText}</span>
              {/if}
            </button>
            {#if isAuthorized()}
              <Scoring {media} previewAnime={true} class='play-group-list'/>
            {/if}
          </div>
          <FavouriteButton {media} class='ml-10 fav-tint z-1'/>
        </div>
      </div>
    {/if}
    <Genres genres={media.genres} class='mb-3'/>
    {#if media.description}
      <div class='description-space w-full overflow-hidden' use:clampDescription>
        <div class='w-full description line-clamp-4 overflow-hidden font-size-13' class:text-muted={!hasSpoiler || !['strict', 'hermit'].includes($settings.spoilers)} class:text-spoiler={hasSpoiler && ['strict', 'hermit'].includes($settings.spoilers)}>
          {plainDescription(media.description)}
        </div>
      </div>
    {/if}
  </div>
</div>

<style>
  /* Keeps four digit episode counts on one row. */
  .details-wrap :global(.short-episodes > .badge) {
    padding-left: .35rem !important;
    padding-right: .35rem !important;
  }
  .preview-body :global(.title-wrap) {
    line-height: 1.1;
    padding-top: .1rem;
    margin-bottom: .2rem;
  }
  .preview-body :global(.title-compact) {
    font-size: 1.8rem !important;
  }
  .preview-body :global(.title-small) {
    font-size: 1.6rem !important;
  }
  @media (max-width: 690px) {
    .preview-body :global(.title-compact) {
      font-size: 1.45rem !important;
    }
    .preview-body :global(.title-small) {
      font-size: 1.3rem !important;
    }
  }
  .preview-actions {
    margin: 0 -2rem .8rem;
    padding: 0 2rem 1rem;
  }
  .preview-actions:last-child {
    border-bottom: 0;
  }
  /* Rendered at 3x and scaled down, so YouTube uses its desktop layout without the phone controls. */
  .preview-trailer-large {
    width: 300% !important;
    height: 600%;
    transform: scale(calc(1 / 3)) translate(0, -50%);
    transform-origin: top left;
  }
  .trailer-frame {
    clip-path: inset(0 round var(--card-radius) var(--card-radius) 0 0);
  }
  .banner::after {
    content: '';
    position: absolute;
    pointer-events: none;
    left: 0;
    bottom: -1px;
    width: 100%;
    height: calc(.2rem + 1px);
    background: var(--accent-line-gradient) top / 100% .2rem no-repeat, linear-gradient(hsla(var(--accent-hsl), var(--accent-gradient-opacity)), hsla(var(--accent-hsl), var(--accent-gradient-opacity))), var(--dark-color-light);
  }
  .description-space {
    padding-bottom: .2rem;
  }
  .preview-body {
    min-height: 0;
  }
  .absolute-container {
    width: min(35rem, 90vw);
    outline-color: hsla(var(--accent-hsl), .25);
    text-transform: none;
    box-shadow: var(--preview-card-shadow);
  }
  .trailer-frame :global(.trailer-tags) {
    margin: 1rem 0 0 2rem;
  }
  .mute {
    margin-top: calc(1rem - 1px);
    opacity: .9;
    filter: var(--art-overlay-shadow);
    transition: opacity .15s ease, scale .2s ease, transform .15s ease;
  }
  .mute:focus-visible {
    opacity: 1;
  }
  @media (hover: hover) {
    .mute:hover {
      opacity: 1;
    }
  }
</style>
