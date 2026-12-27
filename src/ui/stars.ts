import { useSyncExternalStore } from 'react'

// Starred pools live in this browser only.
const KEY = 'offorbit.stars'
const heard = new Set<() => void>()
let stars: ReadonlySet<string> = read()
function read(): ReadonlySet<string> {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return new Set(Array.isArray(x) ? x.filter((i) => typeof i === 'string') : [])
  } catch { return new Set() }
}
export function star(id: string) {
  const next = new Set(stars)
  if (!next.delete(id)) next.add(id)
  stars = next
  try { localStorage.setItem(KEY, JSON.stringify([...next])) } catch { /* private mode */ }
  for (const f of heard) f()
}
export const useStars = () => useSyncExternalStore((f) => { heard.add(f); return () => heard.delete(f) }, () => stars)
