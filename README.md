<p align="center"><img src="assets/agentpass-shield.svg" width="88" alt="AgentPass"></p>
<h1 align="center">AgentPass</h1>
<p align="center"><strong>Manage Claude Code, Codex and Antigravity permissions by project folder on macOS.</strong></p>
<p align="center"><b>English</b>　·　<a href="README.zh-CN.md">简体中文</a></p>
<p align="center"><a href="#quick-start">Quick start</a>　·　<a href="#configure-access">Configure access</a>　·　<a href="#local-data-and-security">Security</a>　·　<a href="LICENSE">MIT</a></p>

![AgentPass dashboard with project names and paths redacted](assets/dashboard-en.png)

*Live dashboard capture with folder names and local paths redacted. App and CLI activity appear separately. Open a folder to inspect its rules.*

## Quick start

Requires **macOS, Node.js 22+ and Python 3.11+** available as `python3`. No npm packages required.

```sh
git clone https://github.com/bakboem/AgentPass.git
cd AgentPass
node server.cjs
```

Open the [local dashboard](http://127.0.0.1:4318/). English is the default. Select **中文** in the top right to switch to Simplified Chinese. Your browser remembers the choice. Set `PORT` to use another port. Press `Ctrl+C` to stop the server.

## Configure access

1. **Choose a folder** and verify the project root. AgentPass matches sessions by exact folder and refreshes every five seconds.
2. **Add an agent** and choose a client and preset. Adjust individual command rules and expand the preview to inspect files and changes.
3. **Review and confirm** the paths and rules in the macOS prompt. You can edit or revoke AgentPass rules from the project view later.

<p align="center"><img src="assets/permissions-en.png" width="620" alt="Codex permission preview with ls set to Always ask and the local path hidden"></p>

| Client | Controls | What to check |
| --- | --- | --- |
| Claude Code | Project file and command rules with Allow, Always ask and Deny | Confirm folder trust separately in Claude App. |
| Codex | Project sandbox and command prefixes with Allow, Always ask and Deny | Existing threads may retain old rules. Verify in a new thread. Automatic review may skip prompts. |
| Antigravity | CLI folder access and experimental App project approval modes and command prefixes | CLI file permissions and App command approvals are separate. Some project settings may be shared. |

> [!IMPORTANT]
> **Settings saved** means AgentPass found the rules on disk. Check the actual thread to see what loaded. Approval prompts also depend on the client, review mode and organization policies.

## Local data and security

- Default checks are read-only. AgentPass does not dispatch tasks or read conversations. You can request an interactive CLI launch in Terminal.
- Rules go into client configuration files. AgentPass stores verification and rollback records in `~/.agentpass/`. Revocation targets only the rules it manages.
- The service binds to `127.0.0.1` without local user authentication. Run only on a trusted single-user Mac. Do not forward the port.
- The public build includes generic client icons. To customize them locally, use images you have rights to at `icons/agy.png`, `icons/claude.png` and `icons/codex.png`.

Run `node --test *.test.cjs` to test. The optional Codex sandbox integration test is skipped by default.

[Detailed guide (中文)](docs/guide.md) · [CLI checks (中文)](CLI-PERMISSIONS.md) · [Contributing (中文)](CONTRIBUTING.md) · [MIT license](LICENSE)
