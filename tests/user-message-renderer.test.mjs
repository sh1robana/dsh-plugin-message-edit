import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as React from 'react'
import * as jsx from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import * as cordis from '@deepseek-ai/cordis'

const require = createRequire(import.meta.url)
const NODE = 'conversation.chat.node'
const BEFORE = 'conversation.chat.user.before'
const ACTIONS = 'conversation.chat.user-actions'

/** 宿主只在浏览器渲染；测试输出静态内容时，用当前快照补上服务端快照。 */
const ServerReact = { ...React, useSyncExternalStore: (subscribe, current, server = current) => React.useSyncExternalStore(subscribe, current, server) }

/** 按宿主的模块加载契约取出客户端产物。 */
function loadClient(name, table) {
  let loaded
  runInNewContext(readFileSync(require.resolve(`${name}/client`), 'utf8'), {
    window: { __ModuleLoader__: { load: module => { loaded = module } } }, queueMicrotask, console,
  })
  return loaded.factory(id => table[id] ?? {})
}

function loadProjection() {
  const module = { exports: {} }
  const source = readFileSync(new URL('../src/client/UserMessageProjection.tsx', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2024 },
  })
  runInNewContext(outputText, { module, exports: module.exports, require: () => React })
  return module.exports.registerUserMessageProjection
}

const settle = () => new Promise(resolve => setImmediate(resolve))
const constant = value => ({ getSnapshot: () => value, subscribe: () => () => {} })

/** 用真实 Cordis、插槽登记和渲染器搭出官方聊天对用户消息的登记方式。 */
async function fixture() {
  const slotsModule = loadClient('@deepseek-ai/dsh-client-ui-slots', {})
  const renderer = loadClient('@deepseek-ai/dsh-client-ui-renderer', {
    '@deepseek-ai/cordis': cordis, '@deepseek-ai/dsh-client-ui-slots/client': slotsModule,
    react: ServerReact, 'react/jsx-runtime': jsx,
  })
  const ctx = new cordis.Context()
  await ctx.plugin({ name: 'renderer', apply: renderer.apply })
  await settle()
  const { slots } = ctx
  const binding = { key: 'source', ctx, hooks: {}, keyedHooks: {}, props: { sessionId: 'source' } }
  slots.installScope('session', { current: constant(binding), bindingSource: () => constant(binding), renderArea: (_, props) => props.children })

  // 与官方 UserMessageNodeView 相同：直接调用宿主提供的两个子插槽渲染函数。
  const UserMessageNodeView = React.memo(({ node, renderSlot, renderSlotChain }) => React.createElement('p', {},
    renderSlotChain(BEFORE, { source: node.data.source, kind: node.kind }, { fallback: null }),
    node.data.content.map(block => block.text).join(''),
    node.kind === 'user' ? renderSlot(ACTIONS, { messageId: node.data.messageId }) : null))
  slots.register({ name: 'root', children: { [NODE]: { kind: 'keyed', scope: 'session' } } },
    ({ renderSlot, node }) => renderSlot(NODE, { node }, { entryKey: node.kind }))
  const registerUser = () => slots.register({ name: NODE, key: 'user',
    children: { [BEFORE]: { kind: 'chain', scope: 'session' }, [ACTIONS]: { kind: 'list', scope: 'session' } } }, UserMessageNodeView)
  const removeUser = registerUser()
  slots.register({ name: NODE, key: 'steering', inject: () => ({ renderSlotChain: () => null, renderSlot: () => null }) }, UserMessageNodeView)
  slots.register({ name: ACTIONS, id: 'other-plugin' }, () => '【其他插件的操作】')

  const state = { timeline: { messages: [{ kind: 'user', eventSeq: 17, blockIndex: 0, text: '保存后', content: [{ type: 'text', text: '保存后' }] }] } }
  const face = { hooks: { messageEdit: constant(state) }, acquire: () => () => {}, load() {} }
  const install = () => ctx.plugin({ name: 'message-edit', inject: ['slots'], apply: child => loadProjection()(child, () => face) })
  const render = (kind, seq = 17) => renderToStaticMarkup(slots.renderSlot('root', {
    node: { kind, data: { seq, messageId: 'message', source: { kind: 'user' }, content: [{ type: 'text', text: '原文' }] } },
  })).replace(/<\/?(?:div|span)[^>]*>/g, '')
  return { slots, install, render, registerUser, removeUser }
}

test('真实渲染器中，保存后的用户消息和插话显示新内容，并保留其他插件加入的操作', async () => {
  const f = await fixture()
  assert.equal(f.render('user'), '<p>原文【其他插件的操作】</p>')
  await f.install()
  await settle()
  assert.equal(f.render('user'), '<p>保存后【其他插件的操作】</p>')
  assert.equal(f.render('user', 30), '<p>原文【其他插件的操作】</p>')
  assert.equal(f.render('steering'), '<p>保存后</p>')
})

test('卸载插件后，官方用户消息及其子插槽保持可用', async () => {
  const f = await fixture()
  const fiber = await f.install()
  await settle()
  await fiber.dispose()
  await settle()
  assert.equal(f.slots.entries(NODE).length, 2)
  assert.equal(f.render('user'), '<p>原文【其他插件的操作】</p>')
})

test('官方用户消息重新登记后，投影改用新登记，子插槽仍有效', async () => {
  const f = await fixture()
  await f.install()
  await settle()
  f.removeUser()
  f.registerUser()
  f.slots.register({ name: ACTIONS, id: 'again' }, () => '【重新登记】')
  await settle()
  assert.equal(f.render('user'), '<p>保存后【重新登记】</p>')
})
