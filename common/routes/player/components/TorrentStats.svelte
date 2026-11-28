<script>
  import { Users, ArrowDown, ArrowUp } from '@/modules/lib/icons.js'
  import { fastPrettyBytes } from '@/modules/util.js'
  import { currentStats } from '@/modules/torrent.js'

  /** @type {{ visible?: boolean }} */
  const { visible = true } = $props()

  const torrent = $state({})

  /**
   * Updates the displayed peer count and transfer speeds.
   * @param {{numPeers?: number, uploadSpeed?: number, downloadSpeed?: number}} detail
   * @returns {void}
   */
  function updateStats (detail) {
    torrent.peers = detail.numPeers || 0
    torrent.up = detail.uploadSpeed || 0
    torrent.down = detail.downloadSpeed || 0
  }
  $effect(() => updateStats($currentStats))
</script>

{#if visible}
  <span class='icon'><Users class='pt-5 block-scale-30' strokeWidth={3} /> </span>
  <span class='stats font-scale-24'>{torrent.peers || 0}</span>
  <span class='icon'><ArrowDown class='block-scale-30' /></span>
  <span class='stats font-scale-24'>{fastPrettyBytes(torrent.down)}/s</span>
  <span class='icon'><ArrowUp class='block-scale-30' /></span>
  <span class='stats font-scale-24'>{fastPrettyBytes(torrent.up)}/s</span>
{/if}

<style>
  .stats {
    font-size: 2.3rem;
    padding-top: 1.5rem;
    white-space: nowrap;
    font-weight: 600;
    font-family: Roboto, Arial, Helvetica, sans-serif;
  }

  .icon {
    font-size: 2.8rem;
    padding: 1.5rem;
    display: flex;
  }
</style>
