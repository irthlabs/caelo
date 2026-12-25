# Installing Caelo for an AI assistant

Caelo is a free local security scanner that runs as a stdio MCP server. These steps are for an assistant such as Cline that installs MCP servers for a user.

1. Check that Node.js 18 or later is available with `node --version`.
2. Add this entry to the client's MCP settings. Keep the user's other servers.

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

On Windows, if `npx` is not found, use `"command": "cmd"` and `"args": ["/c", "npx", "-y", "caelo", "--mcp"]`.

3. No API key, account or environment variable is needed.
4. Reload the MCP servers. Five tools should appear: `roast_project`, `plan_fixes`, `verify_fixes`, `passport_summary` and `guard_policy`.
5. When the user asks for a scan, call `roast_project` with the absolute path of the project folder.

The first start downloads the npm package and can take up to a minute. Scans read local files and upload no source code. None of the tools edits source code.
