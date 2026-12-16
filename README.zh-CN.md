<p align="center"><img src="assets/agentpass-shield.svg" width="88" alt="AgentPass"></p>
<h1 align="center">AgentPass</h1>
<p align="center"><strong>查找 Claude Code、Codex 和 Antigravity 遗留的目录授权，批量回收不再需要的权限。</strong></p>
<p align="center"><a href="README.md">English</a>　·　<b>简体中文</b></p>
<p align="center"><a href="#全局权限审计与回收">全局权限审计与回收</a>　·　<a href="#快速开始">快速开始</a>　·　<a href="#配置权限">配置权限</a>　·　<a href="docs/guide.md">使用指南</a>　·　<a href="LICENSE">MIT</a></p>

## 全局权限审计与回收

项目删了，客户端里还留着信任记录吗？打开 **权限回收 → 全局权限审计**，就能一起检查 AgentPass 管理的规则和客户端原生记录，包括使用 AgentPass 之前就存在的授权。

<p align="center"><img src="assets/audit.png" width="760" alt="全局审计筛选不存在的目录，显示可批量回收和需在客户端核对的记录。所有路径已遮挡。"></p>

*本机实拍，路径已遮挡。筛选出 7 条记录，3 条可勾选。同一目录可能在多个客户端留下记录。*

1. **找出旧授权。** 按路径、厂商、目录不存在或父目录覆盖筛选。也可查看 30、60、90 天未见线程更新的目录。活动时间未知的记录单独列出。
2. **核对回收范围。** 可批量撤销托管规则、移除明确的 Claude 用户级或 Antigravity 命令行目录允许规则，或取消受支持的 Codex 项目信任。标有「请在客户端核对」的记录需在对应客户端处理。
3. **逐项确认。** 每次变更前备份相关规则或信任值到 `~/.agentpass/revoked-*.json`，供手动恢复。取消或出错会停止后续操作，已完成的变更保留。

> [!IMPORTANT]
> 审计只读扫描已知配置和线程元数据，包括已归档的 Codex 线程，不自动清理。历史记录不能证明当前仍有访问权限。取消 Codex 项目信任会将其设为 `untrusted`，可能停用项目限制。移除禁止或询问规则也可能扩大权限。请检查父目录、全局配置和桌面端信任，并在新线程中验证。

## 快速开始

需要 **Node.js 22+ 和 Python 3.11+**。macOS 使用 `python3`，Windows 预览版使用 PATH 中的 `python.exe`。无需安装 npm 依赖。

```sh
git clone https://github.com/bakboem/AgentPass.git
cd AgentPass
node server.cjs
```

打开 [本机工作台](http://127.0.0.1:4318/)。界面默认使用英文，在右上角或回收窗口的语言菜单中选择 **中文**，浏览器会记住选择。用 `PORT` 更换端口，按 `Ctrl+C` 停止服务。

## 通用 Skill

在本机可信的 AgentPass 仓库目录里运行一次安装命令。

```sh
node install-skill.cjs
```

[Codex](https://developers.openai.com/codex/skills/) 和 [Antigravity](https://antigravity.google/docs/skills/) 使用 `~/.agents/skills/agentpass`，[Claude Code](https://code.claude.com/docs/en/skills) 使用 `~/.claude/skills/agentpass`。两个入口都指向仓库里的同一份 [SKILL.md](skills/agentpass/SKILL.md)。请保留仓库并在更新前检查变更。安装程序不会覆盖已有的同名 Skill。如果客户端还没发现 Skill，请重新加载客户端。

> 用 AgentPass 对比当前项目里三家 Agent 的目录权限，预览 Codex 严谨方案，先不要写入。

调用时会复用本机服务，未运行时才在后台启动，默认地址为 `127.0.0.1:4318`。不会设置开机自启。自定义端口时，客户端的 `AGENTPASS_PORT` 应和服务的 `PORT` 一致。纯云端会话无法直接访问本机服务。变更需要用户明确提出并在系统弹窗中确认。涉及移除已有规则的调整，请在控制台核对。

### Windows 预览版

请使用普通用户账号、Windows PowerShell 5.1 和用户目录内的本地项目。安装使用目录联接，服务会核对文件所有者和记录目录的访问控制列表。网络路径和重定向目录不受支持。进程识别为近似结果，暂不从 Windows 进程推断线程锁或工作目录，请手动选择项目。启动 CLI 仅支持原生 `.exe`。请在客户端核实规则，尤其留意 PowerShell 会话中的 Bash 规则。

## 配置权限

![AgentPass 本机状态与目录列表，项目名称及路径已遮挡](assets/dashboard.png)

*真实工作台截图，已遮挡目录名和本机路径。App 与 CLI 分别显示在线状态，点击目录可查看对应规则。*

1. **选择目录**，确认项目根目录。已检测到的会话按目录精确匹配，每 5 秒刷新。
2. **添加 Agent**，选择客户端和预授权方案。可以逐项调整命令规则，展开预览查看写入位置和变化。
3. **核对并确认**。在系统弹窗中检查路径与规则。之后可在目录内调整或撤销 AgentPass 添加的规则。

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
- 配置写入各客户端使用的文件。核对和撤销记录保存在 `~/.agentpass/`。
- 服务监听 `127.0.0.1`，管理接口没有本机用户认证。仅在可信的单用户电脑 上运行，请勿转发端口。
- 开源版使用内置标识。可在本机添加有权使用的[客户端图标](docs/guide.md#图标来源)。

macOS 运行 `node --test *.test.cjs`，Windows 运行 `node --test platform.test.cjs`。可选的 Codex 沙箱集成测试默认跳过。

[权限核对方法](CLI-PERMISSIONS.md) · [参与开发](CONTRIBUTING.md) · [MIT 许可证](LICENSE)
