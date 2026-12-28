import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
/** 0.2 系列逐个列出已验证版本；0.3.0 范围到下一个补丁版预发布前，0.4 范围覆盖所有 0.4.x。 */
const listedVersions = ['0.2.0-rc.2', '0.2.1-rc.1', '0.2.1-rc.2', '0.2.1-rc.5', '0.2.2-rc.5']
const versionLines = ['>=0.3.0-rc.2 <0.3.1-0', '>=0.4.0-rc.1 <0.5.0-0']
const targetVersion = '0.4.0-rc.1'
/** 只在新版宿主中存在的包：声明为可选 peer，范围只含提供它的版本线。 */
const newHostPackages = { '@deepseek-ai/dsh-session-store': versionLines.join(' || ') }
const isDshPackage = name => name.startsWith('@deepseek-ai/dsh-')

test('宿主声明：0.2 列出已验证版本，0.3.0 与 0.4 版本线用范围，peer 与之一致', () => {
  assert.equal(manifest.engines.dsh, [...listedVersions, ...versionLines].join(' || '))
  assert.equal(Object.hasOwn(manifest.dsh, 'engines'), false)
  for (const [name, range] of Object.entries(manifest.peerDependencies)) {
    if (!isDshPackage(name)) continue
    if (Object.hasOwn(newHostPackages, name)) {
      assert.equal(range, newHostPackages[name], name)
      assert.equal(manifest.peerDependenciesMeta?.[name]?.optional, true, name)
    } else assert.equal(range, manifest.engines.dsh, name)
  }
})

test('宿主兼容函数接受 0.3.0 的后续 rc 与正式版及所有 0.4.x，拒绝未验证的版本和下一条版本线', async () => {
  const { evaluatePluginCompatibility } = await import('@deepseek-ai/dsh-app-boot')
  for (const version of [...listedVersions, '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.12', '0.3.0', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.0', '0.4.1-rc.1', '0.4.1', '0.4.9']) {
    assert.equal(evaluatePluginCompatibility(manifest, {}, version), undefined, version)
  }
  for (const version of ['0.2.1-rc.3', '0.2.1-rc.4', '0.3.0-rc.1', '0.3.1-rc.1', '0.3.1', '0.4.0-alpha.3', '0.5.0-rc.1', '0.5.0']) {
    assert.notEqual(evaluatePluginCompatibility(manifest, {}, version), undefined, version)
  }
})

test('目标开发依赖与构建身份一致，运行时仍复用宿主依赖', () => {
  const developmentPackages = Object.keys(manifest.devDependencies).filter(isDshPackage).sort()
  for (const name of Object.keys(manifest.peerDependencies).filter(isDshPackage)) {
    assert.ok(developmentPackages.includes(name), name)
  }
  assert.equal(Object.hasOwn(manifest.peerDependencies, '@deepseek-ai/dsh-session-format-v3-to-v4'), false)
  for (const name of developmentPackages) {
    assert.equal(manifest.devDependencies[name], targetVersion, name)
    assert.equal(Object.hasOwn(manifest.dependencies ?? {}, name), false, name)
  }
  const build = JSON.parse(readFileSync(new URL('../build-info.json', import.meta.url), 'utf8'))
  assert.equal(build.version, manifest.version)
  assert.equal(build.targetDshVersion, targetVersion)
})
