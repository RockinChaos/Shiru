<script>
  import SoftModal from '@/components/modals/SoftModal.svelte'
  import { TvMinimalPlay, X } from '@/modules/lib/icons.js'
  import { anilistClient } from '@/modules/providers/anilist/anilist.js'
  import { click } from '@/modules/lib/click.js'
  import SmartImage from '@/components/visual/SmartImage.svelte'
  import { episodesList } from '@/modules/episodes.js'
  import { ELECTRON } from '@/modules/bridge.js'
  import { modal } from '@/modules/navigation.js'

  const { staticMedia, showButton = true } = $props()
  const trailer = $derived(staticMedia.trailer?.id || episodesList.getMedia(staticMedia.idMal).then(metadata => metadata?.data?.trailer?.youtube_id))
  let loading = $derived(!!staticMedia?.id)

  function close () {
    modal.close(modal.TRAILER)
  }

</script>
{#await trailer then trailerId}
  {#if trailerId && showButton}
    <button type='button' class='btn bg-dark-light btn-lg btn-square d-flex align-items-center justify-content-center shadow-none border-0 mr-10' data-toggle='tooltip' data-placement='top' data-title='Watch Trailer' use:click={() => modal.toggle(modal.TRAILER)}>
      <TvMinimalPlay size='1.7rem' />
    </button>
  {/if}
{/await}
<SoftModal class='pointer-events-none w-full scrollbar-none align-items-center mb-30' css='top-0 left-0 position-fixed' showModal={$modal[modal.TRAILER]} shouldRender={true} {close} id={modal.TRAILER}>
  <div class='pointer-events-auto d-flex align-items-center rounded-top-5 w-full wm-calc bg-dark h-40'>
    <span class='title ml-20 font-weight-very-bold text-muted select-text mr-20 font-scale-18'>{anilistClient.title(staticMedia)}</span>
    <button type='button' class='btn btn-square bg-transparent shadow-none border-0 d-flex align-items-center justify-content-center ml-auto mr-5' data-toggle='tooltip' data-placement='left' data-shortcut='Escape' aria-label='Close' use:click={close}><X size='1.7rem' strokeWidth='3'/></button>
  </div>
  <div class='pointer-events-auto ratio-16-9 position-relative w-full wm-calc overflow-hidden rounded-bottom-5'>
<!--    < css='h-full' bind:hide={$hide} loop={false} bind:autoPause={$modal[modal.TRAILER]} autoPlay={false} autoMute={false} controls={true} fullScreen={true} ids={[staticMedia.trailer?.id, () => episodesList.getMedia(staticMedia.idMal).then(metadata => [metadata?.data?.trailer?.youtube_id])]} title={staticMedia.title.userPreferred}/>-->
    {#key staticMedia?.id}
      {#await trailer then trailerId}
        {#if trailerId}
          {#if $modal[modal.TRAILER]}
            {#await ELECTRON.getYouTube() then youtubeServer}
              <div class='pointer-events-auto ratio-16-9 position-relative w-full wm-calc'>
                <SmartImage class='ratio-16-9 img-cover w-full h-full rounded-bottom-6' images={[...(trailerId ? [`https://i.ytimg.com/vi/${trailerId}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${trailerId}/hqdefault.jpg`] : []), staticMedia.bannerImage, staticMedia.coverImage?.extraLarge, 'no_image_episode.jpg' ]} hidden={!loading}/>
                <iframe
                    class='position-absolute w-full h-full top-0 left-0 border-0 rounded-bottom-5'
                    class:d-none={loading}
                    title={staticMedia.title.userPreferred}
                    allow='autoplay'
                    allowfullscreen
                    onload={() => { loading = false }}
                    src={`${youtubeServer}/embed/${trailerId}?autoplay=1&vq=medium&cc_lang_pref=ja`}
                ></iframe>
              </div>
            {/await}
          {/if}
        {/if}
      {/await}
    {/key}
  </div>
</SoftModal>

<style>
  .rounded-top-5 {
    border-radius: .5rem .5rem 0 0;
  }
  .rounded-bottom-5 {
    border-radius: 0 0 .5rem .5rem;
  }
  .wm-calc {
    max-width: min(max(70vw, 100rem), calc(75vh * (16 / 9)));
  }
  .title {
    display: inline-block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }
</style>
