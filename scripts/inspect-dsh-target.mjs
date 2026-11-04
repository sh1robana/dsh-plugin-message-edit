// 只读取证：对比已安装 DSH 桌面端与当前开发基线，输出升级适配所需的影响清单。
// 用法：node scripts/inspect-dsh-target.mjs [--app "D:\DeepSeek Harness"] [--baseline 0.2.1-rc.2] [--no-fetch]
// 产物写入被 Git 忽略的 .inspection/，不修改桌面安装、profile 或源码。
import { createHash } from 'node:crypto'
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index === -1 ? fallback : args[index + 1]
}
const appPath = option('app', 'D:\\DeepSeek Harness')
const devVersions = Object.entries(manifest.devDependencies).filter(([name]) => name.startsWith('@deepseek-ai/dsh-')).map(([, v]) => v)
const baselineVersion = option('baseline', devVersions[0])
const fetchBaseline = !args.includes('--no-fetch')

/** 插件直接导入的宿主包之外，还需核对的前端与引导包（DOM 锚点、拖放、加载器、兼容判断）。 */
const EXTRA_PACKAGES = ['dsh-client-ui-chat', 'dsh-client-ui-attachment', 'dsh-client-modules', 'dsh-client-ui-theme', 'dsh-app-boot', 'dsh-file-reference', 'dsh-fs']
/** 插件依赖的宿主 DOM 属性；缺失即需排查按钮注入与主题。 */
const DOM_ANCHORS = { 'dsh-client-ui-chat': ['data-clock', 'data-chat-flow-kind', 'data-chat-turn'], 'dsh-client-ui-theme': ['data-ds-dark-theme'] }

// ---------- 读取 asar（只读，不依赖第三方工具） ----------
function readAsar(file) {
  const fd = openSync(file, 'r')
  const head = Buffer.alloc(16)
  readSync(fd, head, 0, 16, 0)
  const headerSize = head.readUInt32LE(4)
  const json = Buffer.alloc(head.readUInt32LE(12))
  readSync(fd, json, 0, json.length, 16)
  const entries = []
  const walk = (node, path) => {
    if (node.files) for (const [name, child] of Object.entries(node.files)) walk(child, path ? `${path}/${name}` : name)
    else entries.push({ path, node })
  }
  walk(JSON.parse(json.toString('utf8')), '')
  const extract = (prefix, outDir) => {
    let count = 0
    for (const { path, node } of entries) {
      if (!path.startsWith(prefix) || node.unpacked || node.link || node.size == null) continue
      const buffer = Buffer.alloc(node.size)
      readSync(fd, buffer, 0, node.size, 8 + headerSize + Number(node.offset))
      const dest = join(outDir, path)
      mkdirSync(dirname(dest), { recursive: true })
      writeFileSync(dest, buffer)
      count++
    }
    return count
  }
  return { entries, extract, close: () => closeSync(fd) }
}

