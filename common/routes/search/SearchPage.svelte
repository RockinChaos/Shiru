<script>
  import AarDiscovery from '@/routes/search/components/AarDiscovery.svelte'
  import { handleAnime } from '@/modules/anime/anime.js'
  import SearchBar, { searchCleanup } from '@/routes/search/components/SearchBar.svelte'
  import { debounce, resizeObserver, mutationObserver } from '@/modules/util.js'
  import Card, { cardsMounted } from '@/components/cards/Card.svelte'
  import SectionsManager from '@/modules/sections.js'
  import { hasNextPage } from '@/modules/navigation.js'
  import { status } from '@/modules/networking.js'
  import { onDestroy, onMount } from 'svelte'
  import { writable } from 'simple-store-svelte'
  import ErrorCard from '@/components/cards/ErrorCard.svelte'
  import { settings } from '@/modules/settings.js'

  /** @type {{
   *   key: any,
   *   search: import('simple-store-svelte').Writable
   * }} */
  const {
    key, // Reactive key, changing this triggers a fresh search
    search // Search state including filters, load function, and flags
  } = $props()

  /** @type {number} Current page index for pagination */
  let page = 0
  /** @type {boolean} Whether scroll-triggered loading is allowed */
  let canScroll = true
  /** @type {HTMLElement} The scrollable container element */
  let container = $state(null)
  /** @type {HTMLElement} The key container element */
  let keyContainer = $state(null)
  /** @type {boolean} Skips the initial resize observer fire */
  let initialResize = true
  /** @type {import('simple-store-svelte').Writable<Array>} List of loaded card data items */
  const items = writable([])
  const gridType = $derived($items[0]?.type || $settings.cards)
  let pageError = $state(null)
  /** @type {number} Distance from bottom (px) at which the next page load is triggered */
  const scrollThreshold = 500

  /** Recalculates and applies first-in-row / last-in-row classes to all loaded cards */
  function updateRowMarkers() {
    if (!container || !keyContainer) return
    const cards = [...container.querySelectorAll('.small-card, .large-card, .episode-card')]
    const containerRect = container.getBoundingClientRect()
    const isGrid = getComputedStyle(keyContainer).display === 'grid'
    const cardPositions = cards.map(card => ({ card, top: card.getBoundingClientRect().top - containerRect.top + container.scrollTop }))
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const firstInRow = new Set()
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const lastInRow = new Set()
    let currentRow = []
    let prevTop = null
    cardPositions.forEach(({ card, top }, index) => {
      if (prevTop !== null && !sameRow(top, prevTop) && currentRow.length > 0) {
        lastInRow.add(currentRow[currentRow.length - 1])
        currentRow = []
      }
      if (prevTop === null || !sameRow(top, prevTop)) {
        firstInRow.add(card)
        currentRow.push(card)
      } else currentRow.push(card)
      prevTop = top
      if (index === cardPositions.length - 1 && currentRow.length > 0 && !(isGrid && currentRow.length === 1)) lastInRow.add(currentRow[currentRow.length - 1])
    })
    cards.forEach(card => {
      card.classList.toggle('first-in-row', firstInRow.has(card))
      card.classList.toggle('last-in-row', lastInRow.has(card))
    })
  }
  /**
   * @param {number} a First vertical position
   * @param {number} b Second vertical position
   * @returns {boolean} Whether the two positions are within 25px of each other (same row)
   */
  const sameRow = (a, b) => Math.abs(a - b) < 25
  /** Debounced updateRowMarkers for mutation observer (short delay) */
  const updateRows = debounce(updateRowMarkers, 5)
  /** Debounced updateRowMarkers for resize observer (long delay) */
  const resizeRows = debounce(updateRowMarkers, 150)

  /**
   * Loads the next page of results and appends them to items.
   * @returns {Promise<void>} Resolves when the page succeeds or its error is displayed.
   */
  async function loadSearchData() {
    if (!$hasNextPage) return
    const cachedKey = $key
    const load = $search.load || SectionsManager.createFallbackLoad()
    try {
      const nextData = load(++page, undefined, searchCleanup($search))
      if (!nextData?.length) {
        $hasNextPage = false
        return
      }
      $items = [...$items, ...nextData]
      await nextData.at(-1).data
    } catch (error) {
      if (cachedKey !== $key) return
      $hasNextPage = false
      pageError = { errors: [{ message: String(error?.message || error) }] }
    }
  }
  /**
   * Determines if more pages should be loaded based on scroll position and search key
   * @param {HTMLElement} scrollContainer The scrollable container element
   * @param {any} cachedKey The search key at the time of the last load
   * @returns {boolean} Whether more pages should be loaded
   */
  const shouldLoadMore = (scrollContainer, cachedKey) => $hasNextPage && scrollContainer && cachedKey === $key && scrollContainer.scrollTop + scrollContainer.clientHeight > scrollContainer.scrollHeight - scrollThreshold
  /** Debounced handler for search input, triggers a fresh load by resetting the key */
  const update = debounce((event) => {
    if (!event.target.classList.contains('no-bubbles')) {
      $key = {}
    }
  }, 500)

  /**
   * Resets state and loads pages until the viewport is full.
   * @param {any} _key Current search key, used to bail out if search changes mid-load
   */
  async function fillViewport(_key) {
    if (!container) return
    const cachedKey = $key
    page = 0
    $items = []
    canScroll = false
    hasNextPage.value = true
    try {
      await loadSearchData()
      await cardsMounted()
      while (shouldLoadMore(container, cachedKey)) {
        await loadSearchData()
        await cardsMounted()
      }
    } finally {
      if (cachedKey === $key) canScroll = true
    }
  }
  /** Debounced fillViewport, collapses duplicate calls from the reactive statement and onMount */
  const loadTillFull = debounce(fillViewport)

  /**
   * Scroll event handler to loads more pages when the user nears the bottom.
   * @param {any} _container Scroll event or container element
   */
  async function handleScroll(_container) {
    const cachedKey = $key
    const scrollContainer = _container?.currentTarget || _container
    if (scrollContainer && canScroll && $hasNextPage && scrollContainer.scrollTop + scrollContainer.clientHeight > scrollContainer.scrollHeight - scrollThreshold) {
      canScroll = false
      try {
        await loadSearchData()
        await cardsMounted()
        while (shouldLoadMore(scrollContainer, cachedKey)) {
          await loadSearchData()
          await cardsMounted()
        }
      } finally {
        if (cachedKey === $key) canScroll = true
      }
    }
  }

  /** Debounced row marker update on container resize, skipping the initial observer fire. */
  const trackResize = resizeObserver(() => {
    if (initialResize) initialResize = false
    else resizeRows()
  })

  /** Updates row markers whenever card elements are added to the container. */
  const trackMutations = mutationObserver((mutations) => {
    if (mutations.some(mutation => [...mutation.addedNodes].some(node => node.classList?.contains('small-card') || node.classList?.contains('large-card') || node.classList?.contains('episode-card')))) updateRows()
  }, { subtree: true, childList: true })

  /** Triggers initial load */
  onMount(() => loadTillFull($key))

  /** Resets search state if search was file-edit mode */
  onDestroy(() => {
    if ($search.disableSearch) $search = { format: [], format_not: [], status: [], status_not: [] }
  })
  $effect(() => {
    if ($key) {
      $items = []
      pageError = null
    }
  })
  $effect(() => loadTillFull($key))
