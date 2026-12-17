<script>
  /** @type {{ section?: boolean }} */
  const { section = false } = $props()
</script>

<div class='d-flex p-20 pb-10 position-relative wrapper content-visibility-auto' class:mb-100={section}>
  <div class='w-360 max-w-full mx-auto load-in d-flex flex-column h-full'>
    <div class='image h-200 w-full card-img skeleton-loader bg-skeleton'></div>
    <div class='pt-11'>
      <div class='sk-meta pb-4 d-flex align-items-center justify-content-between'>
        <div class='sk-label h-11 skeleton-loader bg-skeleton rounded'></div>
        <div class='w-70 h-10 skeleton-loader bg-skeleton rounded'></div>
      </div>
      <div class='sk-series d-flex align-items-center'>
        <div class='sk-title w-220 h-13 skeleton-loader bg-skeleton rounded'></div>
      </div>
    </div>
  </div>
</div>

<style>
  .wrapper {
    height: 28.7rem;
    contain-intrinsic-height: 28.7rem;
  }
  .sk-meta {
    height: calc(1.35rem * 1.5 + .4rem);
  }
  .sk-label {
    width: 11rem;
  }
  .sk-series {
    height: calc(1.5rem * 1.25);
  }
  .sk-title {
    max-width: 70%;
  }
</style>
