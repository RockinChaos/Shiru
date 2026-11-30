const { cp } = require('node:fs/promises')
const { join } = require('node:path')
const { build } = require('vite')

const client = __dirname
const common = join(client, '../common')
const empty = join(common, 'tooling/empty.cjs')

const aliases = {
  '@': common,
  '@client': client,
  debug: join(common, 'modules/lib/debug.cjs')
}

// Wait for the initial native bundle before launching either app.
async function buildAndWait(config) {
  const result = await build(config)
  if (!config.build.watch) return
  await new Promise((resolve, reject) => {
    const onEvent = event => {
      if (event.code === 'END') resolve()
      else if (event.code === 'ERROR') reject(event.error)
      else return
      result.off('event', onEvent)
    }
    result.on('event', onEvent)
  })
  return result
}

function buildRuntime(platform, { alias, outDir, filename }, watch) {
  const mode = watch ? 'development' : 'production'
  return buildAndWait({
    configFile: false,
    root: platform,
    mode,
    publicDir: false,
    define: {
      'process.env.NODE_ENV': JSON.stringify(mode)
    },
    resolve: {
      alias: {
        ...alias,
        ...aliases,
        'webtorrent-client': join(client, 'core/webtorrent.js'),
        'http-tracker': join(client, 'node_modules/bittorrent-tracker/lib/client/http-tracker.js'),
        wrtc: empty
      }
    },
    ssr: {
      noExternal: true
    },
    build: {
      ssr: join(platform, 'src/background/background.js'),
      outDir,
      emptyOutDir: false,
      sourcemap: true,
      minify: !watch,
      target: 'node24',
      watch: watch ? {} : null,
      rolldownOptions: {
        external: ['electron', 'bridge', 'utp-native', 'fs-native-extensions', 'require-addon'],
        output: {
          format: 'cjs',
          entryFileNames: filename,
          codeSplitting: false
        }
      }
    }
  })
}

function runtimePlugin(platform, options) {
  let watcher
  // noinspection JSUnusedGlobalSymbols
  return {
    name: 'shiru-runtime',
    async configureServer(server) {
      // Keep public assets available to the native app during development.
      await cp(join(common, 'public'), join(platform, 'build'), { recursive: true })
      await options.copyRuntimeFiles(true)
      watcher = await buildRuntime(platform, options, true)
      if (options.reloadEvent) {
        watcher.on('event', ({ code }) => {
          if (code === 'BUNDLE_END') server.environments.client.hot.send(options.reloadEvent, {})
        })
      }
    },
    async writeBundle() {
      await options.copyRuntimeFiles(false)
      await buildRuntime(platform, options, false)
    },
    closeBundle() {
      return watcher?.close()
    }
  }
}

module.exports = { client, empty, aliases, runtimePlugin }
