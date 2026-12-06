<script>
  import { formatMap } from '@/modules/anime/anime.js'
  import { playMedia } from '@/modules/player/playback.js'
  import { anilistClient, currentYear } from '@/modules/providers/anilist/anilist.js'
  import { fadeIn, fadeOut, clampToViewport } from '@/modules/util.js'
  import { episodesList, getMediaMaxEp } from '@/modules/episodes.js'
  import { click, blockPointerEvents } from '@/modules/lib/click.js'
  import SmartImage from '@/components/visual/SmartImage.svelte'
  import Scoring from '@/components/Scoring.svelte'
  import { Heart, Play, VolumeX, Volume2, ThumbsUp, ThumbsDown } from '@/modules/lib/icons.js'
  import { settings, isAuthorized, alToken } from '@/modules/settings.js'
  import { mediaCache } from '@/modules/cache.js'
  import { ELECTRON } from '@/modules/bridge.js'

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

  const isFavourite = $derived($mediaCache[media.id]?.isFavourite ?? media.isFavourite)
  const maxEp = $derived(getMediaMaxEp(media))
  const hasSpoiler = $derived(media?.mediaListEntry?.status && $settings.spoilerStatus.includes(media.mediaListEntry.status ?? 'NOTONLIST'))

  let hide = $state(true)

  /** @param {import('@/modules/providers/anilist/al.d.ts').Media} media */
  function getPlayButtonText (media) {
    if (media.mediaListEntry) {
      const { status, progress } = media.mediaListEntry
      if (progress) {
        if (status === 'COMPLETED') {
          return 'Rewatch Now'
        } else {
          return 'Continue Now'
        }
      }
    }
    return 'Watch Now'
  }
  const playButtonText = $derived(getPlayButtonText(media))
  function toggleFavourite() {
    anilistClient.favourite({ id: media.id, isFavourite: !isFavourite }, media)
  }
  function play() {
    if (media.status === 'NOT_YET_RELEASED') return
    playMedia(media)
  }
  let muted = $state(true)
  function toggleMute() {
    muted = !muted
  }
</script>

