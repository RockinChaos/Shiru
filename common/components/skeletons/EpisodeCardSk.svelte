<script>
  /** @type {{ section?: boolean }} */
  const { section = false } = $props()
</script>

<div class='d-flex p-20 pb-10 position-relative wrapper content-visibility-auto' class:mb-100={section}>
  <div class='item load-in d-flex flex-column h-full'>
    <div class='image h-200 w-full rounded skeleton-loader bg-skeleton'></div>
    <div class='row pt-20'>
      <div class='col-7 d-flex flex-column'>
        <div class='h-15 skeleton-loader w-220 bg-skeleton mb-8 rounded'></div>
        <div class='h-10 skeleton-loader w-180 bg-skeleton rounded'></div>
      </div>
      <div class='col-5 d-flex flex-column align-items-end'>
        <div class='h-15 skeleton-loader w-100 bg-skeleton mb-8 rounded'></div>
        <div class='h-10 skeleton-loader w-50 bg-skeleton rounded'></div>
      </div>
    </div>
  </div>
</div>

<style>
  .item {
    width: 36rem;
    max-width: 100%;
    margin: 0 auto;
  }
  .wrapper {
    height: 28.7rem;
    contain-intrinsic-height: 28.7rem;
  }
</style>
