const { basename, join } = require('node:path')
const { cp } = require('node:fs/promises')
const { common, rendererConfig } = require('common/vite.config.cjs')
const { empty, runtimePlugin } = require('client/vite.config.cjs')
const { spawn } = require('node:child_process')
const { defineConfig } = require('vite')

const platform = __dirname
const outDir = join(platform, 'build')
const nativeDir = join(outDir, 'nodejs')
const alias = { '@/modules/support.js': join(platform, 'src/main/support.js') }

module.exports = defineConfig(async () => {
  const renderer = await rendererConfig(platform, {
    entry: join(platform, 'src/main/main.js'),
    port: 5001,
    alias
  })
  renderer.resolve.dedupe.push('@capacitor/core')
  renderer.server.host = '127.0.0.1' // Windows ADB reverse connects over IPv4.
  renderer.plugins.push(runtimePlugin(platform, {
    // Disable native WebRTC in the Capacitor background process to save resources.
    alias: {
      ...alias,
      'node-datachannel': empty,
      'webrtc-polyfill': empty
    },
    outDir: nativeDir,
    filename: 'index.js',
    async copyRuntimeFiles(development) {
      if (development) await cp(join(common, 'index.html'), join(outDir, 'index.html'))
      const excluded = new Set(['Dockerfile', 'setup-deps.sh', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.bin', '.modules.yaml', '.pnpm', 'test'])
      const unused = /[\\/]prebuilds[\\/](?!android-)|\.(c|cc|cpp|h|gyp|md|props|py|vcxproj|filters)$/
      await cp(join(platform, 'public/nodejs'), nativeDir, {
        recursive: true,
        dereference: true,
        filter: path => !excluded.has(basename(path)) && !unused.test(path)
      })
    }
  }))

  const devPlatform = process.env.DEV_PLATFORM
  if (devPlatform) {
    let child
    const stop = () => child?.kill()
    renderer.plugins.push({
      name: 'shiru-capacitor-launch',
      apply: 'serve',
      configureServer(server) {
        // Leave terminal input available to the Capacitor device picker.
        server.bindCLIShortcuts = () => {}
        server.httpServer?.once('listening', () => {
          const args = [require.resolve('@capacitor/cli/bin/capacitor'), 'run', devPlatform]
          if (devPlatform === 'android') args.push('--forwardPorts', '5001:5001')
          child = spawn(process.execPath, args, { stdio: 'inherit' })
          process.once('exit', stop)
          child.once('error', error => {
            console.error(error)
            process.exit(1)
          })
          child.once('exit', code => {
            if (!child.killed && code !== 0) process.exit(code ?? 1)
          })
        })
      },
      closeBundle() {
        process.removeListener('exit', stop)
        stop()
      }
    })
  }

  return renderer
})
