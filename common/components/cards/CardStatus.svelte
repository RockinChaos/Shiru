<script>
  import { onMount } from 'svelte'
  import { statusColorMap } from '@/modules/anime/anime.js'
  import Helper from '@/modules/providers/helper.js'

  /** @type {{ status?: string }} */
  const { status } = $props()

  let mounted = false
  const wasMounted = () => mounted
  onMount(() => { mounted = true })
</script>

{#key status}
  {#if status}
    <div style:--statusColor={statusColorMap[status]} class='card-status position-absolute left-0' class:status-pop={wasMounted()} role='img' data-toggle='tooltip' aria-label={Helper.statusName[status]}></div>
  {/if}
{/key}

<style>
  .card-status {
    top: .2em;
    bottom: .2em;
    width: 0;
    border-left: .3rem solid var(--statusColor);
    border-radius: .2rem;
  }
  .card-status.status-pop {
    animation: status-bar-pop .35s cubic-bezier(.34, 1.56, .64, 1);
  }
  @keyframes status-bar-pop {
    from { transform: scaleY(0) }
  }
</style>
