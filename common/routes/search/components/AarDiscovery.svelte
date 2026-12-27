<script>
  import { onDestroy } from 'svelte'
  import { AarClient } from '@/modules/providers/aar.js'

  const { onselect } = $props()
  let apiKey = $state('')
  let mode = $state('search')
  let query = $state('')
  let seeds = $state('')
  let results = $state([])
  let busy = $state(false)
  let error = $state('')
  let searched = $state(false)
  let controller
  let client
  let clientKey = ''

  function cancel() {
    controller?.abort()
    controller = null
    busy = false
  }

  function reset() {
    cancel()
    results = []
    error = ''
    searched = false
  }

  function forgetKey() {
    reset()
    apiKey = ''
    client = null
    clientKey = ''
  }

  async function run() {
    if (busy) return
    if (!client || clientKey !== apiKey.trim()) {
      clientKey = apiKey.trim()
      client = new AarClient(clientKey)
    }
    const active = new AbortController()
    controller = active
    results = []
    error = ''
    searched = true
    busy = true
    try {
      const items = mode === 'search'
        ? await client.search(query, active.signal)
        : await client.recommend(seeds.split(',').map(seed => seed.trim()), active.signal)
      if (controller === active) results = items
    } catch (cause) {
      if (controller === active) error = cause?.message || 'Could not load AAR results.'
    } finally {
      if (controller === active) {
        controller = null
        busy = false
      }
    }
  }

  async function select(id) {
    try {
      await onselect(id)
    } catch {
      error = 'Could not open this anime in Shiru. Please try again.'
    }
  }

  function similar(workId) {
    reset()
    mode = 'recommend'
    seeds = workId
    run()
  }

  onDestroy(cancel)
</script>

<details ontoggle={event => { if (!event.currentTarget.open) cancel() }} class='aar-discovery w-full px-20 px-md-40 pb-10'>
  <summary class='cursor-pointer'>Discover anime with AAR</summary>
  <p>
    Search by story or mood, or find anime similar to titles you choose. Requests go to AAR only after submission.
    Your key stays in memory while this search page is open.
    <a href='https://aarecords.tech/signup' target='_blank' rel='noopener noreferrer'>Register for a free API key</a>
    (daily quotas apply).
    <a href='https://aarecords.tech/pricing' target='_blank' rel='noopener noreferrer'>Quotas</a>
    · <a href='https://aarecords.tech/privacy' target='_blank' rel='noopener noreferrer'>Privacy</a>
  </p>
  <form onsubmit={event => { event.preventDefault(); run() }} class='d-flex flex-column gap-10'>
    <label>AAR API key
      <input type='password' bind:value={apiKey} oninput={reset} autocomplete='off' spellcheck={false} required />
    </label>
    <label>Discovery mode
      <select bind:value={mode} onchange={reset} disabled={busy}>
        <option value='search'>Search by meaning</option>
        <option value='recommend'>Recommendations</option>
      </select>
    </label>
    {#if mode === 'search'}
      <label>Describe the story, themes, or mood
        <textarea bind:value={query} rows='3' maxlength='2000' required disabled={busy}></textarea>
      </label>
    {:else}
      <label>One to five titles or IDs, separated by commas
        <input bind:value={seeds} placeholder='Steins;Gate, al:1' required disabled={busy} />
      </label>
    {/if}
    <div class='d-flex flex-wrap gap-10'>
      <button type='submit' disabled={busy || !apiKey.trim()}>{busy ? 'Loading…' : mode === 'search' ? 'Search by meaning' : 'Find recommendations'}</button>
      {#if busy}<button type='button' onclick={cancel}>Cancel</button>{/if}
      {#if apiKey}<button type='button' onclick={forgetKey}>Forget key</button>{/if}
    </div>
  </form>
  {#if error}<p role='alert'>{error}</p>{/if}
  {#if searched && !busy && !error && !results.length}<p role='status'>No matching anime found.</p>{/if}
  {#if results.length}
    <ul aria-label='AAR results'>
      {#each results as result (result.id)}
        <li>
          <button type='button' onclick={() => select(result.id)}>{result.title}{result.year ? ` (${result.year})` : ''}</button>
          <button type='button' disabled={busy} onclick={() => similar(result.workId)}>Similar</button>
        </li>
      {/each}
    </ul>
  {/if}
</details>

<style>
  .aar-discovery { box-sizing: border-box; overflow-wrap: anywhere; }
  label { display: flex; flex-direction: column; gap: .5rem; }
  input, select, textarea { box-sizing: border-box; max-width: 100%; width: 100%; }
  li { display: flex; flex-wrap: wrap; gap: .5rem; margin-block: .5rem; }
</style>
