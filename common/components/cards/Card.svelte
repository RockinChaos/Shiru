<script module>
  import { flushSync, tick } from 'svelte'

  // Cards mount a few at a time and show skeletons until then, so a full page never blocks.
  const mountQueue = []
  let mountFrame = 0
  const settled = []
  function drainMounts() {
    mountFrame = 0
    const deadline = performance.now() + 24
    try {
      while (mountQueue.length && performance.now() < deadline) flushSync(mountQueue.shift())
    } finally {
      if (mountQueue.length) mountFrame = requestAnimationFrame(drainMounts)
      else settled.splice(0).forEach(resolve => resolve())
    }
  }
  function queueMount(mount) {
    mountQueue.push(mount)
    mountFrame ||= requestAnimationFrame(drainMounts)
  }

  /** Resolves once every queued card is mounted. Skeletons off screen have no height, so wait for this before measuring. */
  export async function cardsMounted() {
    await tick()
    if (mountQueue.length) await new Promise(resolve => settled.push(resolve))
  }
</script>

<script>
  import SmallCardSk from '@/components/skeletons/SmallCardSk.svelte'
  import SmallCard from '@/components/cards/SmallCard.svelte'
  import EpisodeCardSk from '@/components/skeletons/EpisodeCardSk.svelte'
  import FullCard from '@/components/cards/FullCard.svelte'
  import EpisodeCard from '@/components/cards/EpisodeCard.svelte'
  import FullCardSk from '@/components/skeletons/FullCardSk.svelte'
  import { settings } from '@/modules/settings.js'
  import { untrack } from 'svelte'

  /** @type {{ card: any, variables?: any, moved?: ((key: string) => boolean) | null }} */
  const { card, variables = null, moved = null } = $props()
  const type = $derived(card.type || $settings.cards)
  const dataPromise = $derived(card.data)

  let shown = $state(null)
  let loading = $state(false)
  function present(data) {
    const key = `${data?.media?.id ?? data?.id}:${data?.episode ?? ''}:${data?.hash ?? data?.link ?? ''}`
    const previous = untrack(() => shown)
    if (previous?.key === key) return { ...previous, data }
    return { data, key, animation: !previous ? 'enter' : moved?.(key) ? 'none' : 'update' }
  }
  $effect(() => {
    const promise = dataPromise
    let stale = false
    loading = true
    Promise.resolve(promise).then(data => {
      if (stale) return
      const show = () => {
        if (stale) return
        shown = data ? present(data) : null
        loading = false
      }
      if (untrack(() => shown)) show()
      else queueMount(show)
    }, () => {
      if (stale) return
      shown = null
      loading = false
    })
    return () => { stale = true }
  })
</script>

{#if shown}
  {#key shown.key}
    {#if type === 'episode'}
      <EpisodeCard data={shown.data} animation={shown.animation} cardKey={shown.key} section={variables?.section} />
    {:else if type === 'full'}
      <FullCard data={shown.data} animation={shown.animation} cardKey={shown.key} {variables} />
    {:else} <!-- type === 'small'  -->
      <SmallCard data={shown.data} animation={shown.animation} cardKey={shown.key} {variables} />
    {/if}
  {/key}
{:else if loading}
  {#if type === 'episode'}
    <EpisodeCardSk section={variables?.section} />
  {:else if type === 'full'}
    <FullCardSk />
  {:else}
    <SmallCardSk {variables} />
  {/if}
{/if}
