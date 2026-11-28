<script>
  import SmallCardSk from '@/components/skeletons/SmallCardSk.svelte'
  import SmallCard from '@/components/cards/SmallCard.svelte'
  import EpisodeCardSk from '@/components/skeletons/EpisodeCardSk.svelte'
  import FullCard from '@/components/cards/FullCard.svelte'
  import EpisodeCard from '@/components/cards/EpisodeCard.svelte'
  import FullCardSk from '@/components/skeletons/FullCardSk.svelte'
  import { settings } from '@/modules/settings.js'

  /** @type {{ card: any, variables?: any }} */
  const { card, variables = null } = $props()
  const type = $derived(card.type || $settings.cards)
  const dataPromise = $derived(card.data)
</script>

{#key dataPromise}
  {#await dataPromise}
    {#if type === 'episode'}
      <EpisodeCardSk section={variables?.section} />
    {:else if type === 'full'}
      <FullCardSk />
    {:else}
      <SmallCardSk {variables} />
    {/if}
  {:then data}
    {#if data}
      {#if type === 'episode'}
        <EpisodeCard {data} section={variables?.section} />
      {:else if type === 'full'}
        <FullCard {data} {variables} />
      {:else} <!-- type === 'small'  -->
        <SmallCard {data} {variables} />
      {/if}
    {/if}
  {:catch}
    <!-- The section's ErrorCard displays the request failure. -->
  {/await}
{/key}
