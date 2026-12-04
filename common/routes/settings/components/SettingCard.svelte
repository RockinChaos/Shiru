<script>
  /** @type {{
   *   title?: string,
   *   description?: string,
   *   children?: import('svelte').Snippet
   * } & { [key: string]: any }} */
  const { title = '', description = '', children, ...rest } = $props()
</script>
<div class='bg-dark-light rounded px-20 py-10 d-flex flex-column flex-md-row align-items-md-center justify-content-between mb-15 max-w-1200 w-full {rest.class}'>
  <div class='mr-md-80 mb-5 mb-md-0'>
    <div class='font-size-16 font-weight-semi-bold select-text'>
      {title}
    </div>
    <div class='text-muted text-pre-wrap select-text'>
      {description}
    </div>
  </div>
  {@render children?.()}
</div>