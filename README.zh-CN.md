<p align="center"><img src="assets/agentpass-shield.svg" width="88" alt="AgentPass"></p>
<h1 align="center">你知道你的 AI Agent 现在还能访问哪些项目吗？</h1>
<p align="center"><strong>AgentPass</strong> 帮你审计 Claude Code、Codex 和 Antigravity 的目录权限，批量回收不再需要的授权。</p>
<p align="center"><a href="README.md">English</a>　·　<b>简体中文</b></p>
<p align="center"><a href="#全局权限审计与回收">全局权限审计与回收</a>　·　<a href="#快速开始">快速开始</a>　·　<a href="#配置权限">配置权限</a>　·　<a href="docs/guide.md">使用指南</a>　·　<a href="LICENSE">MIT</a></p>

## 全局权限审计与回收

项目交付了，代码还在电脑上。你可能记得给 Claude 开过权限，却忘了 Codex 也信任这个目录，或者某个客户端还保留着父目录的授权。

### 先查清授权来源

打开 **权限回收 → 全局权限审计**，按项目路径或厂商筛选。你可以同时查看 AgentPass 管理的规则和客户端原生记录，包括安装 AgentPass 之前留下的授权。选择 **父目录覆盖**，检查回收单个项目的权限后，还可能通过哪些上级目录访问它。

<p align="center"><img src="assets/global-audit.png" width="760" alt="全局权限审计列出 Claude Code 托管规则、桌面端信任和父目录覆盖提示，已遮挡所有路径。"></p>

*本机实拍，路径已遮挡。同一个项目可能对应多条记录。勾选托管规则后，仍需在客户端核对桌面端信任。*

### 再回收不需要的权限

1. **挑选项目。** 可按 30、60、90 天未见线程更新筛选，优先检查已交付或暂停维护的项目。更新时间未知的记录单独列出。
2. **核对影响。** 批量勾选要撤销的托管规则。也可以移除明确的 Claude 用户级或 Antigravity 命令行目录允许规则，或取消受支持的 Codex 项目信任。标有「请在客户端核对」的记录需在对应客户端处理。
3. **逐项确认。** 每次变更前，AgentPass 将相关规则或信任值备份到 `~/.agentpass/revoked-*.json`，供手动恢复。取消或出错会停止后续操作，已完成的变更保留。

> [!IMPORTANT]
> 全局审计只读扫描已知配置和线程元数据，包括已归档的 Codex 线程。记录不能证明当前仍可访问，线程更新时间也不等于最后访问时间。将 Codex 项目设为 `untrusted` 可能停用项目限制，移除禁止或询问规则也可能扩大权限。回收后请检查全局配置，并在新线程中验证。

<details>
<summary>辅助功能 · 清理失效目录的残留记录</summary>

选择「目录不存在」，可查看已删除或移动的项目留下的记录。先确认目录没有因外接硬盘断开等原因暂时不可用，再决定是否清理。AgentPass 不会自动删除记录。

<img src="assets/audit.png" width="680" alt="目录不存在筛选结果，路径已遮挡。">

</details>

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
