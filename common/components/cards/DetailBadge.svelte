<script>
  /** @type {{ icon: any, children: import('svelte').Snippet }} */
  const { icon: Icon, children } = $props()
</script>

<span class='badge d-inline-flex align-items-center text-nowrap'>
  <Icon class='detail-icon' size='1.15em'/>
  {@render children()}
</span>