// ---------- 归一化比较：消除官方构建路径与 CSS Module 哈希带来的噪声 ----------
const normalize = text => text
  .replace(/\\0dsh-(inline-)?css:[^\n"]*?\.css\.mjs/g, '\\0dsh-css:X')
  .replace(/\0dsh-(inline-)?css:[^\n"]*?\.css\.mjs/g, '\0dsh-css:X')
  .replace(/(^|[^A-Za-z0-9_-])[A-Za-z0-9_-]{6,7}_([A-Za-z][A-Za-z0-9-]*)/g, '$1H_$2')
const codeFiles = dir => {
  const out = []
  const walk = d => {
    for (const name of readdirSync(d)) {
      const p = join(d, name)
      if (statSync(p).isDirectory()) { if (name !== 'node_modules' && name !== 'types') walk(p) }
      else if (/\.(m?js|cjs)$/.test(name)) out.push(relative(dir, p).replaceAll('\\', '/'))
    }
  }
  if (existsSync(dir)) walk(dir)
  return out.sort()
}
function comparePackage(oldDir, newDir) {
  const oldFiles = codeFiles(oldDir), newFiles = codeFiles(newDir)
  const added = newFiles.filter(f => !oldFiles.includes(f)), removed = oldFiles.filter(f => !newFiles.includes(f))
  const changed = []
  for (const file of oldFiles.filter(f => newFiles.includes(f))) {
    const a = normalize(readFileSync(join(oldDir, file), 'utf8')), b = normalize(readFileSync(join(newDir, file), 'utf8'))
    if (a === b) continue
    const aLines = new Set(a.split(/[\n;]/).map(s => s.trim()).filter(Boolean))
    const bLines = b.split(/[\n;]/).map(s => s.trim()).filter(Boolean)
    const fresh = bLines.filter(line => !aLines.has(line))
    changed.push({ file, newStatements: fresh.length, sample: fresh.slice(0, 5).map(s => s.slice(0, 160)) })
  }
  return { added, removed, changed }
}

// ---------- 1. 目标版本 ----------
const runtimeJson = join(appPath, 'resources', 'runtime', 'primary-runtime', 'runtime.json')
const asarPath = join(appPath, 'resources', 'app.asar')
if (!existsSync(asarPath)) throw new Error(`找不到 ${asarPath}，请用 --app 指定 DSH 安装目录`)
const desktopVersion = existsSync(runtimeJson) ? JSON.parse(readFileSync(runtimeJson, 'utf8')).desktopVersion : undefined
const outDir = join(root, '.inspection', `desktop-${desktopVersion ?? 'unknown'}`)
const asar = readAsar(asarPath)
const extracted = asar.extract('dsh/node_modules/@deepseek-ai/', outDir) + asar.extract('dsh/desktop-runtime.json', outDir)
asar.close()
const runtime = JSON.parse(readFileSync(join(outDir, 'dsh', 'desktop-runtime.json'), 'utf8'))
const targetVersion = runtime.release.version
const targetPkgs = join(outDir, 'dsh', 'node_modules', '@deepseek-ai')
const shared = Object.fromEntries((runtime.sharedPackages ?? []).map(p => [p.name, p.version]))
console.log(`目标 DSH：${targetVersion}（runtime.json：${desktopVersion}），hostProtocolVersion ${runtime.release.hostProtocolVersion}，Node ${runtime.release.nodeVersion}，Cordis ${shared['@deepseek-ai/cordis'] ?? '?'}`)
console.log(`已只读提取 ${extracted} 个文件到 ${relative(root, outDir)}`)
console.log(`对比基线：npm 上的 ${baselineVersion}${fetchBaseline ? '' : '（--no-fetch：仅用本地 node_modules）'}`)

// ---------- 2. 基线包（npm registry 的旧版本，与本机安装无关，可重复获取） ----------
const plugin = Object.keys(manifest.devDependencies).filter(n => n.startsWith('@deepseek-ai/dsh-')).map(n => n.split('/')[1])
const packages = [...new Set([...plugin, ...EXTRA_PACKAGES])].sort()
const baseDir = join(root, '.inspection', `npm-baseline-${baselineVersion}`)
/** 解开 npm tarball（gzip + ustar/pax），只写普通文件；不依赖系统 tar。 */
function untgz(buffer, outDir) {
  const tar = gunzipSync(buffer)
  let offset = 0, paxPath
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every(byte => byte === 0)) break
    const field = (start, length) => header.subarray(start, start + length).toString('utf8').replace(/\0.*$/s, '')
    const size = parseInt(field(124, 12).trim() || '0', 8)
    const type = field(156, 1)
    const body = tar.subarray(offset + 512, offset + 512 + size)
    if (type === 'x') paxPath = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(body.toString('utf8'))?.[1]
    else {
      const name = paxPath ?? [field(345, 155), field(0, 100)].filter(Boolean).join('/')
      paxPath = undefined
      if ((type === '0' || type === '') && !name.split('/').includes('..')) {
        const dest = join(outDir, name)
        mkdirSync(dirname(dest), { recursive: true })
        writeFileSync(dest, body)
      }
    }
    offset += 512 + Math.ceil(size / 512) * 512
  }
}
const baselineOf = async name => {
  const dir = join(baseDir, name, 'package')
  if (existsSync(join(dir, 'package.json'))) return dir
  const local = join(root, 'node_modules', '@deepseek-ai', name)
  if (!fetchBaseline) {
    if (existsSync(local) && JSON.parse(readFileSync(join(local, 'package.json'), 'utf8')).version === baselineVersion) return local
    return undefined
  }
  try {
    const meta = await (await fetch(`https://registry.npmjs.org/@deepseek-ai%2F${name}/${baselineVersion}`)).json()
    if (!meta.dist?.tarball) return undefined
    const tgz = Buffer.from(await (await fetch(meta.dist.tarball)).arrayBuffer())
    const [algorithm, digest] = meta.dist.integrity.split('-')
    if (createHash(algorithm).update(tgz).digest('base64') !== digest) throw new Error(`${name} integrity 不符`)
    untgz(tgz, join(baseDir, name))
    return dir
  } catch (error) {
    console.log(`  （${name} 基线下载失败：${error.message ?? error}）`)
    return undefined
  }
}

const report = { targetVersion, baselineVersion, runtime: runtime.release, packages: {}, moduleTable: undefined, anchors: {}, compatibility: {} }
const baselines = Object.fromEntries(await Promise.all(packages.map(async name => [name, existsSync(join(targetPkgs, name)) ? await baselineOf(name) : undefined])))
console.log('\n== 宿主包对比（归一化后，排除类型声明）==')
for (const name of packages) {
  const target = join(targetPkgs, name)
  if (!existsSync(target)) { report.packages[name] = { status: 'absent-in-target' }; console.log(`  ${name}: 目标中无独立包（可能打进前端 bundle）`); continue }
  const version = JSON.parse(readFileSync(join(target, 'package.json'), 'utf8')).version
  const base = baselines[name]
  if (base === undefined) { report.packages[name] = { version, status: 'no-baseline' }; console.log(`  ${name} ${version}: 无法获取基线`); continue }
  const diff = comparePackage(base, target)
  const same = diff.added.length + diff.removed.length + diff.changed.length === 0
  report.packages[name] = { version, status: same ? 'same' : 'changed', ...diff }
  console.log(`  ${name} ${version}: ${same ? '代码相同' : `有变化（新增文件 ${diff.added.length}，删除 ${diff.removed.length}，改动 ${diff.changed.map(c => `${c.file}≈${c.newStatements} 句`).join('、')}）`}`)
}

// ---------- 3. 前端静态模块表 ----------
const { PLATFORM_MODULES } = await import(pathToFileURL(join(root, 'scripts', 'dsh-client-preset.ts')).href)
const assets = join(targetPkgs, 'dsh-web-frontend', 'dist', 'assets')
if (existsSync(assets)) {
  for (const file of readdirSync(assets).filter(f => f.endsWith('.js'))) {
    const text = readFileSync(join(assets, file), 'utf8')
    const match = /return\{(react:[^}]*"@deepseek-ai\/dsh-client-ui-dockkit":[^}]*)\}/.exec(text)
    if (!match) continue
    const keys = [...match[1].matchAll(/(?:^|,)("?)([^",:]+)\1:/g)].map(m => m[2])
    report.moduleTable = { file, keys, matchesPreset: JSON.stringify(keys) === JSON.stringify(PLATFORM_MODULES) }
  }
}
console.log(`\n== 前端模块表 ==\n  ${report.moduleTable === undefined ? '未找到，需人工检查 dsh-web-frontend' : report.moduleTable.matchesPreset ? '与 scripts/dsh-client-preset.ts 的 PLATFORM_MODULES 一致' : `不一致：${report.moduleTable.keys.join(', ')}`}`)

