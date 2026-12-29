// How each AI assistant is told about the app's MCP server. Formats taken from the
// clients' own docs on 2026-12-29 (docs/mcp.md); they change, so check them there.

const NAME = 'ohm-sweet-ohm'

export interface McpClient {
  id: string
  label: string
  /** What to do with the snippet. */
  how: string
  /** token is null when the app needs none (standalone). */
  snippet: (url: string, token: string | null) => string
  note?: string
}

const json = (value: unknown) => JSON.stringify(value, null, 2)
const bearer = (token: string) => `Bearer ${token}`
const headers = (token: string | null) =>
  token === null ? {} : { headers: { Authorization: bearer(token) } }

export const MCP_CLIENTS: McpClient[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    how: 'Run in a terminal:',
    snippet: (url, token) =>
      `claude mcp add --scope user --transport http ${NAME} ${url}` +
      (token === null ? '' : ` --header "Authorization: ${bearer(token)}"`),
  },
  {
    id: 'claude-desktop',
    label: 'Claude Desktop',
    how: 'Add to claude_desktop_config.json, then quit and restart Claude Desktop:',
    note: "Needs Node.js, for the mcp-remote bridge. Settings → Connectors in Claude Desktop won't work: those connect from the internet.",
    snippet: (url, token) =>
      json({
        mcpServers: {
          [NAME]: {
            command: 'npx',
            args: [
              '-y',
              'mcp-remote',
              url,
              '--allow-http',
              // The header comes from env, as some systems split arguments on spaces.
              ...(token === null ? [] : ['--header', 'Authorization:${AUTH_HEADER}']),
            ],
            ...(token !== null && { env: { AUTH_HEADER: bearer(token) } }),
          },
        },
      }),
  },
  {
    id: 'vscode',
    label: 'VS Code (Copilot)',
    how: 'Add to ~/.copilot/mcp-config.json (on Windows, .copilot in your user folder):',
    snippet: (url, token) =>
      json({ mcpServers: { [NAME]: { type: 'http', url, ...headers(token), tools: ['*'] } } }),
  },
  {
    id: 'cursor',
    label: 'Cursor / Grok Build',
    how: 'Add to ~/.cursor/mcp.json (on Windows, .cursor in your user folder):',
    snippet: (url, token) => json({ mcpServers: { [NAME]: { url, ...headers(token) } } }),
  },
  {
    id: 'codex',
    label: 'Codex / ChatGPT desktop',
    how: 'Add to ~/.codex/config.toml (on Windows, .codex in your user folder):',
    snippet: (url, token) =>
      `[mcp_servers.${NAME}]\nurl = "${url}"` +
      (token === null ? '' : `\nhttp_headers = { "Authorization" = "${bearer(token)}" }`),
  },
  {
    id: 'antigravity',
    label: 'Antigravity (was Gemini CLI)',
    how: 'Add to ~/.gemini/config/mcp_config.json (on Windows, .gemini in your user folder):',
    snippet: (url, token) =>
      json({ mcpServers: { [NAME]: { serverUrl: url, ...headers(token) } } }),
  },
  {
    id: 'other',
    label: 'Other',
    how: 'Any assistant that supports MCP over streamable HTTP. Give it this address:',
    snippet: (url, token) => (token === null ? url : `${url}\nAuthorization: ${bearer(token)}`),
  },
]
