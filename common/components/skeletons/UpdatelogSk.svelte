<script>
  import { SUPPORTS } from '@/modules/support.js'
  const { deliveryText } = $props()
</script>

<div class='px-20 px-md-40 overflow-y-auto'>
  <div class='skeleton-loader rounded w-500 h-20 mt-10 bg-skeleton'></div>
  <hr class='my-20'/>
  <div class='whats-new-ske'>
    <div class='skeleton-loader rounded w-150 h-25 bg-skeleton'></div>
    <div class='ml-10 mt-20'>
      <div class='skeleton-loader rounded w-300 h-20 bg-skeleton'></div>
      <div class='ml-20 mt-15'>
        <div class='skeleton-loader rounded w-800 h-20 bg-skeleton'></div>
      </div>
      <div class='skeleton-loader rounded w-200 h-20 mt-15 bg-skeleton'></div>
      <div class='ml-20 mt-15'>
        <div class='skeleton-loader rounded w-500 h-20 bg-skeleton'></div>
        <div class='skeleton-loader rounded w-550 h-20 mt-15 bg-skeleton'></div>
      </div>
      <div class='skeleton-loader rounded w-250 h-20 mt-15 bg-skeleton'></div>
      <div class='ml-20 mt-15'>
        <div class='skeleton-loader rounded w-600 h-20 bg-skeleton'></div>
      </div>
      <div class='skeleton-loader rounded w-300 h-20 mt-15 bg-skeleton'></div>
      <div class='ml-20 mt-15'>
        <div class='skeleton-loader rounded w-500 h-20 bg-skeleton'></div>
      </div>
      <div class='skeleton-loader rounded w-200 h-20 mt-15 bg-skeleton'></div>
      <div class='ml-20 mt-15'>
        <div class='skeleton-loader rounded w-400 h-20 bg-skeleton'></div>
      </div>
      <div class='skeleton-loader rounded w-500 h-20 mt-15 bg-skeleton'></div>
      <div class='skeleton-loader rounded w-300 h-20 mt-15 bg-skeleton'></div>
      <div class='skeleton-loader rounded w-400 h-20 mt-15 bg-skeleton'></div>
      <div class='skeleton-loader rounded w-250 h-20 mt-15 bg-skeleton' class:mb-20={!SUPPORTS.isAndroid}></div>
      <div class='mt-30 mb-20 font-italic' class:d-none={!SUPPORTS.isAndroid}>{deliveryText}</div>
    </div>
  </div>
</div>