# 在线 CLI 权限能查到哪一步

核对范围为本地已经运行的交互式 CLI。AgentPass 只读取当前状态，不接管终端、不恢复线程、不派发任务。以下是官方文档和公开协议的核对结果，具体客户端版本可能有差异。

## Antigravity CLI

- [权限面板](https://antigravity.google/docs/cli/commands/permissions/) 支持在当前终端输入 `/permissions`，按 Project、Shared、Global 查看 allow、deny、ask。Project 需要打开项目。面板展示各范围配置，单看某个范围不足以证明某项操作最终会被允许。
- [CLI 命令参考](https://antigravity.google/docs/cli/reference/) 说明 `--settings` 可以只覆盖这一次会话的设置。[执行模式](https://antigravity.google/docs/cli/modes/) 也可以在会话中切换。未找到可按在线 PID 导出合并后有效权限的子命令。启动 `agy acp` 会启动协议服务，不能用于证明另一个既有终端的状态。
- [Hooks](https://antigravity.google/docs/hooks/) 中的 PreToolUse 针对单次工具调用。权限覆盖字段是钩子可返回的控制指令，不能当作已授权清单。

## Claude Code

- [权限面板](https://code.claude.com/docs/en/permissions) 支持用 `/permissions` 查看规则及来源文件。只查看时无需编辑规则。
- [CLI 参考](https://code.claude.com/docs/en/cli-reference) 中的 `claude agents --json` 列出活跃会话，文档未承诺返回逐项有效权限。AgentPass 没有执行该命令，也不会加上包含已结束会话的 `--all`。
- [Hooks](https://code.claude.com/docs/en/hooks) 的事件可带有 session_id 和 permission_mode。它们能说明事件发生时的模式，无法证明之后的模式或所有命令的审批结果。

## Codex CLI

- [CLI 命令](https://learn.chatgpt.com/docs/developer-commands?surface=cli) 中 `/status` 能查看当前审批策略和可写目录。`/permissions` 可以切换策略，带参数执行会改变状态。
- [App Server](https://learn.chatgpt.com/docs/app-server) 需要连接到对应的服务实例。`thread/loaded/list` 列出该实例内存中的线程 ID。`thread/read` 返回 [Thread](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/schema/typescript/v2/Thread.ts) 元数据和状态，未提供完整的权限判定。`config/read` 解析磁盘配置，`permissionProfile/list` 列出可选配置。
- [ThreadResumeResponse](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/schema/typescript/v2/ThreadResumeResponse.ts) 包含审批策略和沙箱信息，但 `thread/resume` 会重新打开线程，AgentPass 不用它做只读探测。[Hooks](https://learn.chatgpt.com/docs/hooks) 可提供部分事件发生时的 permission_mode。

## 判断边界

「未检测到 CLI」只说明本次扫描没有识别到相关进程。「未匹配到项目」只说明已有的工作目录证据不足。识别到进程、会话、启动参数或配置文件均不能证明某条授权已经生效。若以后接入运行时接口，需将同一会话、目录、权限范围和当前结果逐项匹配，才可报告已生效或不一致。当前版本没有安装钩子或自动执行面板命令。

## Antigravity App 与 CLI 的区别

[App 权限预设](https://antigravity.google/docs/agent-settings/) 可在输入框中切换当前对话的模式，也可以在 Settings → Projects 为项目设置默认值。Auto 会评估沙箱之外的命令，风险较高的操作仍可能请求审批。[App 命令规则](https://antigravity.google/docs/permissions/?tab=app) 可以匹配命令前缀，复合命令还涉及其他子命令的审批。

AgentPass 的 Antigravity 目录预授权只修改 CLI 用户配置的文件规则。核对窗口展示本工具管理的逐条规则与磁盘比对结果，无法据此判断 App 是否会放行某条命令。工作台只按持有会话锁的在线进程对应的会话 ID 查询 App 本机数据库中的目录字段，不代替用户确认审批。

### App 项目预授权（实验性）

单独的「App 项目预授权」入口按真实目录匹配 App 已登记的单资源项目。只读检查 `~/.gemini/config/config.json` 中的 `userSettings.globalPermissionGrants`，仅在用户确认后修改 `~/.gemini/config/projects/<UUID>.json` 的 `permissionGrants.permissionGrants.allow`。不创建项目，不改变预设、沙箱或全局设置。共享该配置的 CLI 也可能受到影响。

规则格式参考本机 App 2.41.1 的项目结构和 [Antigravity CLI 公开问题 #627](https://github.com/google-antigravity/antigravity-cli/issues/627) 的配置样例。该样例涉及 CLI，无法证明 App 对外部写入提供兼容保证。未验证运行中 App 的热加载。App 保存项目时可能覆盖外部修改，请在 Settings → Projects 复核。

### Antigravity App 项目审批模式

「添加 Agent」中选择 Antigravity 的「仅 App」或「App + CLI」，可查看全局预设与项目默认值。保持原选项不会修改模式。「跟随全局」移除项目覆盖，后续全局调整也可能影响该项目。Turbo 或切换为继承全局 Turbo 需要额外勾选风险确认。App 配置撤销会一并恢复本工具修改前的模式和移除本工具新增的命令规则。当前会话可另行覆盖，工作台不读取会话正文或代替用户批准等待中的请求。

本机 2.41.1 的项目字段为 `settings.permissionPreset`，使用沙箱默认值 DEFAULT 表示 Request Review，另支持 AUTO 和 TURBO。此为实验性磁盘配置编辑，未确认官方对外部写入的兼容性和热加载行为。写入后应在 Settings → Projects 核对。参见 [官方审批模式说明](https://antigravity.google/docs/agent-settings/)。
