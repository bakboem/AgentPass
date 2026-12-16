<p align="center"><img src="assets/agentpass-shield.svg" width="88" alt="AgentPass"></p>
<h1 align="center">AgentPass</h1>
<p align="center"><strong>Manage Claude Code, Codex and Antigravity permissions by project folder on macOS and Windows.</strong></p>
<p align="center"><b>English</b>　·　<a href="README.zh-CN.md">简体中文</a></p>
<p align="center"><a href="#quick-start">Quick start</a>　·　<a href="#configure-access">Configure access</a>　·　<a href="#local-data-and-security">Security</a>　·　<a href="LICENSE">MIT</a></p>

![AgentPass dashboard with project names and paths redacted](assets/dashboard-en.png)

*Live dashboard capture with folder names and local paths redacted. App and CLI activity appear separately. Open a folder to inspect its rules.*

## Quick start

Use **Node.js 22+ and Python 3.11+** on macOS or Windows (experimental). Put `python3` on PATH for macOS or `python.exe` for Windows. No npm packages required.

```sh
git clone https://github.com/bakboem/AgentPass.git
cd AgentPass
node server.cjs
```

Open the [local dashboard](http://127.0.0.1:4318/). English is the default. Choose **中文** from the language menu in the header or the revocation dialog. Your browser remembers the choice. Set `PORT` to use another port. Press `Ctrl+C` to stop the server.

## Shared agent skill

From a trusted AgentPass checkout, run this once on the local machine.

```sh
node install-skill.cjs
```

[Codex](https://developers.openai.com/codex/skills/) and [Antigravity](https://antigravity.google/docs/skills/) discover the skill through `~/.agents/skills/agentpass`. [Claude Code](https://code.claude.com/docs/en/skills) uses `~/.claude/skills/agentpass`. Both links point to the same [SKILL.md](skills/agentpass/SKILL.md). Keep the checkout in place and review updates before pulling. The installer leaves conflicting entries untouched. Reload the client if the skill is missing.

> Use AgentPass to compare permissions for this project. Preview the strict Codex preset without applying it.

The helper reuses the local server or starts it on demand at `127.0.0.1:4318`. It runs in the background without a login item. For a custom port, match `AGENTPASS_PORT` in the client to the server's `PORT`. A cloud-only session cannot reach your local machine. Changes require an explicit request and a native confirmation. Review any removal of existing rules in the dashboard.

### Windows preview

Use a standard user account, Windows PowerShell 5.1 and a local project under your profile. The installer uses directory junctions. The service checks Windows file ownership and ledger ACLs. Network paths and redirected projects are excluded. Process detection is approximate. Select the exact folder manually because Windows process discovery does not resolve thread locks or working folders. CLI launch supports native `.exe` files only. Verify rules in the client, especially Bash rules in PowerShell sessions.

## Configure access

1. **Choose a folder** and verify the project root. AgentPass matches sessions by exact folder and refreshes every five seconds.
2. **Add an agent** and choose a client and preset. Adjust individual command rules and expand the preview to inspect files and changes.
3. **Review and confirm** the paths and rules in the system prompt. You can edit or revoke AgentPass rules from the project view later.

<p align="center"><img src="assets/permissions-en.png" width="620" alt="Codex permission preview with ls set to Always ask and the local path hidden"></p>

| Client | Controls | What to check |
| --- | --- | --- |
| Claude Code | Project file and command rules with Allow, Always ask and Deny | Confirm folder trust separately in Claude App. |
| Codex | Project sandbox and command prefixes with Allow, Always ask and Deny | Existing threads may retain old rules. Verify in a new thread. Automatic review may skip prompts. |
| Antigravity | CLI folder access and experimental App project approval modes and command prefixes | CLI file permissions and App command approvals are separate. Some project settings may be shared. |

> [!IMPORTANT]
> **Settings saved** means AgentPass found the rules on disk. Check the actual thread to see what loaded. Approval prompts also depend on the client, review mode and organization policies.

## Revoke access

Open **Revoke access** to review managed projects, including offline ones. Filter by path or provider, select one or more entries, and review the impact. Each change requires system confirmation. Canceling or encountering an error stops the batch and preserves completed changes.

Choose **Global audit** to include native trust and permission records. Filter for missing folders, parent coverage, unknown activity, or no observed thread updates for 30, 60 or 90 days. The scan reads known local settings and thread metadata, including archived Codex threads. History alone does not establish permission. Results are partial and never trigger automatic cleanup.

After confirmation, the audit can remove exact Claude user or Antigravity CLI folder allows and change supported Codex project trust entries to `untrusted`. This can disable project restrictions and does not block file access. Other records include instructions for review in the client. The center saves removed rules or previous trust settings in `~/.agentpass/revoked-*.json` for manual recovery.
Removing an ask, deny or sandbox rule can **increase access**. Check parent folders, global settings and App trust separately. Existing threads may retain previous permissions. For Codex, verify in a new thread.

## Local data and security

- Default checks are read-only. AgentPass does not dispatch tasks or read conversations. You can request an interactive CLI launch in Terminal.
- Rules go into client configuration files. AgentPass stores verification and rollback records in `~/.agentpass/`.
- The service binds to `127.0.0.1` without local user authentication. Run only on a trusted single-user computer. Do not forward the port.
- The public build includes generic client icons. To customize them locally, use images you have rights to at `icons/agy.png`, `icons/claude.png` and `icons/codex.png`.

Run `node --test *.test.cjs` on macOS or `node --test platform.test.cjs` on Windows. The optional Codex sandbox integration test is skipped by default.

[Detailed guide (中文)](docs/guide.md) · [CLI checks (中文)](CLI-PERMISSIONS.md) · [Contributing (中文)](CONTRIBUTING.md) · [MIT license](LICENSE)
