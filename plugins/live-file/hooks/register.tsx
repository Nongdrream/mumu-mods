import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren } from 'claude-code'

import type { LiveView } from '../types'

const PANE = 'live-file'
const TITLE = 'Live'
const FILE_TOOLS = new Set(['Write', 'Edit', 'Read'])
const SKIP = new Set(['ToolSearch', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskGet', 'TaskList', 'AskUserQuestion'])
const IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i
const HOLD_MS = 15_000
/** Most sections the pane splits into at once. */
const MAX_SECTIONS = 3

const views = atom({ plugin: 'live-file', key: 'views' } as const, [] as LiveView[], { shape: 'views-2' })

// ── partial JSON: pull a string field out of arguments that are still arriving ──

function field(json: string, key: string): { value: string; done: boolean } | null {
  const m = new RegExp(`"${key}"\\s*:\\s*"`).exec(json)
  if (!m) return null
  let i = m.index + m[0].length
  let out = ''
  while (i < json.length) {
    const c = json[i]
    if (c === '"') return { value: out, done: true }
    if (c === '\\') {
      if (i + 1 >= json.length) break
      const n = json[i + 1]
      if (n === 'u') {
        if (i + 6 > json.length) break
        out += String.fromCharCode(parseInt(json.slice(i + 2, i + 6), 16))
        i += 6
        continue
      }
      out += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '\r' : n === 'b' ? '\b' : n === 'f' ? '\f' : n
      i += 2
      continue
    }
    out += c
    i++
  }
  return { value: out, done: false }
}

function num(json: string, key: string): number | undefined {
  const m = new RegExp(`"${key}"\\s*:\\s*(\\d+)`).exec(json)
  return m ? Number(m[1]) : undefined
}

const lineOf = (text: string, at: number) => text.slice(0, at).split('\n').length - 1

function blank(id: string, tool: string, kind: LiveView['kind'], path: string, status: LiveView['status']): LiveView {
  return { id, path, tool, status, kind, text: '', hlStart: 0, hlEnd: 0, removed: [], focus: 0, input: '', output: '', at: Date.now(), start: Date.now() }
}

// ── the list of sections, written to $.state a few times a second ──

const pending = new Map<string, LiveView>()
let lastFlush = 0

async function put($: EngineInterface, v: LiveView, force = false) {
  pending.set(v.id, { ...v, at: Date.now() })
  const now = Date.now()
  if (!force && now - lastFlush < 90) return
  lastFlush = now
  const batch = [...pending.values()]
  pending.clear()
  await update($, views, list => {
    const next = list.filter(x => !batch.some(b => b.id === x.id))
    for (const b of batch) next.push({ ...b, start: list.find(x => x.id === b.id)?.start ?? b.start })
    return next.sort((a, b) => a.start - b.start).slice(-12)
  })
}

// ── opening and the 15-second close ──

let opened = false
let closeTimer: { cancel: () => void } | null = null
let running = 0

function hold() {
  closeTimer?.cancel()
  closeTimer = null
}

function closeLater($: EngineInterface) {
  hold()
  if (running > 0) return
  closeTimer = $.clock.after(HOLD_MS, () => {
    closeTimer = null
    if (running > 0) return
    opened = false
    void $.ui.close({ id: PANE }).catch(() => {})
    void update($, views, () => [])
  })
}

async function ensureOpen($: EngineInterface) {
  hold()
  if (opened) return
  opened = true
  const r = await $.ui.open({ id: PANE, title: TITLE, columns: 100, backgroundColor: 'transparent' }).catch(() => null)
  if (!r || !(r as { isPlaced?: boolean }).isPlaced) opened = false
}

// ── describing any tool ──

function describe(e: Record<string, unknown>): { title: string; input: string } {
  const { tool, tool_use_id: _id, agentId: _a, requestMeta: _m, ...args } = e as Record<string, unknown> & { tool: string }
  const a = args as Record<string, unknown>
  const str = (x: unknown) => (typeof x === 'string' ? x : JSON.stringify(x))
  const kv = () => Object.entries(a).map(([k, v]) => `${k}: ${str(v)}`).join('\n')
  if (tool === 'Bash') return { title: '$ ' + (a.description ? String(a.description) : 'Bash'), input: String(a.command ?? '') }
  if (tool === 'Grep') return { title: '⌕ Grep', input: `${a.pattern}${a.path ? '  in ' + a.path : ''}${a.glob ? '  (' + a.glob + ')' : ''}` }
  if (tool === 'Glob') return { title: '⌕ Glob', input: `${a.pattern}${a.path ? '  in ' + a.path : ''}` }
  if (tool === 'WebFetch' || tool === 'WebSearch') return { title: '🌐 ' + tool, input: String(a.url ?? a.query ?? '') + (a.prompt ? '\n' + a.prompt : '') }
  if (tool === 'Agent') return { title: '🤖 Agent · ' + String(a.description ?? a.subagent_type ?? ''), input: String(a.prompt ?? '') }
  if (tool === 'Skill') return { title: '✦ Skill · ' + String(a.skill ?? ''), input: String(a.args ?? '') }
  if (tool.startsWith('mcp__')) {
    const [, server, ...name] = tool.split('__')
    return { title: `⚙ ${server} › ${name.join('__')}`, input: kv() }
  }
  return { title: tool, input: kv() }
}

function outcome(ran: unknown): { text: string; png?: string } {
  const r = (ran as { result?: unknown; content?: unknown })?.result ?? (ran as { content?: unknown })?.content
  let png: string | undefined
  const fromBlocks = (blocks: unknown[]) =>
    blocks
      .map(b => {
        const o = b as { type?: string; text?: string; data?: string; mimeType?: string; source?: { data?: string; media_type?: string } }
        if (o.type === 'image') {
          const mime = o.mimeType ?? o.source?.media_type
          if (mime === 'image/png') png ??= o.data ?? o.source?.data
          return '[image]'
        }
        return o.text ?? ''
      })
      .join('\n')
  let text: string
  if (typeof r === 'string') text = r
  else if (Array.isArray(r)) text = fromBlocks(r)
  else if (r && typeof r === 'object') {
    const o = r as Record<string, unknown>
    if (typeof o.stdout === 'string') text = o.stdout + (o.stderr ? '\n' + o.stderr : '')
    else if (Array.isArray(o.content)) text = fromBlocks(o.content)
    else if (Array.isArray(o.filenames)) text = (o.filenames as string[]).join('\n')
    else if (typeof o.content === 'string') text = o.content
    else text = JSON.stringify(o, null, 1)
  } else text = ''
  return { text: text.length > 40_000 ? text.slice(0, 40_000) + '\n…' : text, png }
}

// ── file views while the arguments stream ──

type Live = { id: string; tool: string; json: string; path?: string; file?: string | null; loading?: boolean }
const streaming = new Map<number, Live>()

async function loadFile($: EngineInterface, c: Live) {
  if (!c.path || c.file !== undefined || c.loading) return
  c.loading = true
  try {
    c.file = await $.fs.read(c.path)
  } catch {
    c.file = null
  }
  c.loading = false
}

function compute(c: Live): LiveView | null {
  const path = field(c.json, 'file_path')
  if (!path?.done) return null
  if (c.tool === 'Read' && IMAGE.test(path.value)) return null
  c.path = path.value
  const v = blank(c.id, c.tool, 'file', c.path, c.tool === 'Read' ? 'reading' : c.tool === 'Write' ? 'writing' : 'editing')
  if (c.tool === 'Write') {
    const text = field(c.json, 'content')?.value ?? ''
    const end = text.split('\n').length
    return { ...v, text, hlEnd: end, focus: end - 1 }
  }
  if (c.tool === 'Read') {
    if (c.file == null) return { ...v, text: c.file === null ? '(file not found)' : '' }
    return { ...v, text: c.file, focus: Math.max(0, (num(c.json, 'offset') ?? 1) - 1) }
  }
  const file = c.file ?? ''
  const oldS = field(c.json, 'old_string')
  const newS = field(c.json, 'new_string')
  const at = oldS ? file.indexOf(oldS.value) : -1
  if (!oldS || at < 0) return { ...v, text: file }
  const start = lineOf(file, at)
  if (!oldS.done || !newS) return { ...v, text: file, hlStart: start, hlEnd: lineOf(file, at + oldS.value.length) + 1, focus: start }
  const before = file.slice(0, at)
  const text = before + newS.value + file.slice(at + oldS.value.length)
  const hlEnd = lineOf(text, at + newS.value.length) + 1
  const lineStart = before.lastIndexOf('\n') + 1
  const oldEndNl = file.indexOf('\n', at + oldS.value.length)
  const removed = file.slice(lineStart, oldEndNl < 0 ? file.length : oldEndNl).split('\n')
  return { ...v, text, hlStart: start, hlEnd, removed, focus: hlEnd - 1 }
}

/** Hide tool rows in the chat (the pane shows them); errors still show. Toggled by /live-chat. */
let quietChat = true

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'live', description: 'Open the live pane (what Claude is doing, beside the chat)' })
    await $.command.register({ name: 'live-chat', description: 'Show or hide tool rows in the chat while the live pane shows them' })
    return next(e)
  })

  on('command.run', { command: 'live' }, async $ => {
    opened = false
    await ensureOpen($)
    return { text: 'Live pane opened.' }
  })

  on('command.run', { command: 'live-chat' }, async () => {
    quietChat = !quietChat
    return { text: quietChat ? 'Tool rows hidden in the chat (shown in the live pane).' : 'Tool rows shown in the chat again.' }
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) {
      opened = false
      hold()
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (opened && !closeTimer) closeLater($)
    return r
  })

  // The chat stays a chat: tool rows go to the pane. A failed call keeps its row.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (!quietChat || e.props.isErrored || e.props.isInterrupted || SKIP.has(e.props.tool)) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  // File arguments while the model types them.
  on('turn.step', async function* ($, e, next) {
    const stream = next(e)
    for await (const chunk of stream) {
      yield chunk
      try {
        if (chunk.kind === 'tool') {
          if (FILE_TOOLS.has(chunk.name)) streaming.set(chunk.index, { id: chunk.id, tool: chunk.name, json: '' })
        } else if (chunk.kind === 'input') {
          const c = streaming.get(chunk.index)
          if (!c) continue
          c.json += chunk.json
          let v = compute(c)
          if (!v) continue
          void ensureOpen($)
          if (c.tool !== 'Write' && c.file === undefined) {
            await loadFile($, c)
            v = compute(c)
            if (v) await put($, v, true)
            continue
          }
          await put($, v)
        }
      } catch {
        // drawing must never break the model's stream
      }
    }
    if (pending.size) {
      const last = [...pending.values()].pop()
      if (last) await put($, last, true)
    }
    streaming.clear()
    return stream.result
  })

  on('tool.call', async ($, e, next) => {
    if (SKIP.has(e.tool)) return next(e)
    const id = e.tool_use_id
    const fp = (e as unknown as { file_path?: string }).file_path
    running++
    void ensureOpen($)
    try {
      // Anything that is not a text file: input, then output or picture.
      if (!FILE_TOOLS.has(e.tool) || (e.tool === 'Read' && fp && IMAGE.test(fp))) {
        const d = describe(e as unknown as Record<string, unknown>)
        const isImg = e.tool === 'Read' && !!fp
        const base = { ...blank(id, e.tool, 'activity', isImg ? '🖼 ' + fp : d.title, 'running'), input: isImg ? '' : d.input }
        await put($, base, true)
        const ran = await next(e)
        try {
          const o = outcome(ran)
          if (isImg && fp && !o.png) {
            const r = await $.process.run(['sh', '-c', 'magick "$1"[0] -resize "1000x1000>" png:- | base64 -w0', 'sh', fp]).catch(() => null)
            if (r && r.exitCode === 0 && r.stdout.length > 100) o.png = r.stdout.trim()
          }
          const deny = (ran as { deny?: string }).deny
          const failed = (ran as { isError?: boolean }).isError === true || typeof deny === 'string'
          const res = (ran as { result?: { backgroundTaskId?: string; backgroundOutputPath?: string } }).result
          const bgPath = res?.backgroundOutputPath
          if (!failed && res?.backgroundTaskId && bgPath) {
            // Background shell: keep the view running and tail its output file until no process holds it.
            running++
            const bgView = { ...base, status: 'running' as const, tool: 'Bash (background)', output: '' }
            await put($, bgView, true)
            const tick = $.clock.every(1500, async () => {
              const r = await $.process.run(['sh', '-c', 'tail -n 60 "$1" 2>/dev/null; echo; fuser -s "$1" 2>/dev/null && echo @@RUN || echo @@END', 'sh', bgPath]).catch(() => null)
              if (!r) return
              const out = r.stdout.replace(/\n?@@(RUN|END)\s*$/, '').trimEnd()
              const ended = /@@END\s*$/.test(r.stdout)
              await put($, { ...bgView, status: ended ? 'done' : 'running', output: out || (ended ? '(no output)' : 'working… (no output yet)') }, true)
              if (ended) {
                tick.cancel()
                running = Math.max(0, running - 1)
                closeLater($)
              }
            })
          } else {
            await put($, { ...base, status: failed ? 'failed' : 'done', output: failed ? String(deny ?? o.text) : o.text, imagePng: o.png }, true)
          }
        } catch {
          // leave the running view
        }
        return ran
      }

      // Text files: show how the file really ended up.
      const input = e as unknown as { file_path?: string; offset?: number; new_string?: string }
      const ran = await next(e)
      if (!input.file_path) return ran
      try {
        const list = await read($, views)
        const prev = list.find(x => x.id === id)
        const text = await $.fs.read(input.file_path)
        const failed = (ran as { isError?: boolean }).isError === true || typeof (ran as { deny?: string }).deny === 'string'
        let hlStart = 0, hlEnd = 0, focus = 0
        if (e.tool === 'Write') hlEnd = text.split('\n').length
        if (e.tool === 'Edit' && input.new_string) {
          const at = text.indexOf(input.new_string)
          if (at >= 0) { hlStart = lineOf(text, at); hlEnd = lineOf(text, at + input.new_string.length) + 1; focus = hlEnd - 1 }
        }
        if (e.tool === 'Read') focus = Math.max(0, (input.offset ?? 1) - 1)
        await put($, { ...blank(id, e.tool, 'file', input.file_path, failed ? 'failed' : 'done'), text, hlStart, hlEnd, focus, removed: e.tool === 'Edit' ? prev?.removed ?? [] : [] }, true)
      } catch {
        // file gone or unreadable: leave the last view
      }
      return ran
    } finally {
      running = Math.max(0, running - 1)
      closeLater($)
    }
  })


  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Image } = $.ui.resolve(e)
    const list = await read($, views)
    const cols = Math.max(24, e.props.bodyColumns)
    const rows = Math.max(10, (e.viewport?.rows ?? 30) - 4)
    if (list.length === 0) return <Text dimColor>Nothing yet. Claude's reads, edits, commands and tool calls show here.</Text>

    const cut = (s: string, w: number) => (s.length > w ? s.slice(0, Math.max(1, w - 1)) + '…' : s)
    const pad = (s: string, w: number) => (s.length >= w ? s.slice(0, w) : s + ' '.repeat(w - s.length))
    const isDone = (v: LiveView) => v.status === 'done' || v.status === 'failed'
    const isImage = (v: LiveView) => v.tool === 'Read' && v.kind === 'activity'
    const base = (p: string) => p.slice(p.lastIndexOf('/') + 1)
    const dir = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')).replace(/^\/home\/[^/]+/, '~') : '')
    const clean = (p: string) => p.replace(/^[^\p{L}\p{N}~/.]+\s*/u, '')

    const VERBS: Record<string, [string, string]> = {
      Read: ['Reading', 'Read'], Write: ['Writing', 'Wrote'], Edit: ['Editing', 'Edited'], Bash: ['Running', 'Ran'],
      Grep: ['Searching', 'Searched'], Glob: ['Finding', 'Found'], WebFetch: ['Fetching', 'Fetched'],
      WebSearch: ['Searching web', 'Searched web'], Agent: ['Agent working', 'Agent done'], Skill: ['Using skill', 'Used skill'],
    }
    const verb = (v: LiveView) => {
      const i = isDone(v) ? 1 : 0
      if (v.status === 'failed') return 'Failed'
      if (isImage(v)) return ['Opening image', 'Viewed image'][i]!
      if (v.tool.startsWith('mcp__')) return ['Calling', 'Called'][i]!
      return VERBS[v.tool]?.[i] ?? v.tool
    }
    const ICON: Record<string, string> = { Read: '◉', Write: '✚', Edit: '✎', Bash: '$', Grep: '⌕', Glob: '⌕', WebFetch: '◍', WebSearch: '◍', Agent: '◆', Skill: '✦' }
    const icon = (v: LiveView) => (isImage(v) ? '▣' : v.tool.startsWith('mcp__') ? '⚙' : ICON[v.tool] ?? '•')
    const color = (v: LiveView) => (v.status === 'failed' ? 'error' : isDone(v) ? 'success' : 'claude')
    const target = (v: LiveView) => {
      if (v.kind === 'file' || isImage(v)) return base(clean(v.path))
      if (v.tool === 'Bash') return clean(v.path) === 'Bash' ? (v.input.split('\n')[0] ?? '') : clean(v.path)
      if (v.tool === 'Grep' || v.tool === 'Glob') return v.input.split('\n')[0] ?? ''
      return clean(v.path)
    }
    const stats = (v: LiveView) => {
      if (v.kind !== 'file' || v.status === 'reading') return ''
      if (v.tool === 'Edit' && v.hlEnd > v.hlStart) return `+${v.hlEnd - v.hlStart} −${v.removed.length}`
      if (v.tool === 'Write') return `${v.text.split('\n').length} lines`
      if (v.tool === 'Read') return `${v.text.split('\n').length} lines`
      return ''
    }
    const took = (v: LiveView) => {
      if (!isDone(v)) return '…'
      const s = (v.at - v.start) / 1000
      return s < 1 ? `${Math.max(0, Math.round(s * 1000))}ms` : `${s.toFixed(1)}s`
    }

    // Main view: what is running now (up to two at once), else the last step.
    const running = list.filter(v => !isDone(v))
    const main = running.length ? running.slice(-2) : list.slice(-1)
    const history = list.filter(v => !main.includes(v)).slice(-6)
    const histRows = history.length ? history.length + 2 : 0
    const room = rows - histRows
    const each = Math.max(6, Math.floor(room / main.length))

    const header = (v: LiveView) => {
      const st = stats(v)
      const name = cut(target(v), Math.max(8, cols - verb(v).length - st.length - 12))
      return (
        <Text wrap="truncate-end">
          <Text color={color(v)} bold>{icon(v)} {verb(v)} </Text>
          <Text bold>{name}</Text>
          {st ? <Text color={v.tool === 'Edit' ? 'success' : 'subtle'}>  {st}</Text> : null}
          <Text dimColor>  {took(v)}</Text>
        </Text>
      )
    }
    const sub = (v: LiveView) => {
      if (v.kind === 'file' || isImage(v)) return dir(clean(v.path))
      if (v.tool.startsWith('mcp__')) return 'MCP tool'
      return ''
    }
    const label = (s: string) => <Text color="subtle">{s}</Text>

    const fileBody = (v: LiveView, body: number): RenderChildren[] => {
      const out: RenderChildren[] = []
      const lines = v.text.split('\n')
      const gutter = String(lines.length).length
      const extra = v.status === 'writing' ? 0 : v.removed.length
      const live = v.status === 'writing' || v.status === 'editing'
      let top = v.status === 'writing' ? Math.max(0, v.focus - body + 2) : Math.max(0, v.focus - Math.floor(body / 3))
      top = Math.min(top, Math.max(0, lines.length - body + extra))
      const w = cols - gutter - 4
      let used = 0
      for (let n = top; n < lines.length && used < body; n++) {
        if (n === v.hlStart && extra) {
          for (const r of v.removed) {
            if (used >= body) break
            out.push(<Text wrap="truncate-end"><Text dimColor>{' '.repeat(gutter)} │</Text><Text backgroundColor="diffRemoved">-{cut(r, w)}</Text></Text>)
            used++
          }
        }
        if (used >= body) break
        const hl = n >= v.hlStart && n < v.hlEnd
        const caret = live && n === v.focus ? '▌' : ''
        out.push(
          <Text wrap="truncate-end">
            <Text dimColor>{String(n + 1).padStart(gutter)} │</Text>
            {hl ? <Text backgroundColor="diffAdded">{(v.tool === 'Edit' ? '+' : ' ') + cut(lines[n] ?? '', w) + caret}</Text> : <Text>{' ' + cut(lines[n] ?? '', w)}</Text>}
          </Text>,
        )
        used++
      }
      return out
    }

    const activityBody = (v: LiveView, body: number): RenderChildren[] => {
      const out: RenderChildren[] = []
      if (isImage(v)) {
        if (v.imagePng) out.push(<Image source={{ png: v.imagePng }} columns={Math.max(10, cols - 2)} rows={Math.max(3, body)} alt="image" />)
        else out.push(<Text dimColor>{v.status === 'running' ? 'loading picture…' : '(no preview)'}</Text>)
        return out
      }
      const inLines = v.input ? v.input.split('\n').slice(0, Math.min(5, Math.max(1, Math.floor(body / 3)))) : []
      if (inLines.length) {
        out.push(label(v.tool.startsWith('Bash') ? 'command' : v.tool.startsWith('mcp__') ? 'sent' : 'asked'))
        inLines.forEach(l => out.push(<Text color="suggestion" wrap="truncate-end">  {cut(l, cols - 3)}</Text>))
      }
      const left = Math.max(1, body - out.length - 1)
      out.push(label(v.status === 'failed' ? 'error' : 'result'))
      if (v.imagePng) out.push(<Image source={{ png: v.imagePng }} columns={Math.max(10, cols - 2)} rows={left} alt="image" />)
      else if (v.status === 'running' && !v.output) out.push(<Text dimColor>  working…</Text>)
      else if (v.status === 'running') {
        // live output: keep the newest lines in view
        v.output.split('\n').slice(-left).forEach(l => out.push(<Text wrap="truncate-end">  {cut(l, cols - 3)}</Text>))
      } else {
        const res = (v.output || '(nothing came back)').split('\n')
        res.slice(0, left).forEach(l => out.push(<Text color={v.status === 'failed' ? 'error' : undefined} wrap="truncate-end">  {cut(l, cols - 3)}</Text>))
        if (res.length > left) out.push(<Text dimColor>  … {res.length - left} more lines</Text>)
      }
      return out.slice(0, body)
    }

    const section = (v: LiveView, height: number) => {
      const s = sub(v)
      const body = height - (s ? 3 : 2)
      return (
        <Box flexDirection="column" height={height}>
          {header(v)}
          {s ? <Text dimColor wrap="truncate-end">  {cut(s, cols - 3)}</Text> : null}
          <Text color="subtle">{'─'.repeat(cols)}</Text>
          {v.kind === 'file' ? fileBody(v, body) : activityBody(v, body)}
        </Box>
      )
    }

    const steps = history.length ? (
      <Box flexDirection="column">
        <Text color="subtle">{'─'.repeat(Math.max(1, cols - 14))} earlier steps</Text>
        {history.map(v => {
          const st = stats(v)
          const name = cut(target(v), Math.max(6, cols - 26 - st.length))
          return (
            <Text wrap="truncate-end">
              <Text color={color(v)}>{v.status === 'failed' ? '✗' : '✓'} </Text>
              <Text dimColor>{pad(verb(v), 13)}</Text>
              <Text>{name}</Text>
              {st ? <Text color="subtle">  {st}</Text> : null}
              <Text dimColor>  {took(v)}</Text>
            </Text>
          )
        })}
      </Box>
    ) : null

    return (
      <Box flexDirection="column">
        {main.map((v, i) => section(v, i === main.length - 1 ? room - each * (main.length - 1) : each))}
        {steps}
      </Box>
    )
  })
}
