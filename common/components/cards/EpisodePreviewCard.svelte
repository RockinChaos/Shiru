<script module>
  import SmartImage from '@/components/visual/SmartImage.svelte'
  import AudioLabel from '@/components/AudioLabel.svelte'
  import TorrentButton from '@/components/TorrentButton.svelte'
  import { CalendarDays, Tv, Timer, Search, RefreshCwOff, TriangleAlert } from '@/modules/lib/icons.js'
</script>
<script>
  import { since, fadeIn, fadeOut, isValidNumber, clampToViewport, plainDescription, countdown } from '@/modules/util.js'
  import { formatMap } from '@/modules/anime/anime.js'
  import { blockPointerEvents } from '@/modules/lib/click.js'
  import { findTorrents } from '@/modules/torrent.js'
  import { anilistClient } from '@/modules/providers/anilist/anilist.js'
  import { settings } from '@/modules/settings.js'
  import CardStatus from '@/components/cards/CardStatus.svelte'
  import DetailBadge from '@/components/cards/DetailBadge.svelte'
  import Genres from '@/components/cards/Genres.svelte'

  /** @type {{
   *   data: any,
   *   media: import('@/modules/providers/anilist/al.d.ts').Media | null,
   *   element: any,
   *   zeroEpisode?: boolean,
   *   episodeRange?: any,
   *   episodeLabel?: string | null,
   *   episodeTotal?: number | string | null,
   *   episodeTitle?: string | null,
   *   thumbnail?: string,
   *   isSpoiler?: boolean,
   *   completed?: boolean,
   *   progress?: number,
   *   duration?: number,
   *   accent?: { hsl: string, hover: string } | null
   * }} */
  let {
    data,
    media,
    element = $bindable(),
    zeroEpisode = false,
    episodeRange = null,
    episodeLabel = null,
    episodeTotal = null,
    episodeTitle = null,
    thumbnail = ' ',
    isSpoiler = false,
    completed = false,
    progress = 0,
    duration = undefined,
    accent = null
  } = $props()
  const season = $derived([media?.season?.toLowerCase(), media?.seasonYear || media?.startDate?.year].filter(part => part).join(' '))
  const description = $derived(plainDescription((!episodeRange && (data.episodeData?.summary || data.episodeData?.overview)) || media?.description))
  const skipped = $derived(media && !data.similarity && isValidNumber(data.episode) && media.mediaListEntry?.status !== 'COMPLETED' ? Math.floor(data.episode) - 1 - (media.mediaListEntry?.progress || 0) : 0)
  let hide = $state(true)
  let animating = $state(true)

  const resolvedHash = $derived(media?.id && !data.failed && findTorrents(media.id, data?.episode)[0]?.infoHash)
</script>

