import { Check, Copy, Eye, EyeOff, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { useGetAppInfo } from '@/api/generated/app-info/app-info'
import { useGetMcpToken, useRegenerateMcpToken } from '@/api/generated/mcp/mcp'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { NativeSelect } from '@/components/native-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { copyText } from '@/lib/copy-text'
import { MCP_CLIENTS } from './mcp-clients'

const MASK = '•'.repeat(12)

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    if (await copyText(text)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } else {
      toast.error("Couldn't copy. Select the text and copy it instead.")
    }
  }
  return (
    <Button variant="outline" size="sm" onClick={copy} aria-label={label}>
      {copied ? <Check /> : <Copy />}
      {copied ? 'Copied' : 'Copy'}
    </Button>
  )
}

/** A command or config to paste, shown with the token hidden unless revealed. */
function Snippet({
  title,
  text,
  token,
  shown,
}: {
  title: string
  text: string
  token: string
  shown: boolean
}) {
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        <CopyButton text={text} label={`Copy ${title}`} />
      </div>
      <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
        {shown ? text : text.replaceAll(token, MASK)}
      </pre>
    </div>
  )
}

/** The add-on's direct port, for assistants elsewhere on the network: needs the token. */
function useAddOnAddress(standalone: boolean) {
  // The address HA was opened on is usually right; the port is the add-on's host port.
  const [host, setHost] = useState(window.location.hostname)
  const [port, setPort] = useState('8097')
  const { data } = useGetMcpToken({ query: { enabled: !standalone } })
  const url = `http://${host.trim() || 'homeassistant.local'}:${port.trim() || '8097'}/mcp`
  return { host, setHost, port, setPort, url, token: data?.token ?? '' }
}

function TokenField({
  token,
  shown,
  setShown,
}: {
  token: string
  shown: boolean
  setShown: (shown: boolean) => void
}) {
  const regenerate = useRegenerateMcpToken()
  return (
    <div className="grid gap-2">
      <Label>Token</Label>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-3 py-2 text-xs">
          {token ? (shown ? token : MASK) : 'Loading…'}
        </code>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShown(!shown)}
          aria-label={shown ? 'Hide token' : 'Show token'}
        >
          {shown ? <EyeOff /> : <Eye />}
          {shown ? 'Hide' : 'Show'}
        </Button>
        {token && <CopyButton text={token} label="Copy token" />}
        <ConfirmDialog
          title="Make a new token?"
          description="Connected AI assistants stop working until you update them with the new token."
          confirmLabel="Make new token"
          onConfirm={() => regenerate.mutate()}
          trigger={
            <Button variant="outline" size="sm">
              <RefreshCw />
              New token
            </Button>
          }
        />
      </div>
    </div>
  )
}

function Connection({ standalone }: { standalone: boolean }) {
  const addOn = useAddOnAddress(standalone)
  const [shown, setShown] = useState(false)
  const [clientId, setClientId] = useState(MCP_CLIENTS[0].id)
  const client = MCP_CLIENTS.find((c) => c.id === clientId)!
  const token = standalone ? null : addOn.token
  // Always 127.0.0.1: "localhost" can mean IPv6 first, which the app doesn't listen on.
  const url = standalone ? `http://127.0.0.1:${window.location.port || '80'}/mcp` : addOn.url

  return (
    <>
      <p className="-mt-3 text-sm text-muted-foreground">
        {standalone
          ? 'Lets an AI assistant on this PC read your parts and build designs, while the app is running.'
          : 'Lets an AI assistant on your network or VPN read your parts and build designs.'}{' '}
        Every change it makes to a design is saved in its History first, so it can be undone.
        {!standalone &&
          " First give port 8097 a host port in the add-on's Network settings in Home Assistant. That port only serves AI assistants, and only with this token."}
      </p>

      {!standalone && (
        <>
          <TokenField token={addOn.token} shown={shown} setShown={setShown} />
          <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
            <div className="grid gap-2">
              <Label htmlFor="mcp-host">Home Assistant address</Label>
              <Input
                id="mcp-host"
                value={addOn.host}
                onChange={(e) => addOn.setHost(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="mcp-port">Host port</Label>
              <Input
                id="mcp-port"
                value={addOn.port}
                onChange={(e) => addOn.setPort(e.target.value)}
                inputMode="numeric"
              />
            </div>
          </div>
        </>
      )}

      <div className="grid gap-2">
        <Label htmlFor="mcp-client">Your AI assistant</Label>
        <NativeSelect
          id="mcp-client"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          className="w-full sm:w-72"
        >
          {MCP_CLIENTS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </NativeSelect>
      </div>

      {token !== '' && (
        <Snippet
          title={client.how}
          text={client.snippet(url, token)}
          token={token ?? ''}
          shown={shown || token === null}
        />
      )}
      <p className="text-xs text-muted-foreground">
        {client.note && `${client.note} `}
        Assistants on a web page, such as claude.ai and chatgpt.com, can&apos;t connect: they run on
        the internet and can&apos;t reach {standalone ? 'this PC' : 'your network'}.
      </p>
    </>
  )
}

/** Connecting an AI assistant (docs/mcp.md): over the add-on's direct port with a token,
 *  or straight to this PC in standalone. */
export function McpSetting() {
  const { data: app } = useGetAppInfo()
  return (
    <section className="grid gap-4">
      <h2 className="text-lg font-semibold">AI assistant (MCP)</h2>
      {app && <Connection standalone={app.standalone} />}
    </section>
  )
}
