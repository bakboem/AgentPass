"""Return only display-safe fields from local settings, never full configurations."""
import json
import re
import sys
import tomllib
from pathlib import Path

NAME = re.compile(r'[A-Za-z0-9_@.-]{1,100}')

def load(file, root):
    if not file.exists():
        return {}
    if file.resolve() != file or not file.is_file() or file.stat().st_size > 1048576 or not file.is_relative_to(root):
        raise ValueError()
    with file.open('rb') as stream:
        return tomllib.load(stream) if file.suffix == '.toml' else json.load(stream)

def inventory(row):
    out = []
    def add(label, status, origin):
        out.append(dict(label=label, status=status, origin=origin))
    def tools(data, field, origin, prefix):
        for name, settings in data.get(field, {}).items():
            if not NAME.fullmatch(name):
                continue
            enabled = settings.get('enabled') if isinstance(settings,dict) else settings
            add(prefix+name, '已停用' if enabled is False else '已配置', origin)
    def rules(data, origin):
        for key, status in [('deny','拒绝'),('ask','需确认'),('allow','允许')]:
            for rule in data.get('permissions',{}).get(key,[]):
                name, _, value = rule.partition('(')
                if not NAME.fullmatch(name):
                    continue
                arg = value.removesuffix(')')
                if name in ('command','Bash'):
                    # Never return command arguments or environment assignments.
                    cmd = arg.split(' ',1)[0]
                    arg = (cmd if NAME.fullmatch(cmd) else '命令')+(' …' if ' ' in arg else '')
                elif name in ('read_url','WebFetch') and re.fullmatch(r'(domain:)?[a-zA-Z0-9.-]+',arg):
                    pass
                elif arg:
                    arg = '限定范围'
                add(name+(' · '+arg if arg else ''),status,origin)
    root = Path(row['root'])
    if not root.is_absolute() or root.resolve()!=root:
        raise ValueError()
    if row['agent']=='codex':
        origin='项目 / .codex/config.toml'
        data=load(root/'.codex/config.toml',root)
        for field in ['default_permissions','sandbox_mode','approval_policy']:
            val=data.get(field)
            if isinstance(val,str) and NAME.fullmatch(val):
                add(field+' · '+val,'已配置',origin)
        profile=data.get('permissions',{}).get(data.get('default_permissions',''),{})
        for folder,access in profile.get('filesystem',{}).items():
            if access not in ('read','write','deny'):
                continue
            name='项目目录' if folder==str(root) else '限定范围'
            if folder.startswith(str(root)+'/'):
                relative=folder[len(str(root))+1:]
                if NAME.fullmatch(relative) and not relative.startswith('.'):
                    name=relative
            add('目录 · '+name,{'read':'读取','write':'写入','deny':'拒绝'}[access],origin)
        network=profile.get('network',{}).get('enabled')
        if isinstance(network,bool):
            add('网络访问','允许' if network else '拒绝',origin)
        return out[:100]
    if row['agent']=='claude':
        for file in ['.claude/settings.json','.claude/settings.local.json','.mcp.json']:
            data=load(root/file,root)
            origin='项目 / '+file
            rules(data,origin)
            tools(data,'enabledPlugins',origin,'插件 · ')
            tools(data,'mcpServers',origin,'MCP · ')
    return out[:100]

if __name__=='__main__':
    results={}
    for row in json.load(sys.stdin):
        try:
            results[row['id']]=inventory(row)
        except (OSError,ValueError,KeyError,TypeError,AttributeError,RuntimeError):
            results[row['id']]=None
    json.dump(results,sys.stdout)
