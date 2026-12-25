# Add Caelo to your AI tool

Caelo runs on your computer as a local MCP server. It needs Node.js 18 or later. The first start downloads the npm package. Scans read local files, upload no source code and need no account.

After installing, ask your assistant to *"scan this project with Caelo"*. Install one version per tool, either the plugin or the MCP server, to avoid duplicate tools.

## One click

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Caelo-0098FF?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Install in VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-Install_Caelo-24bfa5?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode-insiders%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Add to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](https://lmstudio.ai/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Add to Kiro](https://kiro.dev/images/add-to-kiro.svg)](https://kiro.dev/launch/mcp/add?name=caelo&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22caelo%22%2C%22--mcp%22%5D%7D)
[![Install in Goose](https://goose-docs.ai/img/extension-install-dark.svg)](https://goose-docs.ai/extension?cmd=npx&arg=-y&arg=caelo&arg=--mcp&id=caelo&name=Caelo&description=Free%20local%20security%20scanner)

## Plugins

These add the scanner and a skill that explains the findings.

**Claude Code**

```sh
claude plugin marketplace add irthlabs/caelo
claude plugin install caelo@caelo
```

Then run `/caelo:scan` in a project.

**Codex**

```sh
codex plugin marketplace add irthlabs/caelo
codex plugin add caelo@caelo
```

**GitHub Copilot CLI**

```sh
copilot plugin marketplace add irthlabs/caelo
copilot plugin install caelo@caelo
```

**Gemini CLI**

```sh
gemini extensions install https://github.com/irthlabs/caelo
```

**Any agent that reads skills**

```sh
npx skills add irthlabs/caelo --skill caelo
```

This adds the instructions only. The skill runs the scanner with `npx`.

## Command line MCP setup

```sh
# Claude Code
claude mcp add --transport stdio --scope user caelo -- npx -y caelo --mcp

# Codex
codex mcp add caelo -- npx -y caelo --mcp

# VS Code
code --add-mcp '{"name":"caelo","command":"npx","args":["-y","caelo","--mcp"]}'

# Amp
amp mcp add caelo -- npx -y caelo --mcp

# Grok
grok mcp add caelo -- npx -y caelo --mcp

# Factory Droid
droid mcp add caelo "npx -y caelo --mcp"

# Kimi
kimi mcp add --transport stdio caelo -- npx -y caelo --mcp

# OpenCode
opencode mcp add --global caelo -- npx -y caelo --mcp

# Hermes Agent
hermes mcp add caelo -- npx -y caelo --mcp

# Augment (Auggie)
auggie mcp add caelo --command npx --args "-y caelo --mcp"
```

## Standard settings

Most tools accept this block.

```json
{
  "mcpServers": {
    "caelo": {
      "command": "npx",
      "args": [
        "-y",
        "caelo",
        "--mcp"
      ]
    }
  }
}
```

| Tool | Where it goes |
|---|---|
| Cursor | `.cursor/mcp.json` |
| Kiro | `.kiro/settings/mcp.json` |
| Roo Code | `.roo/mcp.json` |
| Junie | `.junie/mcp/mcp.json` |
| Cline | MCP Servers, Configure |
| Windsurf, Antigravity, JetBrains AI Assistant, LM Studio | The MCP section of the tool's settings |
| Warp | Type `/add-mcp` and paste the block |

## Tools with their own format

**VS Code**, in `.vscode/mcp.json`

```json
{
  "servers": {
    "caelo": {
      "type": "stdio",
      "command": "npx",
      "args": [
        "-y",
        "caelo",
        "--mcp"
      ]
    }
  }
}
```

**Copilot CLI**, in `~/.copilot/mcp-config.json`

```json
{
  "mcpServers": {
    "caelo": {
      "type": "local",
      "command": "npx",
      "args": [
        "-y",
        "caelo",
        "--mcp"
      ],
      "tools": [
        "*"
      ]
    }
  }
}
```

**OpenCode**, in `opencode.json`

```json
{
  "mcp": {
    "servers": {
      "caelo": {
        "type": "local",
        "command": [
          "npx",
          "-y",
          "caelo",
          "--mcp"
        ]
      }
    }
  }
}
```

**Kilo Code**, in `kilo.jsonc`

```json
{
  "mcp": {
    "caelo": {
      "type": "local",
      "command": [
        "npx",
        "-y",
        "caelo",
        "--mcp"
      ],
      "enabled": true
    }
  }
}
```

**Zed**, in `settings.json`

```json
{
  "context_servers": {
    "caelo": {
      "command": "npx",
      "args": [
        "-y",
        "caelo",
        "--mcp"
      ],
      "env": {}
    }
  }
}
```

**Codex**, in `~/.codex/config.toml`. **Grok** uses the same block in `~/.grok/config.toml`.

```toml
[mcp_servers.caelo]
command = "npx"
args = ["-y", "caelo", "--mcp"]
```

**Continue**, in `config.yaml`

```yaml
mcpServers:
  - name: caelo
    command: npx
    args: ["-y", "caelo", "--mcp"]
```

**Goose**, on the command line

```sh
goose session --with-extension "caelo:npx -y caelo --mcp"
```

## Windows

In PowerShell, a tool installed with npm needs its `.cmd` name in the lines above, because PowerShell takes the `--` for itself:

```powershell
claude.cmd mcp add --transport stdio --scope user caelo -- npx -y caelo --mcp
codex.cmd mcp add caelo -- npx -y caelo --mcp
opencode.cmd mcp add --global caelo -- npx -y caelo --mcp
code --add-mcp '{\"name\":\"caelo\",\"command\":\"npx\",\"args\":[\"-y\",\"caelo\",\"--mcp\"]}'
```

If your tool cannot find `npx`, set `"command": "cmd"` and `"args": ["/c", "npx", "-y", "caelo", "--mcp"]`.

## What the tools can do

The five tools return findings, a repair preview, a repair check, scan totals and a draft monitoring policy. None of them edits your source code. A repair preview may save its plan in Caelo's own local folder. A scan with no findings means no pattern matched in the files it read. It does not prove that a project is secure.
