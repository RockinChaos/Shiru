<script>
  /** @type {{ variables?: any }} */
  const { variables = null } = $props()
</script>
<div class='d-flex px-md-20 px-sm-10 px-5 py-20 p-15 wrapper content-visibility-auto'>
  <div class='item w-full load-in d-flex flex-column small-card'>
    {#if variables?.scheduleList}
      <div class='d-flex flex-column align-items-center w-full pb-13'>
        <div class='skeleton-loader rounded bg-skeleton h-15 w-100 mt-5'></div>
        <div class='skeleton-loader rounded bg-skeleton h-15 w-100 mt-5'></div>
      </div>
    {/if}
    <div class='mb-11'>
      <div class='d-inline-block cover-ratio w-full h-full card-img skeleton-loader bg-skeleton'></div>
    </div>
    <div class='title-line skeleton-loader rounded bg-skeleton w-full'></div>
    <div class='title-line skeleton-loader rounded bg-skeleton short'></div>
    <div class='details d-flex justify-content-between mt-auto'>
      <div class='detail h-13 skeleton-loader rounded bg-skeleton'></div>
      <div class='detail h-13 skeleton-loader rounded bg-skeleton narrow'></div>
    </div>
  </div>
</div>

<style>
  .title-line {
    height: 1.2rem;
    margin-top: .34rem;
  }
  .title-line + .title-line {
    margin-top: .68rem;
  }
  .short {
    width: 60%;
  }
  .details {
    padding-top: .84rem;
  }
  .detail {
    width: 7.5rem;
  }
  .narrow {
    width: 6rem;
  }
</style>
