const AGES: [string, number][] = [['h24', 24], ['h6', 6], ['h1', 1], ['m30', 0.5], ['m15', 0.25], ['m5', 1 / 12]]

/** Work back from percent changes to the prices they were measured from. */
export function trailOf(pcts: any): [number, number][] {
  const back = AGES.flatMap(([k, hours]): [number, number][] => { const x = parseFloat(pcts?.[k]); return !(x > -100) ? [] : [[hours, 1 / (1 + x / 100)]] })
  return back.length ? [...back, [0, 1]] : []
}
