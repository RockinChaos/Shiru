const { join } = require('node:path')
const { client, aliases } = require('../client/vite.config.cjs')
const { default: devtoolsJson } = require('vite-plugin-devtools-json')
const { svelte } = require('@sveltejs/vite-plugin-svelte')

const common = __dirname

async function rendererConfig(platform, { entry, port, alias = {}, emptyOutDir = true }) {
  const { svelteDevtools } = await import('@sveltejs/vite-devtools-svelte')
  return {
    root: common,
    base: './',
    cacheDir: join(platform, 'node_modules/.vite'),
    devtools: {
      apply: 'serve',
      embeddedVisibility: 'passive'
    },
    plugins: [
      devtoolsJson({
        projectRoot: join(common, '..')
      }),
      svelteDevtools(),
      svelte({
        configFile: false,
        compilerOptions: {
          runes: true,
          warningFilter: ({ code }) => !['class_directive_deprecated', 'action_deprecated'].includes(code)
        }
      })
    ],
    resolve: {
      alias: {
        '/renderer.js': entry,
        ...alias,
        ...aliases,
        bottleneck: require.resolve('bottleneck/light.js'), // The renderer only needs local rate limiting.
        events: require.resolve('events/'),
        'bittorrent-tracker/lib/client/websocket-tracker.js': join(client, 'node_modules/bittorrent-tracker/lib/client/websocket-tracker.js')
      },
      dedupe: ['svelte']
    },
    optimizeDeps: {
      include: ['debug'],
      exclude: ['anitomyscript']
    },
    worker: {
      format: 'es'
    },
    server: {
      host: 'localhost',
      port,
      strictPort: true
    },
    build: {
      outDir: join(platform, 'build'),
      emptyOutDir,
      sourcemap: true,
      target: 'esnext',
      minify: true
    }
  }
}

// Standalone browser renderer, also used by Svelte's editor and diagnostic tools.
module.exports = Object.assign(
  () => rendererConfig(common, { entry: join(common, 'main.js') }),
  { common, rendererConfig }
)
