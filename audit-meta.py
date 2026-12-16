"""Read only project paths and thread timestamps. Never select conversation text."""
import json
import sqlite3
import sys
import tomllib
from pathlib import Path

request = json.load(sys.stdin)
out = {"activity": [], "trusted": [], "errors": []}
try:
    config = tomllib.loads(request["toml"])
    for root, entry in config.get("projects", {}).items():
        if entry.get("trust_level") == "trusted":
            out["trusted"].append(root)
except (ValueError, AttributeError):
    out["errors"].append("Codex TOML")

if "change" in request:
    # Check the entire parsed document, including unrelated sections.
    config["projects"][request["change"]]["trust_level"] = "untrusted"
    print(json.dumps(config == tomllib.loads(request["next"])))
    sys.exit()

for agent, file, wal in request["files"]:
    try:
        db = sqlite3.connect(Path(file).as_uri() + ("?mode=ro" if wal else "?mode=ro&immutable=1"), uri=True, timeout=1)
        try:
            db.execute("PRAGMA trusted_schema=OFF")
            if agent == "codex":
                sql = "SELECT cwd, max(updated_at) FROM threads GROUP BY cwd LIMIT 5001"
            else:
                columns = {row[1] for row in db.execute("PRAGMA table_info(conversation_summaries)")}
                field = "updated_at" if "updated_at" in columns else "NULL"
                sql = f"SELECT workspace_uris, max({field}) FROM conversation_summaries GROUP BY workspace_uris LIMIT 5001"
            for i, (value, stamp) in enumerate(db.execute(sql)):
                if i == 5000:
                    out["errors"].append(agent)
                    break
                if not isinstance(value, str) or len(value) > 16384:
                    continue
                roots = [value] if agent == "codex" else json.loads(value)
                if isinstance(roots, list):
                    for root in roots:
                        if isinstance(root, str):
                            out["activity"].append([agent, root, stamp if isinstance(stamp, int) else None])
        finally:
            db.close()
    except (ValueError, sqlite3.Error, OSError):
        out["errors"].append(agent)
print(json.dumps(out))
