# 消息编辑插件适配入口

仅在当前仓库的包名为 `@sh1robana/dsh-plugin-message-edit` 时使用。以下路径均相对仓库根目录；功能约束、源码职责与发布要求以当前 `CLAUDE.md` 为准，版本与测试数量以本次实际读取和执行结果为准。

## 第一步：运行取证脚本

在**升级开发依赖之前**运行（此时 `package.json` 的开发依赖就是基线版本）：

```powershell
node scripts/inspect-dsh-target.mjs --app 'D:\DeepSeek Harness'
```

已经升级过依赖、需要复核时，用 `--baseline <旧版本>` 指定基线，例如 `--baseline 0.2.1-rc.2`。

脚本只读，约十几秒，完成以下工作：

- 读取桌面安装的 `runtime.json` 与 `app.asar` 内 `dsh/desktop-runtime.json`，报告目标版本、hostProtocolVersion、Node、Cordis；把全部 `@deepseek-ai/*` 包提取到 `.inspection/desktop-<版本>/`。
- 从 npm registry 下载基线版本的同名包（校验 integrity）到 `.inspection/npm-baseline-<版本>/`，逐包比较代码文件。比较前去掉官方构建路径与 CSS Module 哈希——官方 CI 换环境时这两类噪声会让几乎所有前端包“看起来变了”。类型声明不参与比较（桌面捆绑副本不带类型，类型变化由 `npm run build` 的类型检查覆盖）。
- 核对前端静态模块表与 `scripts/dsh-client-preset.ts` 的 `PLATFORM_MODULES`，检查插件依赖的 DOM 锚点（`data-clock`、`data-chat-flow-kind`、`data-chat-turn`、`data-ds-dark-theme`）。
- 用**目标版本自己的** `dsh-app-boot` `evaluatePluginCompatibility` 判断当前 `package.json` 是否被接受。顶层 `engines.dsh` 一旦存在就单独决定结果，未列入目标版本时插件会被宿主跳过加载。
- 把拖放与模块加载器两个检查输入复制到 `.inspection/host-inputs/<版本>/`，并写出 `inspect-report.json`。

报告里“有变化”的包，看 `changed[].sample` 或直接对比提取目录，确认改动是否落在插件调用路径上。只有官方 commit 字符串、注释或插件未调用的接口变化，不需要改源码。

## 优先检查这些宿主耦合点

- **保存、上下文与历史事件**：沿 `src/index.ts`、`src/shared.ts`、`src/saved-user-messages.ts` 检查会话服务、持久化、投影、分支 seed 与旧协议。当前原地保存依靠替换型 `user/message` 及原事件身份，不能只改聊天显示，或退回会再次请求模型的原生编辑流程。
- **客户端模块与插槽**：检查 `src/client/index.ts`、`UserMessageProjection.tsx`、`transport.ts`、`controller.ts` 使用的服务、聊天条目、事件和刷新机制；与目标宿主实际暴露的接口对照。
- **构建预设**：`scripts/dsh-client-preset.ts` 是本项目维护的客户端预设，不会随 npm 升级自动适配。核对目标宿主的 `window.__ModuleLoader__` 加载契约、静态模块表、external 清单及 purity gate，再核对 manifest 中的客户端注入和 `cordis.patch.yml`。
- **附件、引用和设置**：按实际变更追踪输入框、附件上传、系统文件打开、权限/模型/推理等级与会话引用的宿主服务。实现入口见项目规则中的源码表。
- **DOM 注入**：编辑/重试按钮插在原生操作行（`[data-clock]`）内，靠 `data-chat-flow-kind`、`data-chat-turn` 匹配回合。插件不使用宿主哈希类名；锚点缺失或结构改变时需修改 `InlineMessageEdit.tsx`。

## 修改依赖与兼容声明

- `package.json`：DSH 开发依赖改为目标版本（Cordis 按目标 `desktop-runtime.json` 的实际版本）。兼容声明自 0.3.0 起按版本线写范围：`engines.dsh` 与所有 DSH peer 为 0.2 已验证版本的 `||` 列表加 `>=0.3.0-rc.2 <0.3.1-0 || >=0.4.0-rc.1 <0.5.0-0`（`dsh-session-store` 可选 peer 只写这两段范围）。目标仍在当前范围内且接口无影响时不改声明，只记录已验证版本；自 0.4 起按维护者规则，小版本更新（0.4.x 之间）视为兼容，大版本更新（如 0.5）显式不兼容；进入新的大版本时，确认适配后再追加 `>=<首个适配版本> <下一大版本>-0`，不提前声明。声明范围不等于已验证，补丁版更新后仍跑一次取证。
- 锁文件：直接 `npm install` 通常因旧锁里的宿主闭包触发 peer 冲突。只删除 `package-lock.json` 中路径含 `node_modules/@deepseek-ai/` 的条目，同步根条目的 `devDependencies`/`peerDependencies`/`engines`，再 `npm install`，最后 `npm ci` 确认。核对非宿主条目只有 `peer` 标记变化、版本不变；不要使用 `--force` 或 `--legacy-peer-deps`。
- 测试：`tests/plugin-compatibility.test.mjs` 的 `listedVersions`、`versionLines`、`targetVersion` 与接受/拒绝样例要同步；其他测试标题和预设注释不写具体版本。
- 用户消息投影：核对官方 `conversation.chat.node` 的 `user`、`steering` 登记的子插槽与注入内容。覆写组件报错时宿主会静默退回原文，表现为“保存成功但气泡不变”；用 `tests/user-message-renderer.test.mjs` 在真实渲染器中检查。
- 文档：README 的兼容说明、`docs/发布指南.md` 的开发依赖段落；完成桌面验收后再更新 `CLAUDE.md` 的“当前实际验证的兼容范围”。

