const { client, empty, runtimePlugin } = require('client/vite.config.cjs')
const { readFile, writeFile } = require('node:fs/promises')
const { common, rendererConfig } = require('common/vite.config.cjs')
const { join } = require('node:path')
const { defineConfig } = require('electron-vite')
const { load } = require('js-yaml')

const electron = __dirname
const outDir = join(electron, 'build')

module.exports = defineConfig(async ({ command, mode }) => {
  const renderer = await rendererConfig(electron, {
    entry: join(common, 'main.js'),
    port: 5000,
    emptyOutDir: false, // The main process build owns cleanup of the shared output.
    alias: { 'jassub/dist/jassub-worker.wasm.js': empty }
  })
  const production = command === 'build'
  if (!production && !process.env.ELECTRON_EXEC_PATH) {
    const { electronDownload } = load(await readFile(join(electron, 'electron-builder.yml'), 'utf8'))
    process.env.ELECTRON_MIRROR ??= electronDownload.mirror
    process.env.ELECTRON_CUSTOM_DIR ??= electronDownload.customDir
    process.env.electron_use_remote_checksums ??= '1'
    process.env.ELECTRON_EXEC_PATH = require('electron')
  }

  renderer.build.rolldownOptions = { input: join(common, 'index.html') }
  renderer.plugins.push(runtimePlugin(electron, {
    alias: {
      'node-fetch': empty,
      ws: empty,
      'webrtc-polyfill': join(common, '../node_modules/webrtc-polyfill/browser.js')
    },
    outDir,
    filename: 'background.js',
    reloadEvent: 'shiru:torrent-rebuilt',
    // The hidden torrent window needs an HTML entry point to load its Node.js bundle.
    copyRuntimeFiles: () => writeFile(join(outDir, 'background.html'), `<!doctype html>
    <html lang="en">
      <head><meta charset="utf-8"><title>Shiru Client</title></head>
      <body><script>require('./background.js')</script></body>
    </html>
    `)
  }))

  const native = {
    outDir,
    target: 'node24',
    sourcemap: true,
    minify: production,
    externalizeDeps: false
  }
  const define = { 'process.env.NODE_ENV': JSON.stringify(mode) }
  return {
    main: {
      define,
      resolve: {
        alias: {
          '@': common
        }
      },
      build: {
        ...native,
        emptyOutDir: production,
        rolldownOptions: {
          external: ['@paymoapp/electron-shutdown-handler'],
          output: {
            entryFileNames: 'main.js',
            codeSplitting: false
          }
        }
      }
    },
    preload: {
      define,
      resolve: {
        alias: {
          '@client': client
        }
      },
      build: {
        ...native,
        emptyOutDir: false,
        rolldownOptions: {
          output: {
            entryFileNames: 'preload.js',
            codeSplitting: false
          }
        }
      }
    },
    renderer
  }
})
