// Several pictures in one row of the chat: each its own card with its own
// name and buttons, side by side. A tool call's result is always a row of its
// own in the transcript, so separate calls can't sit beside each other: one
// call (show_images) carries them all.
import type { EngineInterface } from 'claude-code'

import type { Shown } from '../types'

import { state } from './state'
import { fit } from './layout'
import type { Cell } from './layout'
import { isGone } from './media'
import { blit, mayBeDropped, player, pngSource, probe, Warning } from './player'
import type { Ui } from './player'
import { fileBehind, openBig, sharpCopy } from './big'

export const GALLERY_MAX = 6
// The space between two cards, and the least a card needs for its buttons.
const CARD_GAP = 1
// The button a picture sits in keeps a column free on each side.
const CARD_PAD = 2
const CARD_MIN = 18
// Lower than this and a picture says nothing: the cards wrap to another line.
const CARD_ROWS_MIN = 8
const CARD_ROWS_MAX = 20

type CardBox = { columns: number; rows: number; card: number }

// Lines of cards: as many side by side as fit at a readable height, every
// picture of a line equally high, none past its own pixels.
export function galleryLines(sizes: { width: number; height: number }[], room: number, screenRows: number, px: Cell | null): CardBox[][] {
  const cell = px ?? { width: 10, height: 20 }
  const most = Math.max(CARD_ROWS_MIN, Math.min(CARD_ROWS_MAX, Math.floor(screenRows * 0.5)))
  const lineOf = (line: typeof sizes, rows: number) => line.map(s => {
    // One column to spare, so the height decides and a line stays level.
    const columns = Math.min(Math.max(1, room - CARD_PAD), Math.ceil((s.width / s.height) * (cell.height / cell.width) * rows) + 1)
    const box = fit(s.width, s.height, columns, rows, cell)
    return { ...box, card: Math.min(room, Math.max(CARD_MIN, box.columns + CARD_PAD)) }
  })
  const widthOf = (line: CardBox[]) => line.reduce((sum, b) => sum + b.card, CARD_GAP * (line.length - 1))
  for (let perLine = sizes.length; perLine >= 1; perLine--) {
    const lines: CardBox[][] = []
    for (let i = 0; i < sizes.length; i += perLine) {
      const line = sizes.slice(i, i + perLine)
      let rows = most
      while (rows > CARD_ROWS_MIN && widthOf(lineOf(line, rows)) > room) rows--
      lines.push(lineOf(line, rows))
    }
    if (perLine === 1 || lines.every(l => widthOf(l) <= room)) return lines
  }
  return []
}

// What each gallery last drew, to send its pictures again.
const onCards = new Map<string, Shown[]>()
const cardShapes = new Map<string, string>()
let cardGenerations = 0
function sendCards($: EngineInterface, site: string) {
  for (const [i, media] of (onCards.get(site) ?? []).entries()) void blit($, site, `card-${i}`, media, media.path, 0).catch(() => undefined)
}
// Back in view: sent again only if the terminal may have dropped them.
export function resendCards($: EngineInterface, site: string) {
  if (mayBeDropped(site)) sendCards($, site)
}

export async function Gallery(ui: Ui, $: EngineInterface, site: string, title: string, items: Shown[], viewport?: { columns: number; rows: number }) {
  const { Box, Text, Button, Image } = ui
  const columns = viewport?.columns ?? 100
  if (!state.canImage) return Warning(ui, $, site, items[0]!, columns - 8)
  const lines = galleryLines(items, Math.max(CARD_MIN, columns - 12), viewport?.rows ?? 40, state.cell)
  const boxes = lines.flat()
  // A new box needs a new generation, or the terminal keeps the old size; the
  // pictures are sent once more when the new layout has settled.
  const one = player(site), shape = boxes.map(b => `${b.columns}x${b.rows}`).join(' '), was = cardShapes.get(site)
  if (was !== shape) {
    cardShapes.set(site, shape)
    // Kept apart from the players' own generations, which count up from 1.
    one.boxGeneration = 1_000_000 + ++cardGenerations
    if (was) void $.clock.sleep(400).then(() => { if (cardShapes.get(site) === shape) sendCards($, site) }, () => undefined)
  }
  const cards = await Promise.all(items.map(async (item, i) => {
    const box = boxes[i]!
    let media = sharpCopy($, site, item, box.columns)
    if (await isGone($, media.path)) media = item
    if (await isGone($, media.path)) return { box, item, media, src: null }
    const src = await pngSource($, media.path)
    return { box, item, media, src: 'file' in src ? { ...src, generation: one.boxGeneration } : src }
  }))
  onCards.set(site, cards.map(c => c.media))
  const first = cards.findIndex(c => c.src)
  if (first >= 0) probe($, site, `card-${first}`, { src: cards[first]!.src! })

  const card = ({ box, item, src }: (typeof cards)[number], i: number) => (
    <Box key={`box-${i}`} flexDirection="column" width={box.card} alignItems="center">
      <Box width={box.card} justifyContent="center"><Text bold wrap="truncate">{item.title}</Text></Box>
      {src && Image
        ? (
          // The picture itself is a button too: a click on it shows it big.
          <Button key={`pic-${i}`} plain onPress={() => openBig($, items, i)}>
            <Image key={`card-${i}`} source={src} columns={box.columns} rows={box.rows} alt={`[image: ${item.title}]`} />
          </Button>
        )
        : <Box width={box.columns} height={box.rows} justifyContent="center" alignItems="center"><Text dimColor>No longer here</Text></Box>}
      <Box flexDirection="row" columnGap={2}>
        <Button key={`open-${i}`} plain label="↗ View" onPress={() => openBig($, items, i)} />
        <Button key={`copy-${i}`} plain dimColor label="Copy path" onPress={async (press: { surface: 'terminal' }) => {
          const r = await $.ui.copy({ text: await fileBehind($, item), surface: press.surface })
          $.ui.toast(r.isCopied ? 'Path copied' : 'Could not copy the path')
        }} />
      </Box>
    </Box>
  )
  let at = 0
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="subtle" paddingX={1} alignSelf="flex-start">
      {title ? <Text dimColor wrap="truncate">{title}</Text> : null}
      {lines.map((line, n) => {
        const from = at
        at += line.length
        return <Box key={`line-${n}`} flexDirection="row" columnGap={CARD_GAP}>{cards.slice(from, at).map((c, i) => card(c, from + i))}</Box>
      })}
    </Box>
  )
}
