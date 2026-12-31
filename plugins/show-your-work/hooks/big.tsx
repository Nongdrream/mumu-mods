// A picture as big as the window, inside the terminal: View opens it over the
// chat in a full pane instead of starting the desktop's picture viewer.
import type { EngineInterface } from 'claude-code'

import type { Shown } from '../types'

import { runTool, state } from './state'
import { fit } from './layout'
import type { Cell } from './layout'
import { isGone } from './media'
import { openArgv, openFailure, player, pngSource, redraw, widenStill } from './player'
import type { Ui } from './player'

export const BIG = 'show-your-work-big'
// The rows the pane keeps for the title and the buttons.
const BIG_CHROME = 3
const big: { items: Shown[]; at: number; isActual: boolean } = { items: [], at: 0, isActual: false }

// The picture's box in cells: whole in the window, or at its own pixels, as
// wide as the window at most, and scrolled when it's taller. Never enlarged.
export function bigBox(item: Pick<Shown, 'width' | 'height' | 'sourceWidth' | 'sourceHeight'>, columns: number, rows: number, isActual: boolean, px: Cell | null) {
  const width = item.sourceWidth ?? item.width, height = item.sourceHeight ?? item.height
  return fit(width, height, Math.max(1, columns), isActual ? 255 : Math.max(1, rows - BIG_CHROME), px ?? { width: 10, height: 20 })
}

// A picture drawn from a copy at the width of its box: the terminal's own
// scaling looks jagged, and the copy made for the chat is too small for a
// whole window. Made after the draw that asked, which a newer draw cancels.
const sharpCopies = new Map<string, Shown | 'making' | 'failed'>()
export function sharpCopy($: EngineInterface, site: string, item: Shown, columns: number, canGrow = false): Shown {
  const need = state.cell ? Math.ceil((columns * state.cell.width) / 2) * 2 : 0
  const isFine = item.width <= need * 1.15 && !(canGrow && item.width * 1.05 < need)
  if (!need || !item.source || isFine) return item
  const source = item.source, id = `${source}|${need}`
  const made = sharpCopies.get(id)
  if (made && typeof made === 'object') return made
  if (!made) {
    sharpCopies.set(id, 'making')
    void $.clock.sleep(300).then(() => widenStill($, source, need)).then(
      copy => { sharpCopies.set(id, copy ?? 'failed'); if (copy) redraw($, site) },
      () => { sharpCopies.delete(id) },
    )
  }
  return item
}

// The file itself, or the copy kept when it was shown if that has gone.
export async function fileBehind($: EngineInterface, item: Shown) {
  return item.origin && !(await isGone($, item.origin)) ? item.origin : item.source ?? item.path
}
async function openOutside($: EngineInterface, item: Shown) {
  const file = await fileBehind($, item)
  const r = await runTool($, openArgv(file))
  $.ui.toast(r.exitCode === 0 ? `Opened ${file.split('/').pop()}` : openFailure(r, 'pictures', file))
}

export async function openBig($: EngineInterface, items: Shown[], at: number) {
  const item = items[at]!
  if (!state.canImage) return openOutside($, item)
  Object.assign(big, { items, at, isActual: false })
  const opened = await $.ui.open({ id: BIG, title: 'Picture', focus: true, closeOnEscape: true, holdToasts: true, placement: 'full' }).catch(() => null)
  if (opened?.isPlaced) return redraw($, BIG)
  // Nowhere to draw it here: the desktop's viewer, as before.
  await $.ui.close({ id: BIG }).catch(() => undefined)
  await openOutside($, item)
}

export async function BigPicture(ui: Ui, $: EngineInterface, room: { columns: number; rows: number } | undefined) {
  const { Box, Text, Button, Image } = ui
  const item = big.items[big.at]
  if (!item || !Image) return <Text dimColor>Nothing to show. Press Esc.</Text>
  const columns = room?.columns ?? 100, rows = room?.rows ?? 40, count = big.items.length
  const box = bigBox(item, columns, rows, big.isActual, state.cell)
  const isTaller = bigBox(item, columns, rows, true, state.cell).rows > box.rows
  let media = sharpCopy($, BIG, item, box.columns, true)
  if (await isGone($, media.path)) media = item
  const src = (await isGone($, media.path)) ? null : await pngSource($, media.path)
  const generation = box.columns * 1000 + box.rows
  player(BIG).box = box
  const go = (step: number) => { big.at = (big.at + step + count) % count; big.isActual = false; redraw($, BIG) }
  return (
    <Box flexDirection="column" width={columns} alignItems="center">
      <Box flexDirection="row" columnGap={3} width={columns} justifyContent="center">
        <Text bold wrap="truncate">{item.title}</Text>
        {count > 1 && <Text dimColor>{`${big.at + 1}/${count}`}</Text>}
      </Box>
      <Box flexDirection="row" columnGap={3} width={columns} justifyContent="center">
        {count > 1 && <Button key="big-previous" plain hotkey="p" label="‹ Previous" onPress={() => go(-1)} />}
        {count > 1 && <Button key="big-next" plain hotkey="n" label="Next ›" onPress={() => go(1)} />}
        {(isTaller || big.isActual) && <Button key="big-size" plain hotkey="z" label={big.isActual ? 'Fit window' : 'Zoom in'} onPress={() => { big.isActual = !big.isActual; redraw($, BIG) }} />}
        <Button key="big-app" plain dimColor hotkey="o" label="Open in app" onPress={() => openOutside($, item)} />
        <Button key="big-close" plain hotkey="q" label="Close" onPress={() => void $.ui.close({ id: BIG })} />
      </Box>
      {src
        ? <Image key={`big-${big.at}`} source={'file' in src ? { ...src, generation } : src} columns={box.columns} rows={box.rows} alt={`[image: ${item.title}]`} />
        : <Text dimColor>No longer here</Text>}
    </Box>
  )
}