## 构建与测试

先确认 Node.js 满足当前 `package.json` 的要求；依赖缺失或锁文件变更后运行 `npm ci`。完成适配后按顺序执行：

```powershell
npm run build
$env:DSH_TARGET_ATTACHMENT_CLIENT = (Resolve-Path '.inspection/host-inputs/<版本>/attachment-client.js').Path
$env:DSH_TARGET_MODULES_CLIENT = (Resolve-Path '.inspection/host-inputs/<版本>/modules-client.js').Path
npm test
```

`build` 包含类型检查，并生成宿主/客户端产物、构建身份和 `src/build-info.ts`。测试会读取生成的 `index.mjs` 和 `client.js`，不能用适配前的产物验证新源码。`targetDshVersion` 由构建脚本从开发依赖 `@deepseek-ai/dsh-session` 读取。`package.json` 参与 buildId 计算，改署名或版本号也会得到新 buildId；客户端产物中插件自身 CSS 映射的键顺序不稳定，比较构建时以键值集合为准。

相关行为测试入口：

- `tests/desktop-host.test.mjs`：保存、冷恢复、分支、附件、设置、失败回滚与旧协议。
- `tests/desktop-agent-loop.test.mjs`：真实 Agent/Loop 配合 TestAdapter，检查仅保存不调用模型、保存并发送调用次数。
- `tests/desktop-client.test.mjs`：虚拟模块加载、客户端注入、刷新、会话定位与构建诊断。
- `tests/attachment-editor.test.mjs`、`file-references.test.mjs`、`rich-message-input.test.mjs`、`user-message-projection.test.mjs`：附件、引用、输入与消息投影。

修复缺陷时在对应入口补行为测试，再运行项目要求的检查。这些测试包含 fixture、虚拟加载器和静态渲染，不能代替目标 Electron 宿主实测。

## 获准后安装与检查实际加载

安装前读取当前 `scripts/install-desktop.ps1` 和 `scripts/check-desktop-install.ps1`，确认目标目录与参数。使用已完成构建测试的代码打包到带 buildId 的独立目录，避免误装旧包：

```powershell
npm pack --ignore-scripts --pack-destination artifacts/local-dsh-<目标版本>-<buildId>
powershell -NoProfile -File ./scripts/install-desktop.ps1 -AppPath 'D:\DeepSeek Harness' -PackagePath '本次生成的 tgz 绝对路径'
npm run check:installed
```

安装前把 profile 中现有插件文件按内容复制到 `.local-backups/plugin-before-<说明>-<时间>/`；安装脚本另备份 profile 配置。安装后 profile 依赖变为指向该 tgz 的 `file:` 声明，**该 tgz 被 profile 引用，清理时必须保留**；`file:` 安装的插件不能用市场“更新”，之后继续用安装脚本。两个脚本都遵循 `DSH_HOME`，自定义数据目录时也可显式传 `-ProfilePath`。

安装不自动重启；由维护者彻底退出并重启 DSH，在页面运行 `__DSH_MESSAGE_EDIT__.diagnostics()` 确认前后端构建身份。`matched` 只证明前后端一致，功能仍需实际操作。

## 桌面回归按项目规则执行

将 `CLAUDE.md` 的“必须保持的行为”转换成本次操作清单，覆盖保存与保存并发送的区别、重开会话后的持久化、附件/引用、助手编辑与版本、输入法/快捷键、会话切换与明暗主题。检查显示、数据与模型调用行为，不只确认按钮能点击。

使用独立测试会话；涉及请求模型、分支或会话修改时按实际授权进行。首次打开需等待历史加载是现有已接受限制，不默认纳入本次优化。

目标桌面无法操作时，向维护者交付实际待验收步骤和预期结果，收到反馈后补齐记录。项目进度和已验证范围写入 `log/README.md` 与当天日志。

## 发版时的账号操作

发版另按 `docs/发布指南.md` 执行，以下是实际遇到过的环节：

- `gh` 与 `npm` 登录、npm 发布的两步验证都由账号持有人在官方网页完成。需要交互的命令放在维护者可见的终端里运行（例如桌面应用的终端面板），不要在后台运行：后台的 `npm publish` 会因 `EOTP` 失败，且确认链接在输出中被隐去。
- `gh auth login --web` 显示一次性码后，要在终端按 Enter 才开始轮询授权结果；只在网页授权而不按 Enter，登录不会完成。
- npm 发布后 CLI 缓存可能仍显示旧 dist-tag，直接请求 `https://registry.npmjs.org/<包名>` 核实。
- 社区目录：条目只改自己的 `data/plugins/sh1robana__dsh-plugin-message-edit.yml`（通常只有 `tarball` 一行），不手工编辑或重新生成 README；首次收录合并后，更新需从上游最新 main 新开分支和 PR。
