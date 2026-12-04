<script>
  /** @type {{ variables?: any }} */
  const { variables = null } = $props()
</script>
<div class='d-flex px-md-20 px-sm-10 px-5 py-20 p-15 wrapper content-visibility-auto'>
  <div class='item load-in d-flex flex-column h-full small-card'>
    {#if variables?.scheduleList}
      <div class='d-flex flex-column align-items-center w-full pb-13'>
        <div class='skeleton-loader rounded bg-skeleton h-15 w-100 mt-5'></div>
        <div class='skeleton-loader rounded bg-skeleton h-15 w-100 mt-5'></div>
      </div>
    {/if}
    <div class='img w-full rounded skeleton-loader bg-skeleton'></div>
    <div class='skeleton-loader rounded bg-skeleton h-10 w-150 mt-15'></div>
    <div class='skeleton-loader rounded bg-skeleton h-10 w-100 mt-15'></div>
  </div>
</div>

<style>
  .img {
    width: 100%;
    aspect-ratio: 230/331;
  }
  .item {
    width: 100%;
    aspect-ratio: 152/296;
  }
</style>
