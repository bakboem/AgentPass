<p align="center"><img src="assets/agentpass-shield.svg" width="88" alt="AgentPass"></p>
<h1 align="center">Do you know which projects your AI agents can still access?</h1>
<p align="center"><strong>AgentPass</strong> helps you audit folder permissions across Claude Code, Codex and Antigravity and revoke grants in batches.</p>
<p align="center"><b>English</b>　·　<a href="README.zh-CN.md">简体中文</a></p>
<p align="center"><a href="#global-audit-and-revocation">Global audit and revocation</a>　·　<a href="#quick-start">Quick start</a>　·　<a href="#configure-access">Configure access</a>　·　<a href="#local-data-and-security">Security</a>　·　<a href="LICENSE">MIT</a></p>

## Global audit and revocation

The project shipped, but the code is still on your laptop. You might remember giving Claude access and forget that Codex also trusts the folder, or that a parent folder has its own grant.

### See where access comes from

Open **Revoke access → Global audit** and filter by project path or provider. Review AgentPass rules alongside native client records, including grants that predate AgentPass. Choose **Parent coverage** to find folders that may still provide access after you revoke a project's own rules.

<p align="center"><img src="assets/global-audit-en.png" width="760" alt="Global audit showing managed Claude Code rules, desktop trust records and parent folder warnings. Paths redacted."></p>

*Live capture with paths redacted. One project can have several records. Even after selecting a managed rule, check desktop trust separately in the client.*

### Revoke grants you no longer need

1. **Choose projects.** Start with completed or paused work. Filter for folders with no observed thread updates in 30, 60 or 90 days. Unknown activity has a separate filter.
2. **Review the batch.** Select managed rules to revoke. You can also remove explicit folder allows from Claude user settings or Antigravity CLI, or withdraw supported Codex project trust. Follow the instructions on entries marked **Review in client**.
3. **Confirm each change.** AgentPass backs up the relevant rules or trust values to `~/.agentpass/revoked-*.json` for manual recovery. Canceling or encountering an error stops the batch and preserves completed changes.

> [!IMPORTANT]
> The read-only audit scans known settings and thread metadata, including archived Codex threads. Records alone cannot prove current access. Thread updates do not measure last access. Setting Codex trust to `untrusted` can disable project restrictions, and removing deny or ask rules can increase access. Check global settings and verify in a new thread.

<details>
<summary>Optional cleanup for missing folders</summary>

Select **Missing folder** to review records for moved or deleted projects. Check for temporarily disconnected drives before removing anything. AgentPass never cleans up records automatically.

<img src="assets/audit-en.png" width="680" alt="Missing folder filter with local paths redacted.">

</details>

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

![AgentPass dashboard with project names and paths redacted](assets/dashboard-en.png)

*Live dashboard capture with folder names and local paths redacted. App and CLI activity appear separately. Open a folder to inspect its rules.*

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

## Local data and security

- Default checks are read-only. AgentPass does not dispatch tasks or read conversations. You can request an interactive CLI launch in Terminal.
- Rules go into client configuration files. AgentPass stores verification and rollback records in `~/.agentpass/`.
- The service binds to `127.0.0.1` without local user authentication. Run only on a trusted single-user computer. Do not forward the port.
- The public build includes generic client icons. To customize them locally, use images you have rights to at `icons/agy.png`, `icons/claude.png` and `icons/codex.png`.

Run `node --test *.test.cjs` on macOS or `node --test platform.test.cjs` on Windows. The optional Codex sandbox integration test is skipped by default.

[Detailed guide (中文)](docs/guide.md) · [CLI checks (中文)](CLI-PERMISSIONS.md) · [Contributing (中文)](CONTRIBUTING.md) · [MIT license](LICENSE)
