#!/usr/bin/env node
/**
 * Compiles whisper.cpp into resources/bin, so the packaged app transcribes
 * without anything else to install. Needs git, CMake and a C++ compiler.
 *
 * The binaries are static and avoid CPU features tied to the build machine.
 * They use Metal on macOS and the CPU elsewhere; a GPU build can be picked in
 * the app's settings.
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPOSITORY = 'https://github.com/ggml-org/whisper.cpp'
/** v1.9.6. A commit, because a tag can be moved. */
const COMMIT = '96ec4d9823e9d0211944172da35f9f29134af990'

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'bin')
const work = mkdtempSync(join(tmpdir(), 'memodillo-whisper-'))
const source = join(work, 'source')
const build = join(work, 'build')

const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: 'inherit' })

const options = [
  '-DCMAKE_BUILD_TYPE=Release',
  '-DBUILD_SHARED_LIBS=OFF',
  '-DWHISPER_BUILD_TESTS=OFF',
  '-DGGML_NATIVE=OFF',
  '-DGGML_OPENMP=OFF'
]
if (process.platform === 'darwin') {
  options.push('-DCMAKE_OSX_DEPLOYMENT_TARGET=13.0', '-DGGML_METAL_EMBED_LIBRARY=ON')
}
if (process.platform === 'win32') {
  // Links the C++ runtime in, instead of asking people to install it.
  options.push('-DCMAKE_POLICY_DEFAULT_CMP0091=NEW', '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded')
}
if (process.platform === 'linux') {
  options.push('-DCMAKE_EXE_LINKER_FLAGS=-static-libstdc++ -static-libgcc')
}

try {
  mkdirSync(source, { recursive: true })
  run('git', ['init', '-q'], source)
  run('git', ['fetch', '-q', '--depth', '1', REPOSITORY, COMMIT], source)
  run('git', ['checkout', '-q', 'FETCH_HEAD'], source)

  run('cmake', ['-S', source, '-B', build, ...options])
  run('cmake', ['--build', build, '--config', 'Release', '--parallel', '4', '--target', 'whisper-cli', 'whisper-server'])

  mkdirSync(outDir, { recursive: true })
  for (const name of ['whisper-cli', 'whisper-server']) {
    const file = process.platform === 'win32' ? `${name}.exe` : name
    // Visual Studio adds a folder per configuration.
    const built = [join(build, 'bin', 'Release', file), join(build, 'bin', file)].find(existsSync)
    if (!built) throw new Error(`${file} was not built`)
    copyFileSync(built, join(outDir, file))
    chmodSync(join(outDir, file), 0o755)
    run(join(outDir, file), ['--help'])
  }
  copyFileSync(join(source, 'LICENSE'), join(outDir, 'whisper.cpp-LICENSE.txt'))
} finally {
  rmSync(work, { recursive: true, force: true })
}
