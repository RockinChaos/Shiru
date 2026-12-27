import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { AarClient } from '../common/modules/providers/aar.js'

const anime = { title: 'Test anime', type: 'anime', work_id: 'v2:main:1', anilist_id: 1, release_year: 2023 }
function make(data, status = 200) {
  const calls = []
  const client = new AarClient('test-only-key', async (url, options) => {
    calls.push({ url, options })
    return { ok: status === 200, status, json: async () => data }
  })
  return { client, calls }
}

test('construction makes no calls', () => {
  assert.equal(make({}).calls.length, 0)
})
test('search uses a fixed origin, auth header, anime scope and SFW catalog', async () => {
  const { client, calls } = make({ results: [anime] })
  const rows = await client.search('  quiet journey  ')
  assert.equal(rows[0].id, 1)
  const { url, options } = calls[0]
  assert.equal(url, 'https://api.aarecords.tech/v2/search')
  assert.equal(options.headers['x-api-key'], 'test-only-key')
  assert.ok(!url.includes('test-only-key'))
  assert.equal(options.credentials, 'omit')
  assert.equal(options.redirect, 'error')
  const body = JSON.parse(options.body)
  assert.equal(body.question, 'quiet journey')
  assert.equal(body.catalog, 'all_sfw')
  assert.deepEqual(body.scope, { types: ['anime'], adult: false })
  assert.deepEqual(body.required_ids, ['anilist'])
})
test('bad descriptions do not send requests', async () => {
  const { client, calls } = make({})
  for (const input of ['', ' ', 'x'.repeat(2001)]) await assert.rejects(client.search(input))
  assert.equal(calls.length, 0)
})
test('a missing key is rejected before fetching', async () => {
  let calls = 0
  const client = new AarClient('', async () => { calls += 1 })
  await assert.rejects(client.search('story'), /API key/)
  assert.equal(calls, 0)
})
test('malformed, duplicate and unmapped entries are omitted', async () => {
  const { client } = make({ results: [
    null, {}, anime, anime, { ...anime, type: 'manga' }, { ...anime, anilist_id: -1 },
    { ...anime, anilist_id: true }, { ...anime, anilist_id: 2, title: '' },
    { ...anime, anilist_id: 3, work_id: '' }
  ] })
  assert.equal((await client.search('story')).length, 1)
})
test('an invalid result list reports an upstream error', async () => {
  const { client } = make({ results: {} })
  await assert.rejects(client.search('story'), /Unexpected/)
})
test('seed validation precedes all requests', async () => {
  const { client, calls } = make({})
  for (const seeds of [[], ['a', 'b', 'c', 'd', 'e', 'f'], [' '], [true], ['x'.repeat(301)]]) {
    await assert.rejects(client.recommend(seeds))
  }
  assert.equal(calls.length, 0)
})
test('explicit seeds are encoded, resolved and deduplicated', async () => {
  const calls = []
  const client = new AarClient('test-only-key', async (url, options) => {
    calls.push({ url, options })
    return { ok: true, status: 200, json: async () => calls.length < 3
      ? { resolved_work_id: 'v2:main:1', matches: [anime] }
      : { recommendations: [anime] } }
  })
  const rows = await client.recommend(['al:1', 'Title & sequel?'])
  assert.equal(rows.length, 1)
  assert.ok(calls[1].url.endsWith('Title%20%26%20sequel%3F'))
  const body = JSON.parse(calls[2].options.body)
  assert.deepEqual(body.seed_work_ids, ['v2:main:1'])
  assert.equal(body.exclude_same_franchise, true)
  assert.equal(body.include_adult, false)
})
test('unresolved seeds never reach a paid recommendation request', async () => {
  const { client, calls } = make({ resolved_work_id: null, matches: [] })
  await assert.rejects(client.recommend(['missing']), /could not be resolved/)
  assert.equal(calls.length, 1)
})
test('a manga seed cannot silently become an anime seed', async () => {
  const { client, calls } = make({ resolved_work_id: 'v2:main:1', matches: [{ ...anime, type: 'manga' }] })
  await assert.rejects(client.recommend(['manga']))
  assert.equal(calls.length, 1)
})
for (const status of [301, 401, 403, 402, 429, 500]) {
  test(`HTTP ${status} is sanitized and not retried`, async () => {
    const { client, calls } = make({ detail: 'test-only-key' }, status)
    await assert.rejects(client.search('story'), error => !String(error).includes('test-only-key'))
    assert.equal(calls.length, 1)
  })
}
test('a pre-aborted signal does not send a request', async () => {
  const { client, calls } = make({})
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(client.search('story', controller.signal))
  assert.equal(calls.length, 0)
})
test('cancels an active request', async () => {
  const controller = new AbortController()
  const client = new AarClient('test-only-key', (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
  }))
  const request = client.search('story', controller.signal)
  controller.abort()
  await assert.rejects(request, /cancelled/)
})
test('pacing starts when the preceding response body finishes', async () => {
  let end = 0
  let second = 0
  let count = 0
  const client = new AarClient('test-only-key', async () => {
    count += 1
    if (count === 2) second = Date.now()
    return { ok: true, status: 200, json: async () => {
      if (count === 1) {
        await new Promise(resolve => setTimeout(resolve, 150))
        end = Date.now()
      }
      return { results: [] }
    } }
  })
  await client.search('first')
  await client.search('second')
  assert.ok(second - end >= 1000)
})

test('browser fetch retains its global receiver', async () => {
  const fetcher = async function () {
    assert.equal(this, globalThis)
    return { ok: true, status: 200, json: async () => ({ results: [anime] }) }
  }
  assert.equal((await new AarClient('test-only-key', fetcher).search('story')).length, 1)
})