// ---------- 4. DOM 锚点 ----------
console.log('\n== 插件依赖的 DOM 锚点 ==')
for (const [name, attrs] of Object.entries(DOM_ANCHORS)) {
  const file = join(targetPkgs, name, 'lib', 'client.js')
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  for (const attr of attrs) {
    const camel = attr.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase())
    const present = text.includes(attr) || text.includes(`"${camel}"`) || text.includes(`.${camel}`)
    report.anchors[attr] = present
    console.log(`  ${attr}（${name}）：${present ? '存在' : '未找到，需排查'}`)
  }
}

// ---------- 5. 真实兼容判断 ----------
console.log('\n== 宿主兼容判断（目标 dsh-app-boot 的 evaluatePluginCompatibility）==')
try {
  const { evaluatePluginCompatibility } = await import(pathToFileURL(join(targetPkgs, 'dsh-app-boot', 'lib', 'index.js')).href)
  const issue = evaluatePluginCompatibility(manifest, {}, targetVersion)
  report.compatibility = { declared: manifest.engines?.dsh, accepted: issue === undefined, requirements: issue?.requirements }
  console.log(`  当前 package.json（engines.dsh = ${manifest.engines?.dsh}）在 ${targetVersion} 上：${issue === undefined ? '接受' : `拒绝 ${JSON.stringify(issue.requirements)}`}`)
} catch (error) {
  report.compatibility = { error: String(error) }
  console.log(`  无法加载目标兼容函数：${error}`)
}

// ---------- 6. 目标检查输入 ----------
const inputs = join(root, '.inspection', 'host-inputs', targetVersion)
mkdirSync(inputs, { recursive: true })
for (const [name, file] of [['dsh-client-ui-attachment', 'attachment-client.js'], ['dsh-client-modules', 'modules-client.js']]) {
  const source = join(targetPkgs, name, 'lib', 'client.js')
  if (existsSync(source)) copyFileSync(source, join(inputs, file))
}
writeFileSync(join(outDir, 'inspect-report.json'), JSON.stringify(report, null, 2) + '\n')
console.log(`\n目标检查输入：${relative(root, inputs)}（attachment-client.js、modules-client.js）`)
console.log(`完整报告：${relative(root, join(outDir, 'inspect-report.json'))}`)
console.log('提示：本脚本只给出影响线索；改动是否影响插件，需按 Skill 沿实际调用链确认。')
