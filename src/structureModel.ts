import { bounds, fresh, layout, update, widthOf, type Block, type Sheet, type Area } from './model'

export type Cell = Area & {
  row: number
  col: number
  rowSpan: number
  colSpan: number
  ids: string[]
  text: string
  locked?: boolean
}
export type Grid = Area & { id: string; method: string; rows: number; cols: number; cells: Cell[] }
export type BoxRef = { page: number; block: Block }
const byLine = (a: Block, b: Block) => a.y - b.y || a.x - b.x
const textBlocks = (page: Sheet) => page.blocks.filter((b) => b.kind === 'text' && b.text.trim())
const within = (c: Area, x: number, y: number) => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h

// Split at empty gutters. Full-width headings/footers are peeled off by
// horizontal cuts before a new search for column boundaries.
function columns(list: Block[], depth = 0): Block[] {
  if (list.length <= 1 || depth > 12 || list.length > 2500) return [...list].sort(byLine)
  for (const axis of ['x', 'y'] as const) {
    const sorted = list.map((b) => ({ b, r: bounds(b) })).sort((a, b) => a.r[axis] - b.r[axis])
    let right = -Infinity,
      cut = 0,
      score = 0
    for (let j = 0; j < sorted.length; j++) {
      const { b, r } = sorted[j]
      const gap = r[axis] - right
      if (j && gap > score && gap > (axis === 'x' ? Math.max(6, b.size * 0.62) : 1)) {
        score = gap
        cut = j
      }
      right = Math.max(right, r[axis] + (axis === 'x' ? r.w : r.h))
    }
    if (!cut) continue
    const left = sorted.slice(0, cut).map((o) => o.b),
      other = sorted.slice(cut).map((o) => o.b)
    if (axis === 'x') {
      if (
        Math.max(...left.map((b) => b.y + b.h)) <= Math.min(...other.map((b) => b.y)) ||
        Math.max(...other.map((b) => b.y + b.h)) <= Math.min(...left.map((b) => b.y))
      )
        continue
      // Numeric tables with short single-line cells are normally read by row.
      if (
        list.length >= 6 &&
        list.filter((b) => /^[\s\p{Sc}\d.,%+-]+$/u.test(b.text)).length >= list.length * 0.28
      )
        return rows(list)
    }
    return [...columns(left, depth + 1), ...columns(other, depth + 1)]
  }
  return rows(list)
}
function rows(list: Block[]) {
  const out: Block[] = [],
    row: Block[] = []
  for (const b of [...list].sort(byLine)) {
    if (row.length && b.y > row[0].y + 0.46 * Math.min(row[0].size, b.size)) {
      out.push(...row.sort((a, b) => a.x - b.x))
      row.length = 0
    }
    row.push(b)
  }
  return out.concat(row.sort((a, b) => a.x - b.x))
}
export function readingOrder(p: Sheet, strategy: 'auto' | 'rows' | 'saved' = 'saved') {
  const all = textBlocks(p)
  if (strategy === 'rows') return rows(all)
  if (strategy === 'auto' || !p.order?.length) {
    // Keep detached running heads and folios outside the column traversal.
    const header = all.filter((b) => bounds(b).y + bounds(b).h < 0.1 * p.h)
    const footer = all.filter((b) => bounds(b).y > 0.9 * p.h)
    const body = all.filter((b) => bounds(b).y <= 0.9 * p.h && bounds(b).y + bounds(b).h >= 0.1 * p.h)
    if (!body.length || all.length > 2500) return columns(all)
    const top = Math.min(...body.map((b) => bounds(b).y))
    const bottom = Math.max(...body.map((b) => bounds(b).y + bounds(b).h))
    if (header.some((b) => bounds(b).y + bounds(b).h > top - 10)) body.push(...header.splice(0))
    if (footer.some((b) => bounds(b).y < bottom + 10)) body.push(...footer.splice(0))
    return [...columns(header), ...columns(body), ...columns(footer)]
  }
  const lookup = new Map(p.order.map((id, i) => [id, i]))
  return all.sort((a, b) => (lookup.get(a.id) ?? Infinity) - (lookup.get(b.id) ?? Infinity) || byLine(a, b))
}
export function shift<T>(items: T[], index: number, delta: number) {
  const copy = [...items]
  copy.splice(index + delta, 0, ...copy.splice(index, 1))
  return copy
}
export function flowText(pages: Sheet[], refs: BoxRef[], input: string, scale: number) {
  const next = [...pages],
    count: number[] = []
  let rest = input.replace(/\s+/g, ' ').trim()
  for (const { page, block } of refs) {
    const size = Math.round(block.size * scale * 100) / 100
    const lineCount = Math.max(
      1,
      Math.floor(((block.frameHeight ?? block.h) + 0.05) / (size * block.lineHeight)),
    )
    const lines: string[] = []
    const sample = { ...block, size }
    for (let i = 0; i < lineCount && rest; i++) {
      const slice = rest.slice(0, 2048)
      let low = 0,
        high = slice.length
      while (low < high) {
        const m = Math.ceil((low + high) / 2)
        if (widthOf(slice.slice(0, m), sample) <= block.w + 0.05) low = m
        else high = m - 1
      }
      if (!low) break
      if (low < rest.length) {
        const space = rest.lastIndexOf(' ', low)
        if (space > 0) low = space
        else if (/[\uD800-\uDBFF]/.test(rest[low - 1])) low--
      }
      if (!low) break
      lines.push(rest.slice(0, low).trimEnd())
      rest = rest.slice(low).trimStart()
    }
    count.push(lines.length)
    const text = lines.join('\n')
    if (text !== block.text || size !== block.size)
      next[page] = update(next[page], block.id, {
        text,
        size,
        fixed: true,
        frameHeight: block.frameHeight ?? block.h,
      })
  }
  return { next, rest, count }
}