<div class='position-absolute w-400 max-w-full absolute-container card-preview top-0 m-auto bg-dark-light z-30 overflow-hidden cursor-pointer d-flex flex-column will-transform-opacity' style:--accent-hsl={accent?.hsl} use:clampToViewport in:fadeIn out:fadeOut onintroend={() => (animating = false)} onoutrostart={() => (animating = true)} bind:this={element}>
  <div class='image h-200 w-full position-relative text-white flex-shrink-0'>
    <SmartImage class='img-cover w-full h-full position-absolute p-0 m-0 {!(data.episodeData?.image || media?.bannerImage) && media?.genres?.includes(`Hentai`) ? `cover-rotated cover-rotated-400` : ``}' color={media?.coverImage?.color || 'var(--tertiary-color)'} images={[thumbnail, (!media ? '404_episode.jpg' : 'no_image_episode.jpg')]}/>
    {#if data.episodeData?.video && !animating}
      <video src={data.episodeData.video}
        class='img-cover w-full h-full position-absolute'
        style='opacity: {hide ? 0 : 1}; transition: opacity .3s ease'
        playsinline
        preload='none'
        loop
        muted
        onloadeddata={() => { hide = false }}
        autoplay></video>
    {/if}
    <div class='episode-caption position-absolute bottom-0 left-0 right-0 z-10'>
      {#if episodeTitle}
        <div class='episode-caption-title font-size-15 font-weight-bold line-clamp-2 overflow-hidden'>{episodeTitle}</div>
      {/if}
    </div>
    {#if data.failed}
      <div class='episode-failed icon-shadow position-absolute z-10 text-danger d-flex' role='img' data-toggle='tooltip' aria-label='Failed to resolve media'>
        <RefreshCwOff size='2rem' strokeWidth='2.4' />
      </div>
    {/if}
    {#if data.hash || resolvedHash}
      <div class='pr-5 pt-5 z-10 position-absolute top-0 right-0 text-danger icon-shadow'>
        <div aria-hidden='true' class='position-absolute episode-safe-area top-0 right-0 h-50 w-50 bg-transparent border-0 shadow-none no-feedback' use:blockPointerEvents></div>
        <TorrentButton class='btn btn-square btn-highlight shadow-none bg-transparent border-hover-highlight episode-torrent z-1 position-relative' hash={[...(data.hash && data.hash !== resolvedHash ? [data.hash] : []), ...(resolvedHash ? [resolvedHash] : [])]} torrentID={data.link} search={{ media, episode: data.episode, episodeRange: episodeRange }} size='2.5rem' strokeWidth='2.3'/>
      </div>
    {/if}
    {#if completed || progress > 0}
      <div class='progress card-progress z-10'>
        <div class='progress-bar progress-grow' style='width: {completed ? 100 : progress}%'></div>
      </div>
    {/if}
  </div>
  <div class='preview-body w-full d-flex flex-column flex-grow-1'>
    <div class='episode-meta d-flex align-items-center justify-content-between'>
      <div class='d-flex align-items-center min-w-0 gap-5'>
        <div class='episode-label min-w-0 text-white font-weight-bold text-truncate'>
          <span data-toggle='tooltip' data-title={data.parseObject?.file_name}>{episodeLabel || ''}</span>{#if episodeTotal}<span class='episode-total'>{` of ${episodeTotal}`}</span>{/if}
        </div>
        {#if !data.similarity}
          <AudioLabel {media} {data} banner={true} episode={true} icons={true} />
        {/if}
      </div>
      {#if data.date}
        <div class='text-muted text-nowrap'>{since(data.date)}</div>
      {/if}
    </div>
    <div class='card-title line-clamp-2 text-white font-weight-bold overflow-hidden' class:has-status={media?.mediaListEntry?.status}>
      <CardStatus status={media?.mediaListEntry?.status} />
      {anilistClient.title(media) || data.parseObject?.anime_title}
    </div>
    {#if media || data.similarity}
      <div class='detail-badges pt-10 text-white text-capitalize d-flex flex-wrap'>
        {#if data.similarity}
          <DetailBadge icon={Search}>{Math.round(data.similarity * 100)}% Match</DetailBadge>
        {/if}
        {#if media?.format}
          <DetailBadge icon={Tv}>{formatMap[media.format]}</DetailBadge>
        {/if}
        {#if duration && !(isSpoiler && ['hermit'].includes($settings.spoilers))}
          <DetailBadge icon={Timer}>{episodeRange ? countdown(duration * 60) : `${duration} Minutes`}</DetailBadge>
        {/if}
        {#if season}
          <DetailBadge icon={CalendarDays}>{season}</DetailBadge>
        {/if}
      </div>
    {/if}
    {#if data.failed || skipped > 0}
      <div class='episode-notice d-flex align-items-center align-self-start rounded-5 font-size-12 font-weight-semi-bold text-white'>
        <TriangleAlert size='1.4rem' strokeWidth='2.4' class='flex-shrink-0' />
        <span>{#if data.failed}Failed to resolve media{:else}{media?.mediaListEntry?.progress ? `You're on Episode ${media.mediaListEntry.progress - (zeroEpisode ? 1 : 0)}.` : `You haven't watched any episodes.`} This skips {skipped} episode{skipped > 1 ? 's' : ''}.{/if}</span>
      </div>
    {/if}
    {#if media?.genres?.length || description}
      <div class='preview-divider'></div>
    {/if}
    <Genres genres={media?.genres} class='mb-3'/>
    {#if description}
      <div class='w-full description line-clamp-4 overflow-hidden font-size-13' class:text-muted={!isSpoiler || !['moderate', 'strict', 'hermit'].includes($settings.spoilers)} class:text-spoiler={isSpoiler && ['strict', 'hermit'].includes($settings.spoilers)}>
        {description}
      </div>
    {/if}
  </div>
</div>

<style>
  .absolute-container {
    max-width: calc(100vw - 2rem) !important;
  }
  .episode-notice {
    gap: .6rem;
    margin-top: .9rem;
    padding: .55rem .8rem;
    line-height: 1.35;
    background: hsla(var(--accent-hsl), .14);
  }
  .episode-notice :global(svg) {
    color: hsl(var(--accent-hsl));
  }
  .episode-caption {
    padding: 6rem 2rem .9rem;
    background: var(--episode-preview-card-gradient);
  }
  .episode-failed {
    top: 1.2rem;
    left: 1.4rem;
  }
  .absolute-container :global(.episode-torrent) {
    width: 3.4rem;
    height: 3.4rem;
  }
  .preview-body {
    padding: 1.1rem 2rem .9rem;
  }
  .preview-divider {
    height: 1px;
    margin: 1rem -2rem .8rem;
    background: var(--card-divider);
  }
  .description {
    line-height: 1.4;
  }
</style>