</script>

<div bind:this={container} class='bg-dark h-full w-full overflow-y-scroll d-flex flex-wrap flex-row root overflow-x-hidden justify-content-center align-content-start' class:search-safe-area={!$search.fileEdit && $status === 'online'} class:bg-dark-dim={$search.fileEdit} use:trackResize use:trackMutations onscroll={handleScroll}>
  <SearchBar bind:search={$search} oninput={update} />
  {#if !$search.fileEdit}<AarDiscovery onselect={id => handleAnime({ id })} />{/if}
  <div bind:this={keyContainer} class='w-full d-grid d-md-flex flex-wrap flex-row px-20 px-md-40 justify-content-center align-content-start pt-10' class:small-grid={gridType === 'small'} class:full-grid={gridType === 'full'}>
    {#key $key}
      {#each $items as card, cardIndex (cardIndex)}
        <Card {card} variables={{...$search}} />
      {/each}
      {#if pageError || $items?.length}
        <ErrorCard promise={pageError || $items[0].data} />
      {/if}
    {/key}
  </div>
</div>

<style>
  .search-safe-area {
    height: calc(100% - var(--safe-area-top)) !important;
    margin-top: var(--safe-area-top) !important;
  }
  .d-grid.small-grid {
    grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)) !important;
  }
  .d-grid.full-grid :global(.full-card) {
    width: min(52rem, 95vw) !important;
  }
  .d-grid.full-grid {
    grid-template-columns: repeat(auto-fill, minmax(min(52rem, 95vw), 1fr)) !important;
  }
  .d-grid {
    grid-template-columns: repeat(auto-fill, minmax(36rem, 1fr));
  }
  .d-grid :global(.small-card-ct:has(.first-in-row) .absolute-container) {
    left: -50% !important;
  }
  .d-grid :global(.small-card-ct:has(.last-in-row) .absolute-container) {
    right: -50% !important;
  }
  @media (min-width: 769px) {
    .d-grid :global(.item.small-card) {
      width: 19rem !important;
    }
  }
  @media (max-width: 768px) {
    .d-grid :global(.small-card-ct) {
      container-type: inline-size;
    }
    .d-grid :global(.small-card-ct .absolute-container) {
      width: min(35rem, 175cqi) !important;
    }
  }
</style>
