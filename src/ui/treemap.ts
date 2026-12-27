export type Tile<T> = { item: T; x: number; y: number; w: number; h: number }

/** Squarified treemap (Bruls, Huizing, van Wijk): areas in proportion to value, tiles as square as they can be. */
export function treemap<T>(items: T[], value: (t: T) => number, width: number, height: number): Tile<T>[] {
  const rows = items.map((item) => ({ item, v: value(item) })).filter((r) => r.v > 0).sort((a, b) => b.v - a.v)
  const total = rows.reduce((a, r) => a + r.v, 0)
  if (!total || width <= 0 || height <= 0) return []
  const areas = rows.map((r) => (r.v / total) * width * height)
  const out: Tile<T>[] = []
  let [x, y, w, h] = [0, 0, width, height]
  const worst = (sum: number, max: number, min: number, side: number) => Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min))
  for (let i = 0; i < rows.length; ) {
    const side = Math.min(w, h)
    let j = i + 1
    let sum = areas[i]
    while (j < rows.length && worst(sum + areas[j], areas[i], areas[j], side) <= worst(sum, areas[i], areas[j - 1], side)) sum += areas[j++]
    const thick = sum / side
    let at = 0
    for (; i < j; i++) {
      const long = areas[i] / thick
      out.push(w >= h ? { item: rows[i].item, x, y: y + at, w: thick, h: long } : { item: rows[i].item, x: x + at, y, w: long, h: thick })
      at += long
    }
    if (w >= h) { x += thick; w -= thick } else { y += thick; h -= thick }
  }
  return out
}
