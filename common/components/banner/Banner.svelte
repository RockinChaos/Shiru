<script>
  import FullBanner from '@/components/banner/FullBanner.svelte'
  import BannerSk from '@/components/skeletons/BannerSk.svelte'
  import ErrorCard from '@/components/cards/ErrorCard.svelte'
  import { settings } from '@/modules/settings.js'
  const { data } = $props()

  function shuffle (media) {
    const array = media.filter(media => media.bannerImage || media.trailer?.id || (settings.value.adult === 'hentai' && settings.value.hentaiBanner && media.coverImage?.extraLarge)) // filter entries that shouldn't be considered first.
    let currentIndex = (array.length >= 10 ? 10 : array.length) // We only need the first 10 entries, anything else wouldn't really be high in popularity.
    let randomIndex
    while (currentIndex > 0) {
      randomIndex = Math.floor(Math.random() * currentIndex--);
      [array[currentIndex], array[randomIndex]] = [array[randomIndex], array[currentIndex]]
    }
    return array
  }

  function shuffleAndFilter (media) {
    return shuffle(media).slice(0, 6)
  }
</script>

{#await data}
  <div class='banner-frame w-full position-relative'>
    <BannerSk />
  </div>
{:then res}
  {const mediaList = $derived(res?.errors ? [] : shuffleAndFilter(res?.data?.Page?.media?.filter(Boolean) ?? []))}
  {#if mediaList.length || res?.errors}
    <div class='banner-frame w-full position-relative' class:h-400={res?.errors}>
      {#if res?.errors}
        <ErrorCard promise={res} />
      {:else}
        <FullBanner {mediaList} />
      {/if}
    </div>
  {/if}
{/await}

<style>
  .banner-frame {
    height: var(--banner-height);
  }
  @media (max-width: 576px) {
    .banner-frame {
      height: var(--banner-height-mobile);
    }
  }
</style>
