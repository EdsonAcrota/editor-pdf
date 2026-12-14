import { fresh, layout, uid, type Sheet, type Block } from './model'
import { readingOrder } from './structureModel'
export type Segment = { page: number; text: string }
export type Target = { pageId: string; id: string; before: string; start: number; end: number }
export function pageRange(range: string, n: number) {
  if (!range.trim()) return Array.from({ length: n }, (_, i) => i)
  const set = new Set<number>()
  for (const part of range.split(',')) {
    const m = /^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(part)
    if (!m) return []
    const a = Number(m[1]),
      b = Number(m[2] || m[1])
    if (a < 1 || b > n || b < a) return []
    for (let i = a; i <= b; i++) set.add(i - 1)
  }
  return [...set]
}
export function chunks(pages: Sheet[], indices: number[]) {
  const out: Segment[] = []
  for (const i of indices) {
    const page = i + 1
    const sorted = readingOrder(pages[i])
    let buffer = ''
    for (const block of sorted) {
      let s = block.text.trim()
      if (buffer && buffer.length + s.length > 950) {
        out.push({ page, text: buffer })
        buffer = ''
      }
      while (s.length > 1150) {
        const idx = s.lastIndexOf(' ', 1100),
          split = idx > 400 ? idx : 1100
        out.push({ page, text: s.slice(0, split) })
        s = s.slice(split).trim()
      }
      buffer += (buffer ? '\n' : '') + s
    }
    if (buffer) out.push({ page, text: buffer })
  }
  return out
}
const join = (a: Segment[]) => a.map((c) => '[p. ' + c.page + ']\n' + c.text).join('\n\n')
// Prefer the most relevant snippets for a question. Sample across the whole
// document for a synthesis, and explicitly mark all partial context in the UI.
export function contextOf(input: Segment[], budget: number, question = '') {
  const full = join(input)
  if (full.length <= budget) return { context: full, partial: false, parts: input }
  if (input.length === 1) return { context: full.slice(0, budget), partial: true, parts: input }
  const tokens = (s: string) =>
    s
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[\p{L}\d]{3,}/gu) || []
  const terms = new Set(tokens(question))
  let parts: Segment[] = []
  if (terms.size) {
    const scored = input
      .map((part, i) => ({
        part,
        i,
        score: [...new Set(tokens(part.text))].filter((s) => terms.has(s)).length,
      }))
      .sort((a, b) => b.score - a.score)
    let left = budget
    const selected = scored.filter((s) => {
      const cost = s.part.text.length + 20
      if (cost > left) return false
      left -= cost
      return true
    })
    parts = selected.sort((a, b) => a.i - b.i).map((s) => s.part)
  } else {
    const count = Math.min(input.length, Math.max(1, Math.floor(budget / 1200)))
    for (let i = 0; i < count; i++)
      parts.push(input[Math.round((i * (input.length - 1)) / Math.max(1, count - 1))])
  }
  return { context: join(parts).slice(0, budget), partial: true, parts }
}

export function replacedText(t: Target, text: string) {
  return t.before.slice(0, t.start) + text + t.before.slice(t.end)
}

export function changedNumbers(before: string, after: string) {
  const digits = (s: string) => s.match(/\p{Nd}+(?:[.,\/:–-]\p{Nd}+)*%?/gu) || []
  const a = digits(before),
    b = digits(after)
  return a.length !== b.length || a.some((v, i) => v !== b[i])
}
export function responsePages(text: string, title: string): Sheet[] {
  const base: Sheet = { uid: '', src: null, w: 595.276, h: 841.89, blocks: [], hidden: [], blank: true }
  const box = layout({ ...fresh(45, 99), size: 12, lineHeight: 1.48, w: 505, text, fixed: true }, base)
  const result: Sheet[] = []
  const lines = box.lines || []
  for (let offset = 0; offset < lines.length; offset += 38) {
    const piece = lines.slice(offset, offset + 38)
    const header: Block = layout(
      { ...fresh(45, 44), size: 21, bold: true, text: title, w: 505, color: '#1b4396' },
      base,
    )
    const body = {
      ...box,
      id: uid(),
      lines: piece,
      text: piece.join('\n'),
      h: piece.length * box.size * box.lineHeight,
    }
    result.push({ ...base, uid: uid(), blocks: [header, body] })
  }
  return result
}