<div class='position-absolute h-full absolute-container top-0 bottom-0 m-auto bg-dark-light z-30 rounded cursor-pointer will-transform-opacity overflow-hidden clip-0-rounded' use:clampToViewport in:fadeIn out:fadeOut bind:this={element} onscroll={(e) => (e.target.scrollTop = 0)}>
  <div class='banner position-relative bg-black'>
    <div class='ratio-16-9 w-full h-full clip-0'>
      <SmartImage class='img-cover w-full h-full' images={[media.bannerImage, ...(media.trailer?.id ? [`https://i.ytimg.com/vi/${media.trailer.id}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${media.trailer.id}/hqdefault.jpg`] : []), media.coverImage?.extraLarge, 'no_image_episode.jpg' ]}/>
      {#await (media.trailer?.id && media) || episodesList.getMedia(media.idMal) then trailer}
        {const trailerId = $derived(trailer?.trailer?.id || trailer?.data?.trailer?.youtube_id)}
        {#if trailerId}
          {#await ELECTRON.getYouTube() then youtubeServer}
            <div style='transition: opacity .3s' class:transparent={hide}>
              <SmartImage class='position-absolute top-0 left-0 w-full h-full img-cover blur-6' images={[`https://i.ytimg.com/vi/${trailerId}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${trailerId}/hqdefault.jpg`]}/>
              <button type='button' class='position-absolute z-10 top-0 right-0 m-15 btn-square bg-transparent shadow-none border-0 rounded cursor-pointer mute' data-toggle='tooltip' data-placement='left' aria-label={muted ? 'Unmute' : 'Mute'} style='filter: drop-shadow(0 0 .4rem hsla(var(--black-color-hsl), 1))' use:click={toggleMute}>
                {#if muted}
                  <VolumeX size='2.2rem' fill='currentColor'/>
                {:else}
                  <Volume2 size='2.2rem' fill='currentColor'/>
                {/if}
              </button>
              <iframe
                  class='w-full border-0 position-absolute left-0 preview-trailer pointer-events-none'
                  tabindex='-1'
                  title={media.title.userPreferred}
                  loading='lazy'
                  allow='autoplay'
                  allowfullscreen
                  onload={() => { setTimeout(() => (hide = false), 300).unref?.() }}
                  referrerpolicy='strict-origin-when-cross-origin'
                  src={`${youtubeServer}/embed/${trailerId}?autoplay=1&controls=0&mute=${muted ? 1 : 0}&disablekb=1&loop=1&vq=medium&playlist=${trailerId}&cc_lang_pref=ja`}
              ></iframe>
            </div>
          {/await}
        {/if}
      {/await}
    </div>
  </div>
  <div class='w-full px-20'>
    <div class='font-scale-20 font-weight-bold text-truncate d-inline-block w-full text-white'>
      {anilistClient.title(media)}
    </div>
    {#if !_variables?.fileEdit}
      <div class='d-flex flex-row position-relative'>
        <div aria-hidden='true' class='position-absolute preview-safe-area top-0 left-0 h-50 bg-transparent border-0 shadow-none no-feedback' use:blockPointerEvents></div>
        <button type='button' class='btn btn-secondary flex-grow-1 text-dark font-weight-bold shadow-none border-0 d-flex align-items-center justify-content-center z-1' use:click={play} disabled={media.status === 'NOT_YET_RELEASED'}>
          <Play class='pr-10 z-10' fill='currentColor' size='2.2rem'/>
          {playButtonText}
        </button>
        {#if isAuthorized()}
          <Scoring {media} previewAnime={true}/>
        {/if}
        {#if alToken}
          <button type='button' class='btn btn-square ml-10 d-flex align-items-center justify-content-center shadow-none border-0 z-1' data-toggle='tooltip' data-placement='top' data-title={isFavourite ? 'Unfavourite' : 'Favourite'} use:click={toggleFavourite} disabled={!alToken}>
            <div class='favourite d-flex align-items-center justify-content-center'>
              <div class='glow-pulse' aria-hidden='true'><Heart color={isFavourite ? 'var(--tertiary-color)' : 'currentColor'} fill={isFavourite ? 'var(--tertiary-color)' : 'transparent'} size='1.7rem'/></div>
              <Heart color={isFavourite ? 'var(--tertiary-color)' : 'currentColor'} fill={isFavourite ? 'var(--tertiary-color)' : 'transparent'} size='1.7rem'/>
            </div>
          </button>
        {/if}
      </div>
    {/if}
    <div class='text-truncate pb-10'>
      <div class='details text-white text-capitalize pt-10 d-flex flex-wrap'>
        {#if type || type === 0}
          <span class='d-flex badge pl-5 pr-5 d-flex align-items-center justify-content-center font-scale-14'>
            {#if Number.isInteger(type) && type >= 0}
              <ThumbsUp fill='currentColor' class='m-0 p-0 pr-5 {type === 0 ? "text-muted" : "text-success"}' size='1.9rem'/>
            {:else if Number.isInteger(type) && type < 0}
              <ThumbsDown fill='currentColor' class='text-danger m-0 p-0 pr-5' size='1.9rem'/>
            {/if}
            <span> {(Number.isInteger(type) ? Math.abs(type).toLocaleString() + (type >= 0 ? ' like' : ' dislike') + ((type !== 1 && type !== -1) ? 's' : '') : type)}</span>
          </span>
        {/if}
        <span class='badge pl-5 pr-5 font-scale-14'>
          {#if media.format}
            {formatMap[media.format]}
          {/if}
        </span>
        {#if maxEp > 1 || (maxEp !== 1 && ['CURRENT', 'REPEATING', 'PAUSED', 'DROPPED'].includes(media.mediaListEntry?.status) && media.mediaListEntry?.progress)}
          <span class='badge pl-5 pr-5 font-scale-14'>
            {['CURRENT', 'REPEATING', 'PAUSED', 'DROPPED'].includes(media.mediaListEntry?.status) && media.mediaListEntry?.progress ? media.mediaListEntry.progress + ' / ' : ''}{maxEp && maxEp !== 0 && !(media.mediaListEntry?.progress > maxEp) ? maxEp : '?'}
            Episodes
          </span>
        {:else if media.duration && (!hasSpoiler || !['hermit'].includes($settings.spoilers))}
          <span class='badge pl-5 pr-5 font-scale-14'>
            {media.duration + ' Minutes'}
          </span>
        {/if}
        {#if media.isAdult}
        <span class='badge pl-5 pr-5 font-scale-14'>
            Rated 18+
          </span>
        {/if}
        {#if media.season || media.seasonYear || media.startDate?.year || media.status === 'RELEASING'}
          <span class='badge pl-5 pr-5 font-scale-14'>
            {[media.season?.toLowerCase(), (media.seasonYear || media.startDate?.year || currentYear)].filter(s => s).join(' ')}
          </span>
        {:else if media.status === 'NOT_YET_RELEASED'}
          <span class='badge pl-5 pr-5 font-scale-14'>
            Not Released
          </span>
        {/if}
        {#if media.averageScore}
          {#if (!hasSpoiler || !['strict', 'hermit'].includes($settings.spoilers))}
            <span class='badge pl-5 pr-5 font-scale-14'>{media.averageScore + '%'} Rating</span>
          {/if}
          {#if media.stats?.scoreDistribution && (!type && type !== 0) && (!hasSpoiler || !['moderate', 'strict', 'hermit'].includes($settings.spoilers))}
            <span class='badge pl-5 pr-5 font-scale-14'>{anilistClient.reviews(media)} Reviews</span>
          {/if}
        {/if}
      </div>
    </div>
    {#if media.description}
      <div class='w-full h-full description overflow-hidden font-scale-14' class:text-muted={!hasSpoiler || !['strict', 'hermit'].includes($settings.spoilers)} class:text-spoiler={hasSpoiler && ['strict', 'hermit'].includes($settings.spoilers)}>
        {media.description?.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()}
      </div>
    {/if}
  </div>
</div>

<style>
  .details > span:not(:last-child) {
    margin-right: .2rem;
    margin-bottom: .1rem;
  }
  .details::after {
    content: '';
    position: absolute;
    pointer-events: none;
    left: 0;
    bottom: 0;
    width: 100%;
    height: 100%;
    background: var(--preview-card-end-gradient);
  }
  .banner::after {
    content: '';
    position: absolute;
    pointer-events: none;
    left: 0;
    top: 0;
    width: 100%;
    height: 100.5%;
    background: var(--preview-card-trailer-gradient);
  }
  .absolute-container {
    will-change: transform, opacity, bottom;
    left: -100%;
    right: -100%;
    width: min(35rem, 90vw);
  }
  .preview-safe-area {
    margin-top: -1rem !important;
    margin-left: -1rem !important;
    width: calc(100% + 2rem) !important;
  }
</style>