export function manualGrid(area: Area, nr: number, nc: number, id: string): Grid {
  const cells: Cell[] = []
  for (let row = 0; row < nr; row++)
    for (let col = 0; col < nc; col++) {
      cells.push({
        row,
        col,
        x: area.x + (area.w * col) / nc,
        y: area.y + (area.h * row) / nr,
        w: area.w / nc,
        h: area.h / nr,
        text: '',
        ids: [],
        rowSpan: 1,
        colSpan: 1,
      })
    }
  return { ...area, id, method: 'manual', rows: nr, cols: nc, cells }
}
export function gridValues(grid: Grid, page: Sheet): Grid {
  const cells = grid.cells.map((c) => ({ ...c, ids: [] as string[], text: '' }))
  const original = new Map<string, Cell>()
  grid.cells.forEach((c, i) => c.ids.forEach((id) => original.set(id, cells[i])))
  for (const block of [...textBlocks(page)].sort(byLine)) {
    const r = bounds(block),
      x = r.x + r.w / 2,
      y = r.y + r.h / 2
    const cell = (!block.changed && original.get(block.id)) || cells.find((c) => within(c, x, y))
    if (!cell) continue
    const tooWide = r.x < cell.x - 3 || r.x + r.w > cell.x + cell.w + 3
    const tooTall = r.y < cell.y - 3 || r.y + r.h > cell.y + cell.h + 3
    if (block.angle || tooWide || tooTall) cell.locked = true
    cell.text += (cell.text ? ' ' : '') + block.text
    cell.ids.push(block.id)
  }
  return { ...grid, cells }
}
export const cellKey = (c: Cell) => c.row + '-' + c.col
export function editCells(p: Sheet, grid: Grid, values: Record<string, string>) {
  let result = p,
    error = '',
    changes = 0
  for (const c of grid.cells) {
    const value = values[cellKey(c)]
    if (value === undefined || value === c.text || c.locked) continue
    const old = p.blocks.find((b) => c.ids.includes(b.id))
    const neighborCell = grid.cells.find(
      (other) =>
        other.col === c.col &&
        other.row > 0 &&
        other.colSpan === c.colSpan &&
        other.ids.length === 1 &&
        !other.locked,
    )
    const neighbor = neighborCell && p.blocks.find((b) => neighborCell.ids[0] === b.id)
    const inset = Math.min(c.h / 10, 4, c.w / 8)
    const w = c.w - inset * 2,
      h = c.h - inset * 2
    const base = old || {
      ...fresh(c.x + inset, c.y + inset),
      size: Math.min(neighbor?.size || 11, Math.max(5, h / 1.2)),
      font: neighbor?.font || 'Arial',
      color: neighbor?.color || '#14243c',
      align: neighbor?.align || ('left' as const),
    }
    const ref = old || neighbor,
      refCell = old ? c : neighborCell
    const desired: Block = { ...base, w, fixed: true, text: value.trim(), x: c.x + inset, y: c.y + inset }
    if (ref && refCell) {
      const left = ref.x - refCell.x
      const right =
        refCell.x + refCell.w - ref.x - ref.w + (ref.changed ? 0 : Math.max(1.25, ref.size * 0.05))
      if (ref.align === 'right' || (left > refCell.w * 0.36 && left > right * 1.5 && right >= -2)) {
        desired.align = 'right'
        desired.w -= Math.max(0, Math.min(right - inset, w * 0.3))
      } else if (!old && left > inset && left < c.w * 0.25) {
        desired.w -= left - inset
        desired.x = c.x + left
      }
    }
    const min = Math.min(6, base.size)
    let fitted = layout(desired, p)
    const fits = () => fitted.h <= h + 0.1 && fitted.lines?.every((s) => widthOf(s, fitted) <= fitted.w + 0.1)
    if (fitted.size > min && !fits()) {
      let lo = min * 4,
        hi = Math.floor(Math.min(fitted.size, 3000) * 4)
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        fitted = layout({ ...desired, size: mid / 4 }, p)
        if (fits()) lo = mid
        else hi = mid - 1
      }
      fitted = layout({ ...desired, size: lo / 4 }, p)
    }
    if (desired.text && !fits()) {
      error =
        'El texto de la fila ' +
        (c.row + 1) +
        ', columna ' +
        (c.col + 1) +
        ' es demasiado largo. Acórtalo para no invadir otras celdas.'
      break
    }
    if (old && c.ids.length === 1 && (old.lines?.length || 1) === (fitted.lines?.length || 1)) {
      if (old.y >= c.y && old.y + fitted.h <= c.y + c.h) fitted.y = old.y
      const off = old.x - fitted.x
      if (
        off >= 0 &&
        off < w * 0.42 &&
        desired.align === 'left' &&
        fitted.lines?.every((s) => widthOf(s, fitted) <= w - off)
      ) {
        fitted.x = old.x
        fitted.w -= off
      }
    } else if (
      !old &&
      neighbor &&
      neighborCell &&
      neighbor.y >= neighborCell.y &&
      neighbor.y - neighborCell.y + fitted.h <= c.h
    ) {
      fitted.y = c.y + neighbor.y - neighborCell.y
    } else fitted.y = c.y + (c.h - fitted.h) / 2
    for (const id of c.ids) if (id !== old?.id) result = update(result, id, null)
    if (old) result = update(result, old.id, desired.text ? fitted : null)
    else if (desired.text) result = { ...result, blocks: [...result.blocks, fitted] }
    changes++
  }
  return { result, error, changes }
}
export function csv(grid: Grid, values: Record<string, string>) {
  const lines = Array.from({ length: grid.rows }, () => Array<string>(grid.cols).fill(''))
  for (const c of grid.cells) lines[c.row][c.col] = values[cellKey(c)] ?? c.text
  return (
    '\ufeff' +
    lines
      .map((row) =>
        row
          .map((s) => {
            const raw = /^\s*[=+@-]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s) ? "'" + s : s
            return '"' + raw.replaceAll('"', '""') + '"'
          })
          .join(';'),
      )
      .join('\r\n')
  )
}
