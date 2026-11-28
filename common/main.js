import 'quartermoon/css/quartermoon-variables.css'
import '@fontsource-variable/nunito'
import { mount, unmount } from 'svelte'
import { cache, cacheReady, migrationStatus } from '@/modules/cache.js'
import { SUPPORTS } from '@/modules/support.js'
import { COMMON, ELECTRON } from '@/modules/bridge.js'
import '@/css.css'
import '@/themes.css'
import '@/typography.css'

let splash
if (!SUPPORTS.isAndroid && await COMMON.isWindowVisible()) {
  const { default: Splash } = await import('@/Splash.svelte')
  splash = mount(Splash, { target: document.body, intro: false })
}

let migration = null
let migrationReady
const unsubscribe = migrationStatus.subscribe(value => {
  if (value !== null && !migrationReady) {
    migrationReady = import('@/Migration.svelte').then(({ default: Migration }) => {
      migration = mount(Migration, { target: document.body, intro: false })
    })
  }
})

await cacheReady()
await migrationReady
ELECTRON.onFlushCache(async () => {
  try {
    await cache.flush()
  } finally {
    ELECTRON.cacheFlushed()
  }
})

unsubscribe()
const target = migration ?? splash
if (target) {
  target.dismiss()
  setTimeout(() => unmount(target), 900).unref?.()
}

const { default: App } = await import('@/App.svelte')
mount(App, { target: document.body, intro: false })