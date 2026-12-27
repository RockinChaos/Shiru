<script>
  import { untrack } from 'svelte'

  /** @type {{
   *   images?: (string|undefined)[],
   *   hidden?: boolean,
   *   style?: string|null,
   *   color?: string|null,
   *   title?: string,
   *   class?: string
   * }} */
  const {
    images = [],
    hidden = false,
    style = null,
    color = null,
    title = '',
    class: className
  } = $props()

  let index = $state(0)
  let resolvedImages = $state([])
  let failed = $state(false)
  let loading = $state(false)
  async function loadNextImage(index, filteredImages) {
    let image = filteredImages[index]
    loading = true
    try {
      if (typeof image === 'function') image = image()
      if (image && typeof image.then === 'function') image = await image
      if (Array.isArray(image)) {
        filteredImages.splice(index, 1, ...image.filter(Boolean))
        image = filteredImages[index]
      }
    } catch { image = `${index}_404.jpg` }
    if (typeof image === 'string' && image.includes('/cover/') && image.endsWith('/default.jpg')) image = 'no_image_cover.jpg'
    resolvedImages[index] = image
    loading = false
  }
  let candidates = []
  function handleError() {
    if (loading) return
    if (index < candidates.filter(Boolean).length - 1) index += 1
    else failed = true
  }
  function validate(event) {
    const image = event.target
    if (/ytimg\.com|youtube\.com|youtube-nocookie\.com|youtu\.be/i.test(image.currentSrc || image.src) && image.naturalWidth === 120 && image.naturalHeight === 90) handleError()
  }
  let stableImages = []
  const sourceImages = $derived.by(() => {
    if (images.length !== stableImages.length || images.some((image, position) => image !== stableImages[position])) stableImages = images
    return stableImages
  })
  $effect(() => {
    if (sourceImages) { index = 0; resolvedImages = []; failed = false; }
  })
  const filteredImages = $derived(sourceImages.filter(Boolean))
  $effect(() => {
    const position = index
    candidates = filteredImages
    untrack(() => loadNextImage(position, candidates))
  })
</script>
<img
    class={(className ? className.split(' ').filter(_class => (_class !== 'cover-rotated' && _class !== 'cover-rotated-380' && _class !== 'cover-rotated-400') || !resolvedImages[index]?.includes('404')).join(' ') : '') + (color ? ' cover-color' : '')}
    style={(color ? `--color: ${color};` : '') + (style ? `${style}` : '')}
    class:d-none={hidden || failed}
    onerror={handleError}
    onload={validate}
    alt={title || 'preview'}
    draggable='false'
    loading='lazy'
    referrerpolicy='no-referrer'
    src={(!hidden && !failed) ? (loading ? 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' : resolvedImages[index] || `${index}_404.jpg`) : ''}
/>