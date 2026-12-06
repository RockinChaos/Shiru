<script>
  import { formatMap, genreIcons } from '@/modules/anime/anime.js'
  import { getEpisodeMetadataForMedia, getKitsuMappings, getMediaMaxEp } from '@/modules/episodes.js'
  import { play } from '@/modules/player/playback.js'
  import { Clapperboard, Users, Heart, Play, Timer, TrendingUp, Tv, Hash, ArrowDown01, ArrowUp10, X } from '@/modules/lib/icons.js'
  import { copyToClipboard } from '@/modules/lib/clipboard.js'
  import { settings, isAuthorized, alToken } from '@/modules/settings.js'
  import { mediaCache, fromCache } from '@/modules/cache.js'
  import { anilistClient } from '@/modules/providers/anilist/anilist.js'
  import { click } from '@/modules/lib/click.js'
  import Details from '@/modals/details/components/Details.svelte'
  import EpisodeList from '@/modals/details/components/EpisodeList.svelte'
  import ToggleList from '@/modals/details/components/ToggleList.svelte'
  import Scoring from '@/components/Scoring.svelte'
  import TrailerModal from '@/modals/TrailerModal.svelte'
  import SmartImage from '@/components/visual/SmartImage.svelte'
  import AudioLabel from '@/components/AudioLabel.svelte'
  import Following from '@/modals/details/components/Following.svelte'
  import { COMMON } from '@/modules/bridge.js'
  import SmallCard from '@/components/cards/SmallCard.svelte'
  import SmallCardSk from '@/components/skeletons/SmallCardSk.svelte'
  import SoftModal from '@/components/modals/SoftModal.svelte'
  import { resizeObserver } from '@/modules/util.js'
  import { modal } from '@/modules/navigation.js'
  import { writable } from 'simple-store-svelte'
  import DOMPurify from 'dompurify'
  import { marked } from 'marked'

  function close () {
    modal.close(modal.ANIME_DETAILS)
  }

  let container = $state(null)
  const missingIds = writable([])
  async function searchRelatedMedia (mediaCache, recommendations) {
    const searchIDS = [...(staticMedia.relations?.edges?.filter(({ node }) => node.type === 'ANIME').map(({ node }) => node.id) || []), ...((await recommendations)?.data?.Media?.recommendations?.edges?.map(({ node }) => node.mediaRecommendation?.id) || [])]
    if (searchIDS.length === 0) {
      missingIds.set(searchIDS.filter(id => !mediaCache.value[id]))
      return Promise.resolve([])
    }
    const result = await anilistClient.searchAllIDS({ page: 1, perPage: 50, id: searchIDS })
    missingIds.set(searchIDS.filter(id => !mediaCache.value[id]))
    return Promise.resolve({
      ...result,
      data: {
        ...result.data,
        Page: {
          ...result.data.Page,
          media: (result?.data?.Page?.media || []).filter(media => mediaCache.value[media.id])
        }
      }
    })
  }
  function getPlayButtonText (media) {
    if (media?.mediaListEntry) {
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
  function toggleFavourite () {

    anilistClient.favourite({ id: media.id, isFavourite: !isFavourite }, media)
  }

  function sanitize(body) {
    if (!body) return ''
    const cleanBody = body.trim()
      .replace(/\.\.+(?=\s*$)/gm, '.') // Remove excessive trailing "..."
      .replace(/\n/g, '<br>')  // Convert all \n to <br>
      .replace(/(<br\s*\/?>){2,}/gi, '<br><br>') // Then collapse 2+ <br> to exactly 2
      .replace(/^(<br\s*\/?>\s*)+|(<br\s*\/?>\s*)+$/gi, '') // Remove any prepended or appended <br>.
    marked.setOptions({
      pedantic: false,
      breaks: true,
      gfm: true
    })
    return DOMPurify.sanitize(marked.parse(cleanBody).trim(), {
      ALLOWED_TAGS: [
        'p', 'br', 'span', 'div',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
        'strong', 'em', 'b', 'i', 'u', 's', 'del', 'ins', 'mark',
        'ul', 'ol', 'li',
        'blockquote',
        'code', 'pre',
        'a',
        'img',
        'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
        'hr',
        'details', 'summary',
        'input'
      ],
      ALLOWED_ATTR: [
        'href', 'target', 'rel', 'title',
        'src', 'alt', 'width', 'height',
        'class', 'id',
        'align',
        'type', 'checked', 'disabled'
      ]
    })
  }

  function resetScroll(node) {
    node.scrollLeft = 0
    return {
      update() {
        node.scrollLeft = 0
      }
    }
  }

  let episodeList = $state.raw([])
  let episodeLoad = $state(null)

  let rightColumn = $state()
  const syncColumnHeights = resizeObserver((node) => {
    if (rightColumn) {
      const leftHeight = node.offsetHeight
      if (rightColumn.style.height !== `${leftHeight}px`) {
        rightColumn.style.height = `${leftHeight}px`
      }
    }
  })
  const view = $derived($modal[modal.ANIME_DETAILS]?.data)
  let previousMedia
  const media = $derived.by(() => {
    previousMedia = view ? fromCache($mediaCache, view.id === previousMedia?.id ? previousMedia : (mediaCache.value[view.id] ?? view)) : null
    return previousMedia
  })
  const isFavourite = $derived($mediaCache[media?.id]?.isFavourite ?? media?.isFavourite)

  let previousStaticMedia
  const staticMedia = $derived.by(() => {
    if (!media || !previousStaticMedia || previousStaticMedia.id !== media.id) previousStaticMedia = media
    return previousStaticMedia
  })
  let episodeOrder = $derived(!!staticMedia)
  const EpisodeOrderIcon = $derived(episodeOrder ? ArrowDown01 : ArrowUp10)
  const watched = $derived(media?.mediaListEntry?.status === 'COMPLETED')
  const hasSpoiler = $derived($settings.spoilerStatus.includes(media?.mediaListEntry?.status ?? 'NOTONLIST'))
  const userProgress =  $derived(['CURRENT', 'REPEATING', 'PAUSED', 'DROPPED'].includes(media?.mediaListEntry?.status) && media?.mediaListEntry?.progress)
  const recommendations = $derived(staticMedia && anilistClient.recommendations({ id: staticMedia.id }))
  const searchIDS = $derived(staticMedia && searchRelatedMedia(mediaCache, recommendations))
  $effect(() => {
    if (staticMedia) container?.scrollTo({ top: 0, behavior: 'smooth' })
  })
  const playButtonText = $derived(getPlayButtonText(media))
</script>

<SoftModal class='m-0 w-full h-full rounded bg-dark-dim pt-0 mx-sm-20 mx-md-30 scrollbar-none' showModal={staticMedia} {close} id={modal.ANIME_DETAILS}>
  <button data-toggle='tooltip' data-shortcut='Escape' data-placement='left' aria-label='Close' class='btn btn-square rounded-circle w-40 h-40 close cursor-pointer z-30 bg-dark-very-light right-0 position-fixed mr-navigation-safe-area d-flex align-items-center justify-content-center text-white' type='button' use:click={() => close()}>
    <X size='1.7rem' strokeWidth='3' />
  </button>
  <div bind:this={container} class='overflow-y-auto overflow-x-hidden position-relative'>
    <SmartImage class='w-full img-cover details-backdrop position-absolute' images={[
      staticMedia.bannerImage,
      ...(staticMedia.trailer?.id ? [
        `https://i.ytimg.com/vi/${staticMedia.trailer.id}/maxresdefault.jpg`,
        `https://i.ytimg.com/vi/${staticMedia.trailer.id}/hqdefault.jpg`] : []),
        () => getKitsuMappings(staticMedia).then(metadata =>
          [metadata?.included?.[0]?.attributes?.coverImage?.original,
           metadata?.included?.[0]?.attributes?.coverImage?.large,
           metadata?.included?.[0]?.attributes?.coverImage?.small,
           metadata?.included?.[0]?.attributes?.coverImage?.tiny]),
        () => getEpisodeMetadataForMedia(staticMedia).then(metadata => metadata?.[1]?.image)]}/>
    <div class='row px-20'>
      <div class='col-lg-7 col-12 pb-10'>
        <div use:syncColumnHeights>
          <div class='d-flex flex-sm-row flex-column align-items-sm-end pb-20 mb-15'>
            <div class='cover d-flex flex-row align-items-sm-end align-items-center justify-content-center max-w-full mb-sm-0 mb-20 w-full' style='max-height: 50vh;'>
              <div class='position-relative h-full'>
                <SmartImage class='rounded img-cover overflow-hidden h-full w-full' color={staticMedia?.coverImage?.color || 'var(--tertiary-color)'} images={[staticMedia.coverImage?.extraLarge, staticMedia.coverImage?.medium, 'no_image_cover.jpg']}/>
                <AudioLabel {media} viewAnime={true} />
              </div>
            </div>
            <div class='pl-sm-20 ml-sm-20'>
              <h1 class='font-weight-very-bold text-white select-text mb-0 font-scale-40'>{anilistClient.title(staticMedia)}</h1>
              <div class='d-flex flex-row font-size-18 flex-wrap mt-5'>
                {#if staticMedia.averageScore && (!hasSpoiler || !['strict', 'hermit'].includes($settings.spoilers))}
                  <div class='d-flex flex-row mt-10' data-toggle='tooltip' data-title='{staticMedia.averageScore / 10} by {anilistClient.reviews(staticMedia)} reviews'>
                    <TrendingUp class='mx-10' size='2.2rem' />
                    <span class='mr-20'>
                      Rating: {staticMedia.averageScore + '%'}
                    </span>
                  </div>
                {/if}
                {#if staticMedia.format}
                  <div class='d-flex flex-row mt-10'>
                    <Tv class='mx-10' size='2.2rem' />
                    <span class='mr-20 text-capitalize'>
                      Format: {formatMap[staticMedia.format]}
                    </span>
                  </div>
                {/if}
                {#if staticMedia.episodes !== 1}
                  {const maxEp = $derived(getMediaMaxEp(staticMedia))}
                  <div class='d-flex flex-row mt-10'>
                    <Clapperboard class='mx-10' size='2.2rem' />
                    <span class='mr-20'>
                      Episodes: {maxEp && maxEp !== 0 ? maxEp : '?'}
                    </span>
                  </div>
                {:else if staticMedia.duration}
                  <div class='d-flex flex-row mt-10'>
                    <Timer class='mx-10' size='2.2rem' />
                    <span class='mr-20'>
                      Length: {staticMedia.duration + ' min'}
                    </span>
                  </div>
                {/if}
                {#if staticMedia.averageScore && staticMedia.stats?.scoreDistribution && (!hasSpoiler || !['moderate', 'strict', 'hermit'].includes($settings.spoilers))}
                  <div class='d-flex flex-row mt-10'>
                    <Users class='mx-10' size='2.2rem' />
                    <span class='mr-20' data-toggle='tooltip' data-title='{staticMedia.averageScore / 10} by {anilistClient.reviews(staticMedia)} reviews'>
                      Reviews: {anilistClient.reviews(staticMedia)}
                    </span>
                  </div>
                {/if}
              </div>
              <div class='d-flex flex-row flex-wrap play'>
                <button type='button' class='btn btn-lg btn-secondary w-250 text-dark font-weight-bold shadow-none border-0 d-flex align-items-center justify-content-center mr-20 mt-20' use:click={() => play(media)} disabled={staticMedia.status === 'NOT_YET_RELEASED'}>
                  <Play class='mr-10' fill='currentColor' size='1.6rem' />
                  {playButtonText}
                </button>
                <div class='mt-20 d-flex'>
                  {#if isAuthorized()}
                    <Scoring class='mr-10 '{media} viewAnime={true} />
                  {/if}
                  {#if alToken}
                    <button type='button' class='btn bg-dark-light btn-lg btn-square d-flex align-items-center justify-content-center shadow-none border-0 mr-10' data-toggle='tooltip' data-placement='top' data-title={isFavourite ? 'Unfavourite' : 'Favourite'} use:click={toggleFavourite} disabled={!alToken}>
                      <div class='favourite d-flex align-items-center justify-content-center'>
                        <div class='glow-pulse' aria-hidden='true'><Heart color={isFavourite ? 'var(--tertiary-color)' : 'currentColor'} fill={isFavourite ? 'var(--tertiary-color)' : 'transparent'} size='1.7rem' /></div>
                        <Heart color={isFavourite ? 'var(--tertiary-color)' : 'currentColor'} fill={isFavourite ? 'var(--tertiary-color)' : 'transparent'} size='1.7rem' />
                      </div>
                    </button>
                  {/if}
                  <TrailerModal {staticMedia} />
                  <button type='button' class='btn bg-dark-light btn-lg btn-square d-none align-items-center justify-content-center shadow-none border-0 mr-10' class:d-flex={staticMedia.id} data-toggle='tooltip' data-placement='top' data-title='Share to Clipboard' use:click={() => copyToClipboard(`https://anilist.co/anime/${staticMedia.id}`, 'share URL')} oncontextmenu={event => {
                    event.preventDefault()
                    COMMON.openURI(`https://anilist.co/anime/${staticMedia.id}`)
                  }}>
                    <img class='rounded w-20' src='anilist_icon.png' alt='Anilist'>
                  </button>
                  <button type='button' class='btn bg-dark-light btn-lg btn-square d-none align-items-center justify-content-center shadow-none border-0' class:d-flex={staticMedia.idMal} data-toggle='tooltip' data-placement='top' data-title='Share to Clipboard' use:click={() => copyToClipboard(`https://myanimelist.net/anime/${staticMedia.idMal}`, 'share URL')} oncontextmenu={event => {
                    event.preventDefault()
                    COMMON.openURI(`https://myanimelist.net/anime/${staticMedia.idMal}`)
                  }}>
                    <img class='rounded w-20' src='myanimelist_icon.png' alt='MyAnimeList'>
                  </button>
                </div>
              </div>
              <Following media={staticMedia} />
            </div>
          </div>
          <Details media={staticMedia} alt={recommendations} />
          <div use:resetScroll={staticMedia?.id} class='m-0 px-20 pb-0 pt-10 d-flex flex-row text-nowrap overflow-x-scroll text-capitalize align-items-start'>
            {#each staticMedia.tags as tag (tag.name)}
              {#if !(hasSpoiler && ((tag.isGeneralSpoiler && ['strict', 'hermit'].includes($settings.spoilers)) || (tag.isMediaSpoiler && ['moderate', 'strict', 'hermit'].includes($settings.spoilers))))}
                <div class='bg-dark-light px-20 py-10 mr-10 rounded text-nowrap d-flex align-items-center'>
                  <Hash class='mr-5' size='1.8rem' /><span class='font-weight-bolder select-text'>{tag.name}</span><span class='font-weight-light'>: {tag.rank}%</span>
                </div>
              {/if}
            {/each}
          </div>
          <div use:resetScroll={staticMedia?.id} class='m-0 px-20 pb-0 pt-10 d-flex flex-row text-nowrap overflow-x-scroll text-capitalize align-items-start'>
            {#each staticMedia.genres as genre (genre)}
              {const GenreIcon = $derived(genreIcons[genre])}
              <div class='bg-dark-light px-20 py-10 mr-10 rounded text-nowrap d-flex align-items-center select-text'><GenreIcon class='mr-5' size='1.8rem' /> {genre}</div>
            {/each}
          </div>
          {#if staticMedia.description}
            <div class='w-full d-flex flex-row align-items-center pt-20 mt-10'>
              <hr class='w-full' />
              <div class='font-size-18 font-weight-semi-bold px-20 text-white'>Synopsis</div>
              <hr class='w-full' />
            </div>
            <div class='font-size-16 pt-20 select-text overflow-hidden' class:line-clamp-4={hasSpoiler && ['strict', 'hermit'].includes($settings.spoilers)} class:text-spoiler={hasSpoiler && ['strict', 'hermit'].includes($settings.spoilers)}>
              <!-- eslint-disable-next-line svelte/no-at-html-tags -->
              {@html sanitize(staticMedia.description)}
            </div>
          {/if}
          {#if episodeList?.length}
            <div class='w-full d-flex d-lg-none flex-row align-items-center pt-20 mt-10' class:cursor-pointer={episodeList.length > 1} aria-hidden='true' use:click={() => { if (episodeList.length > 1) episodeOrder = !episodeOrder }}>
              <hr class='w-full' />
              <div class='position-absolute font-size-18 font-weight-semi-bold px-20 text-white' style='left: 50%; transform: translateX(-50%);'>Episodes</div>
              <hr class='w-full' />
              {#if episodeList.length > 1}
                <div class='ml-auto pl-20 font-size-12 more text-muted text-nowrap pr-20' use:click={() => { episodeOrder = !episodeOrder }}>Reverse</div>
              {/if}
            </div>
          {/if}
          <div class='col-lg-5 col-12 d-lg-none flex-column mt-20'>
            <EpisodeList {episodeList} {episodeLoad} mobileList={true} media={staticMedia} {episodeOrder} {userProgress} {watched} {hasSpoiler} episodeCount={getMediaMaxEp(media)} {play} class='h-600' />
          </div>
          <div class='d-lg-block'>
            <ToggleList list={ staticMedia.relations?.edges?.filter(({ node, relationType }) => relationType !== 'CHARACTER' && node.type === 'ANIME' && node.format !== 'MUSIC' && !(settings.value.adult === 'none' && node.isAdult) && !(settings.value.adult !== 'hentai' && node.genres?.includes('Hentai')) && !$missingIds.includes(node.id)).sort((a, b) => (a.node.seasonYear || Infinity) - (b.node.seasonYear || Infinity)) } promise={searchIDS}   title='Relations'>
              {#snippet children({ item, promise })}
                {#await promise}
                  <div class='small-card'>
                    <SmallCardSk />
                  </div>
                {:then res}
                  {#if res}
                    <div class='small-card'>
                      <SmallCard data={item.node} type={item.relationType.replace(/_/g, ' ').toLowerCase()} />
                    </div>
                  {/if}
                {/await}
              {/snippet}
            </ToggleList>
            {#await recommendations then res}
              {const media = $derived(res?.data?.Media)}
              {#if media}
                <ToggleList list={ media.recommendations?.edges?.filter(({ node }) => node.mediaRecommendation && !(settings.value.adult === 'none' && node.mediaRecommendation.isAdult) && !(settings.value.adult !== 'hentai' && node.mediaRecommendation.genres?.includes('Hentai')) && !$missingIds.includes(node.mediaRecommendation.id)).sort((a, b) => b.node.rating - a.node.rating) } promise={searchIDS}   title='Recommendations'>
                  {#snippet children({ item, promise })}
                    {#await promise}
                      <div class='small-card'>
                        <SmallCardSk />
                      </div>
                    {:then res}
                      {#if res}
                        <div class='small-card'>
                          <SmallCard data={item.node.mediaRecommendation} type={item.node.rating} />
                        </div>
                      {/if}
                    {/await}
                  {/snippet}
                </ToggleList>
              {/if}
            {/await}
          </div>
        </div>
      </div>
      <div class='col-lg-5 col-12 d-none d-lg-flex flex-column pl-lg-20' bind:this={rightColumn}>
        {#if episodeList?.length > 1}
          <button type='button' class='btn btn-square rounded-circle w-40 h-40 order cursor-pointer z-30 bg-dark-very-light position-absolute d-flex align-items-center justify-content-center text-white' data-toggle='tooltip' data-placement='top' data-title='Reverse Episodes' use:click={()=> { episodeOrder = !episodeOrder }}>
            <EpisodeOrderIcon size='2rem' />
          </button>
        {/if}
        <EpisodeList bind:episodeLoad bind:episodeList media={staticMedia} {episodeOrder} {userProgress} {watched} {hasSpoiler} episodeCount={getMediaMaxEp(media)} {play} />
      </div>
    </div>
  </div>
</SoftModal>

<style>
  .close {
    top: 4rem !important;
    left: unset !important;
    right: 4rem !important;
  }
  .order {
    top: 7rem !important;
    left: -5rem !important;
  }
  .play {
    justify-content: center;
  }
  @media (min-width: 577px) {
    .cover {
      max-width: 35% !important;
    }
    .play {
      justify-content: left;
    }
  }
  .row {
    padding-top: 12rem !important
  }
  @media (min-width: 769px) {
    .row  {
      padding: 0 10rem;
    }
  }
  .cover {
    aspect-ratio: 7/10;
  }
</style>
