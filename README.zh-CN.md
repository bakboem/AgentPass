<p align="center"><img src="assets/agentpass-shield.svg" width="88" alt="AgentPass"></p>
<h1 align="center">AgentPass</h1>
<p align="center"><strong>在 Mac 上按项目目录管理 Claude Code、Codex 和 Antigravity 的权限。</strong></p>
<p align="center"><a href="README.md">English</a>　·　<b>简体中文</b></p>
<p align="center"><a href="#快速开始">快速开始</a>　·　<a href="#配置权限">配置权限</a>　·　<a href="docs/guide.md">使用指南</a>　·　<a href="LICENSE">MIT</a></p>

![AgentPass 本机状态与目录列表，项目名称及路径已遮挡](assets/dashboard.png)

*真实工作台截图，已遮挡目录名和本机路径。App 与 CLI 分别显示在线状态，点击目录可查看对应规则。*

## 快速开始

需要 **macOS、Node.js 22+ 和 Python 3.11+**（命令为 `python3`）。无需安装 npm 依赖。

```sh
git clone https://github.com/bakboem/AgentPass.git
cd AgentPass
node server.cjs
```

打开 [本机工作台](http://127.0.0.1:4318/)。界面默认使用英文，点击右上角 **中文** 切换到简体中文，浏览器会记住选择。用 `PORT` 更换端口，按 `Ctrl+C` 停止服务。

## 配置权限

1. **选择目录**，确认项目根目录。已检测到的会话按目录精确匹配，每 5 秒刷新。
2. **添加 Agent**，选择客户端和预授权方案。可以逐项调整命令规则，展开预览查看写入位置和变化。
3. **核对并确认**。在 macOS 弹窗中检查路径与规则。之后可在目录内调整或撤销 AgentPass 添加的规则。

<p align="center"><img src="assets/permissions.png" width="620" alt="Codex 项目权限预览，ls 设为每次询问，路径已遮挡"></p>

| 客户端 | 可以配置 | 需要留意 |
| --- | --- | --- |
| Claude Code | 项目文件与命令规则，支持允许、每次询问、禁止 | Claude App 的目录信任需要在 App 内确认。 |
| Codex | 项目沙箱与命令前缀，支持允许、每次询问、禁止 | 旧线程可能沿用之前的规则，建议新建线程核对。自动审批可能不弹窗。 |
| Antigravity | CLI 目录读写，实验性 App 项目审批模式与命令前缀 | CLI 文件授权与 App 命令审批分开管理。部分项目配置可能共享。 |

> [!IMPORTANT]
> **配置已写入**表示在磁盘上核对到了规则。当前线程是否加载、命令是否弹窗，还取决于客户端、审批模式和组织策略。请在实际会话中验证。

## 本机数据与安全

- 默认只读检测。AgentPass 不派发任务，不读取对话内容。可手动请求在终端启动 CLI。
- 配置写入各客户端使用的文件。核对和撤销记录保存在 `~/.agentpass/`。撤销仅处理本工具管理的规则。
- 服务监听 `127.0.0.1`，管理接口没有本机用户认证。仅在可信的单用户 Mac 上运行，请勿转发端口。
- 开源版使用内置标识。可在本机添加有权使用的[客户端图标](docs/guide.md#图标来源)。

运行 `node --test *.test.cjs` 执行测试。可选的 Codex 沙箱集成测试默认跳过。

[权限核对方法](CLI-PERMISSIONS.md) · [参与开发](CONTRIBUTING.md) · [MIT 许可证](LICENSE)
