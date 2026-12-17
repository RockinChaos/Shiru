<script>
  import { Star, Adult } from '@/modules/lib/icons.js'
  import { anilistClient } from '@/modules/providers/anilist/anilist.js'
  import { settings } from '@/modules/settings.js'

  /** @type {{ media: import('@/modules/providers/anilist/al.d.ts').Media, hasSpoiler?: boolean, placement?: string, class?: string }} */
  const { media, hasSpoiler = false, placement = 'top', class: className = '' } = $props()
  const showRating = $derived(media.averageScore && (!hasSpoiler || !['strict', 'hermit'].includes($settings.spoilers)))
  const showReviews = $derived(media.stats?.scoreDistribution && (!hasSpoiler || !['moderate', 'strict', 'hermit'].includes($settings.spoilers)))
</script>

{#if showRating || media.isAdult}
  <div class='position-absolute h-22 d-flex align-items-center font-size-14 text-white font-weight-extra-bold line-height-1 gap-5 {className}'>
    {#if showRating}
      <span class='tag d-inline-flex align-items-center gap-4' data-toggle={showReviews ? 'tooltip' : undefined} data-placement={placement} data-title={showReviews ? `${anilistClient.reviews(media)} reviewers` : undefined}>
        <Star class='icon-raised' fill='currentColor' strokeWidth='0' size='1.5rem'/>{media.averageScore}%
      </span>
    {/if}
    {#if media.isAdult}
      <span class='tag d-inline-flex' role='img' aria-label='Adult Content' data-toggle='tooltip' data-placement={placement} data-title='Adult Content'><Adult size='2.2rem' strokeWidth='2'/></span>
    {/if}
  </div>
{/if}

<style>
  .tag {
    filter: var(--art-overlay-shadow);
  }
</style>
