export type LiveView = {
  /** The tool call's id (tool_use_id); one section of the pane per call. */
  id: string
  /** File path for file views; a readable title for anything else. */
  path: string
  tool: string
  status: 'reading' | 'writing' | 'editing' | 'running' | 'done' | 'failed'
  /** 'file' shows text with line numbers; 'activity' shows any other tool: its input, output or picture. */
  kind: 'file' | 'activity'
  /** File view: the file's text as it stands on screen (with the edit applied so far). */
  text: string
  /** Lines (0-based, start inclusive, end exclusive) that are new or changed. */
  hlStart: number
  hlEnd: number
  /** Lines the edit takes out, drawn in red above the new ones. */
  removed: string[]
  /** Line the view keeps on screen. */
  focus: number
  /** Activity: what was asked (command, query, MCP arguments). */
  input: string
  /** Activity: what came back, as text. */
  output: string
  /** Activity: a picture to draw, as PNG base64. */
  imagePng?: string
  /** When it last changed, ms. */
  at: number
  /** When the call began, ms. */
  start: number
}

declare module 'claude-code' {
  interface PluginState {
    'live-file': { views: Shaped<LiveView[]> }
  }
}
