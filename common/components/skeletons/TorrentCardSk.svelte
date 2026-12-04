<script>
  import { FileQuestion } from '@/modules/lib/icons.js'
  /** @type {{ name?: any, icon?: any }} */
  const { name = null, icon = null } = $props()
</script>

<div class='card bg-dark p-15 d-flex mx-0 overflow-hidden mb-10 mt-0 rounded-3'>
  <div class='d-flex pl-10 flex-column justify-content-between w-full h-100' style='min-width: 0'>
    <div class='d-flex w-full'>
      <div class='skeleton-loader h-25 w-250 max-w-full rounded bg-skeleton'></div>
      <div class='d-flex ml-auto' data-toggle='tooltip' data-title={name || undefined}>
        {#if icon && icon !== 'none'}
          <img class='size-25' src={(!icon.startsWith('http') ? 'data:image/png;base64,' : '') + icon} alt={name}>
        {:else if icon === 'none'}
          <FileQuestion size='2.5rem' />
        {/if}
      </div>
    </div>
    <div class='skeleton-loader h-10 w-150 max-w-full rounded bg-skeleton'></div>
    <div class='metadata-container d-flex flex-row w-full'>
      <div class='skeleton-loader h-10 w-300 max-w-full rounded bg-skeleton'></div>
      <div class='skeleton-loader h-10 w-150 max-w-full rounded bg-skeleton ml-auto secondary-metadata'></div>
      </div>
  </div>
</div>

<style>
  /* Behavior for narrow screens (mobile) */
  @media (max-width: 35rem) {
    .metadata-container {
      flex-direction: column  !important;
    }
    .secondary-metadata {
      margin-left: 0 !important;
      margin-top: 1rem;
      justify-content: flex-start !important;
    }
  }
</style>
