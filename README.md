# dsh-plugin-message-edit

让 DeepSeek Harness 桌面端的历史消息像输入框一样可以修改，支持正文、附件、文件引用和模型设置。

## 作用

- **用户消息「保存」**：在原会话修改正文和附件，保留已有回复与后续对话，不再次请求模型。
- **用户消息「保存并发送」**：携带修改后的内容创建新分支，重新请求模型；原会话可以切回。
- **附件和引用**：通过「+」、粘贴或拖入添加文件，支持移除和替换；图片点击放大，普通文件和蓝色文件引用使用系统默认程序打开。
- **编辑与重试**：编辑助手回复或思考、重生成最后回复、重试历史回合；通过 Timeline 查看记录、切换版本。
- **完整编辑框**：支持 `@` 文件与会话引用、权限、模型和推理等级选择，以及取消编辑的二次确认。

`0.3.6` 适配 DSH **`0.3.0-rc.4`**，详见 [更新记录](CHANGELOG.md)。兼容声明为 `0.2.0-rc.2`、`0.2.1-rc.1`、`0.2.1-rc.2`、`0.2.1-rc.5`、`0.2.2-rc.5`，以及 0.3.0 版本线 `>=0.3.0-rc.2 <0.3.1-0`（其后的 rc 与正式版会直接加载）；其中已完成桌面验证的为 `0.2.0-rc.2`、`0.2.1-rc.1`、`0.2.1-rc.5`、`0.2.2-rc.5`、`0.3.0-rc.2`、`0.3.0-rc.4`，`0.2.1-rc.2` 已通过自动检查、本地原生读取及浏览器演示验证，完整桌面回归记录待补齐。未声明的 `0.2.1-rc.3`、`0.2.1-rc.4` 会被宿主拒绝。`0.3.5` 及更早版本未声明 `0.3.0-rc.4`，在该版本上会被跳过加载，请升级到 `0.3.6`。首次打开会话时请等待历史消息加载完成。

源码已适配 DSH **`0.4.0-rc.1`**（兼容声明加入 `>=0.4.0-rc.1 <0.5.0-0`，所有 0.4.x 会直接加载，0.5 起不兼容），桌面验收通过前不视为已验证；`0.3.6` 及更早发行包未声明 0.4，在该版本上会被跳过加载。

安装新版不会自动修复已损坏的历史文件。遇到历史加载失败时请保留原件，先备份再单独恢复。

![用户消息编辑示例](docs/screenshots/editor-light.jpg)

*截图来自本地示例页面，使用演示内容。*

## 使用方法

### 安装

使用 GitHub Release 的 `0.3.6` 预构建安装包：

```sh
dsh plugin --profile desktop add -w https://github.com/sh1robana/dsh-plugin-message-edit/releases/download/v0.3.6/dsh-plugin-message-edit-0.3.6.tgz
```

Windows 桌面端没有全局 `dsh` 命令时，使用安装目录里的 CLI，按实际安装位置修改路径：

```powershell
& 'D:\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop add -w https://github.com/sh1robana/dsh-plugin-message-edit/releases/download/v0.3.6/dsh-plugin-message-edit-0.3.6.tgz
```

也可通过 npm 安装同一版本：

```sh
dsh plugin --profile desktop add -w @sh1robana/dsh-plugin-message-edit@0.3.6
```

**安装后保存工作，彻底退出 DSH，再重新启动。** 如果已安装旧的 `dsh-message-edit` 或其他消息编辑插件，请先停用，避免重复按钮和接口冲突。迁移本项目旧版时，可先执行 `dsh plugin --profile desktop remove -w dsh-message-edit`。

### 编辑

1. 打开已有会话，点击消息操作栏的编辑按钮，或进入 **Timeline** 选择消息。
2. 修改正文；点击 **「+」** 添加文件，也可以直接粘贴、拖入。点击附件的 **「×」** 移除，点击图片查看大图。
3. 需要时修改权限、模型或推理等级，然后选择 **「保存」** 或 **「保存并发送」**。
4. 点击 **「取消」**，在「是否确认取消编辑」中选择「是」放弃修改，选择「否」继续编辑。

用户编辑框快捷键：`Ctrl+S` 仅保存，`Enter` 保存并发送，`Shift+Enter` 换行；输入法组字时不会提交。

助手消息编辑会创建新版本。版本切换不会撤销已经执行的文件修改或命令；被压缩移出模型上下文的用户消息无法原地保存，可使用「保存并发送」。

## 贡献与致谢

- **[shirobana](https://github.com/sh1robana)**：需求设计、桌面验收与项目维护。
- **Codex（OpenAI AI 编程助手）**：协作完成兼容适配、功能实现、测试和文档。
- **Claude（Anthropic AI 编程助手，经 Claude Code）**：协作完成 DSH `0.2.1-rc.5`、`0.3.0-rc.2`、`0.3.0-rc.4`、`0.4.0-rc.1` 的接口取证、兼容适配、测试与安装验证。

基于 [Moeblack/dsh-message-edit](https://github.com/Moeblack/dsh-message-edit) 继续开发；感谢 [DDDMUC/dsh-edit-turn](https://github.com/DDDMUC/dsh-edit-turn) 的设计参考、DeepSeek Harness 的插件接口与构建预设，以及 [dsh-market](https://github.com/dsh-market/dsh-market)、[awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 社区的发布文档。

以 MIT 许可发布。来源与许可见 [NOTICE.md](NOTICE.md) 和 [LICENSE](LICENSE)；开发与发布步骤见 [发布指南](docs/发布指南.md)。

维护源码时先阅读仓库根目录的 `CLAUDE.md` 和 `log/README.md`；开发过程记录在 `log/` 的日期日志中。

DSH 更新后，可使用仓库内的 `dsh-plugin-upgrade` Skill 进行插件适配，见 [使用方式](docs/DSH升级适配Skill使用.md)。
