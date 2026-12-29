import { describe, expect, it } from 'vitest'
import { MCP_CLIENTS } from './mcp-clients'

const URL = 'http://127.0.0.1:8097/mcp'
const snippet = (id: string, token: string | null) =>
  MCP_CLIENTS.find((c) => c.id === id)!.snippet(URL, token)
const server = (id: string, token: string | null) =>
  JSON.parse(snippet(id, token)).mcpServers['ohm-sweet-ohm']

describe('MCP client instructions', () => {
  it.each(MCP_CLIENTS.map((c) => c.id))('%s gets the address, and the token only if any', (id) => {
    expect(snippet(id, null)).toContain(URL)
    expect(snippet(id, null)).not.toMatch(/authorization|bearer|AUTH_HEADER/i)
    expect(snippet(id, 'secret')).toContain(URL)
    expect(snippet(id, 'secret')).toContain('Bearer secret')
  })

  it('follows each client’s own format', () => {
    expect(snippet('claude-code', null)).toBe(
      `claude mcp add --scope user --transport http ohm-sweet-ohm ${URL}`,
    )
    const auth = { headers: { Authorization: 'Bearer secret' } }
    expect(server('vscode', 'secret')).toEqual({ type: 'http', url: URL, ...auth, tools: ['*'] })
    expect(server('cursor', 'secret')).toEqual({ url: URL, ...auth })
    expect(server('antigravity', 'secret')).toEqual({ serverUrl: URL, ...auth })
    expect(server('claude-desktop', null)).toEqual({
      command: 'npx',
      args: ['-y', 'mcp-remote', URL, '--allow-http'],
    })
    expect(server('claude-desktop', 'secret').env).toEqual({ AUTH_HEADER: 'Bearer secret' })
    expect(snippet('codex', 'secret')).toBe(
      `[mcp_servers.ohm-sweet-ohm]\nurl = "${URL}"\nhttp_headers = { "Authorization" = "Bearer secret" }`,
    )
  })
})
