<script>
  import { Heart } from '@/modules/lib/icons.js'
  import { alToken } from '@/modules/settings.js'
  import { mediaCache } from '@/modules/cache.js'
  import { anilistClient } from '@/modules/providers/anilist/anilist.js'
  import { click } from '@/modules/lib/click.js'

  /** @type {{ media: import('@/modules/providers/anilist/al.d.ts').Media, class?: string }} */
  const { media, class: className = '' } = $props()
  const favourite = $derived(!!($mediaCache[media?.id]?.isFavourite ?? media?.isFavourite))

  function toggleFavourite() {
    anilistClient.favourite({ id: media.id, isFavourite: !favourite }, media)
  }

  function animateChange(node, [id, favourite]) {
    return {
      update([nextId, nextFavourite]) {
        if (nextId === id && nextFavourite !== favourite) (nextFavourite ? playBurst : playHeartbreak)(node)
        id = nextId
        favourite = nextFavourite
      }
    }
  }

  function createLayer(left, top, width = 0, height = 0) {
    const layer = document.createElement('div')
    layer.style.cssText = `position: fixed; left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px; pointer-events: none; z-index: 1000;`
    document.body.appendChild(layer)
    return layer
  }

  function addShape(layer, css, markup) {
    const element = document.createElement('div')
    element.style.cssText = `position: absolute; ${css}`
    element.innerHTML = `<svg viewBox='0 0 24 24' width='100%' height='100%' stroke-linecap='round' stroke-linejoin='round'>${markup}</svg>`
    layer.appendChild(element)
    return element
  }

  function playHeartbreak(node) {
    const heart = node.querySelector('svg')
    const { left, top, width, height } = heart.getBoundingClientRect()
    const layer = createLayer(left, top, width, height)
    const color = getComputedStyle(node).getPropertyValue('--tertiary-color')
    const unit = width / 16
    const duration = 720

    const halves = [[-1, 'polygon(0 0, 50% 0, 42% 35%, 58% 55%, 46% 100%, 0 100%)'], [1, 'polygon(50% 0, 100% 0, 100% 100%, 46% 100%, 58% 55%, 42% 35%)']]
    for (const [side, clip] of halves) {
      addShape(layer, `inset: 0; clip-path: ${clip};`, `<g fill='${color}' stroke='${color}' stroke-width='2'>${heart.innerHTML}</g>`).animate([
        { transform: 'none', opacity: 1, filter: 'grayscale(0) brightness(1)' },
        { transform: 'none', opacity: 1, filter: 'grayscale(0) brightness(1)', offset: .29 },
        { transform: 'scale(1.1)', offset: .38 },
        { transform: `translate(${side * 1.5 * unit}px, 0) rotate(${side * 4}deg) scale(1.05)`, filter: 'grayscale(1) brightness(.8)', offset: .5 },
        { transform: `translate(${side * 6 * unit}px, ${16 * unit}px) rotate(${side * 28}deg) scale(.9)`, opacity: 0, filter: 'grayscale(1) brightness(.8)' }
      ], { duration, easing: 'cubic-bezier(.4, 0, .6, 1)', fill: 'both' }).onfinish = () => layer.remove()
    }
    const crack = addShape(layer, 'inset: 0;', `<path d='M12 5L10.2 10.5L13.6 13L11.4 20' fill='none' style='stroke: var(--dark-color)' stroke-width='1.6' pathLength='1' stroke-dasharray='1'/>`)
    crack.querySelector('path').animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 125, easing: 'ease-out', fill: 'both' })
    crack.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 30, delay: 240, fill: 'both' })

    node.animate([
      { transform: 'scale(0)', opacity: 0 },
      { transform: 'scale(0)', opacity: 0, offset: .72 },
      { transform: 'scale(1.1)', opacity: 1, offset: .92 },
      { transform: 'scale(1)', opacity: 1 }
    ], { duration, easing: 'ease-out' })
  }

  function playBurst(node) {
    const path = node.querySelector('svg').innerHTML
    const color = getComputedStyle(node).getPropertyValue('--tertiary-color')
    const { left, top, width, height } = node.getBoundingClientRect()
    node.animate([
      { transform: 'scale(1)' },
      { transform: 'scale(.6)', offset: .2 },
      { transform: 'scale(1.25)', offset: .55 },
      { transform: 'scale(.95)', offset: .8 },
      { transform: 'scale(1)' }
    ], { duration: 500, easing: 'ease-out' })

    const layer = createLayer(left + width / 2, top + height / 2)
    for (let i = 0; i < 6; i++) {
      const size = 1 + Math.random() * .6
      const x = (i - 2.5) * 1.1 + (Math.random() - .5)
      const rise = 5.5 + Math.random() * 3
      const sway = (Math.random() - .5) * 1.8
      addShape(layer, `left: ${-size / 2}rem; top: ${-size / 2}rem; width: ${size}rem; height: ${size}rem;`, `<g fill='${i % 3 === 2 ? 'white' : color}'>${path}</g>`).animate([
        { transform: 'translate(0, 0) scale(0)', opacity: 1 },
        { transform: `translate(${x * .4}rem, ${-rise * .3}rem) scale(1)`, opacity: 1, offset: .25 },
        { transform: `translate(${x * .8 + sway}rem, ${-rise * .7}rem) scale(.85)`, opacity: .9, offset: .65 },
        { transform: `translate(${x}rem, ${-rise}rem) scale(.5)`, opacity: 0 }
      ], { duration: 900 + Math.random() * 200, delay: Math.random() * 150, easing: 'ease-out', fill: 'both' })
    }
    setTimeout(() => layer.remove(), 1300).unref?.()
  }
</script>

{#if alToken}
  <button type='button' class='btn btn-square flex-shrink-0 d-flex align-items-center justify-content-center shadow-none border-0 {className}' data-toggle='tooltip' data-placement='top' data-title={favourite ? 'Unfavourite' : 'Favourite'} use:click={toggleFavourite}>
    <div class='d-flex align-items-center justify-content-center' use:animateChange={[media?.id, favourite]}>
      <Heart color={favourite ? 'var(--tertiary-color)' : 'currentColor'} fill={favourite ? 'var(--tertiary-color)' : 'transparent'} size='1.7rem'/>
    </div>
  </button>
{/if}
