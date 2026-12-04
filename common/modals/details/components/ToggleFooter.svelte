<script>
  import { click } from '@/modules/lib/click.js'
  import { ChevronUp, ChevronDown } from '@/modules/lib/icons.js'
  /** @type {{ size?: number, rowSize?: number, showMore?: boolean, toggleList: any }} */
  const {
    size = 0,
    rowSize = 4,
    showMore = false,
    toggleList
  } = $props()
  const ExpandIcon = $derived(showMore ? ChevronUp : ChevronDown)
</script>

{#if size > rowSize}
  <div class='d-flex justify-content-center mb-30'>
    <hr class='w-full' />
    <button type='button' class='btn btn-square h-40 w-40 rounded-circle border border-light bg-dark-light position-absolute d-flex align-items-center justify-content-center cursor-pointer' data-toggle='tooltip' aria-label={showMore ? 'Show Less' : 'Show More'}  use:click={toggleList}>
      <ExpandIcon size='2.2rem' style='margin-right: .05rem' strokeWidth='3' />
    </button>
  </div>
{/if}

<style>
  .btn {
    margin-top: -1rem;
  }
</style>