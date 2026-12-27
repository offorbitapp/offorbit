import { useId, type CSSProperties } from 'react'

/** The logo: seven rays, then seven half discs, clockwise from the top. Each has its angle from the centre. */
const SHAPES: [string, number][] = [
  ['M37.63 21.93L48.97 1.85A1.18 1.18 0 0 1 51.03 1.85L62.37 21.93A30.68 30.68 0 0 0 37.63 21.93Z', -90.2],
  ['M64.91 23.19L88.51 19.62A1.06 1.06 0 0 1 89.64 21.08L80.04 43.78A30.68 30.68 0 0 0 64.91 23.19Z', -37.0],
  ['M80.28 45.1L98.8 61.39A0.94 0.94 0 0 1 98.43 63.0L73.48 69.75A30.68 30.68 0 0 0 80.28 45.1Z', 14.8],
  ['M73.12 70.16L69.69 93.18A1.14 1.14 0 0 1 67.87 93.92L50.29 80.68A30.68 30.68 0 0 0 73.12 70.16Z', 66.1],
  ['M49.71 80.68L32.13 93.92A1.14 1.14 0 0 1 30.31 93.18L26.88 70.16A30.68 30.68 0 0 0 49.71 80.68Z', 114.0],
  ['M26.52 69.75L1.57 63.0A0.94 0.94 0 0 1 1.2 61.39L19.72 45.1A30.68 30.68 0 0 0 26.52 69.75Z', 165.2],
  ['M19.96 43.78L10.36 21.08A1.06 1.06 0 0 1 11.49 19.62L35.09 23.19A30.68 30.68 0 0 0 19.96 43.78Z', -143.2],
  ['M78.77 12.98A8.70 8.60 26.0 0 1 63.14 5.35Z', -63.1],
  ['M98.3 49.48A8.87 8.74 76.4 0 1 94.13 32.23Z', -11.0],
  ['M79.76 86.0A8.57 8.19 130.5 0 1 90.88 72.97Z', 39.8],
  ['M41.61 95.01A8.39 8.25 180.0 0 1 58.39 95.01Z', 90.2],
  ['M9.12 72.97A8.57 8.19 229.5 0 1 20.24 86.0Z', 140.2],
  ['M5.87 32.23A8.87 8.74 -76.4 0 1 1.7 49.48Z', -169.0],
  ['M36.86 5.35A8.70 8.60 -26.0 0 1 21.23 12.98Z', -117.6],
]
const STOPS: [number, string][] = [[0, '#FF8B78'], [0.13, '#F595A2'], [0.3, '#E59FD0'], [0.52, '#CF8BDC'], [0.75, '#B172DC'], [1, '#8042DC']]

export function Mark({ size = 26 }: { size?: number }) {
  const id = useId()
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className="mark" aria-hidden="true">
      <defs><linearGradient id={id} gradientUnits="userSpaceOnUse" x1="14" y1="16" x2="80" y2="86">{STOPS.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}</linearGradient></defs>
      <g fill={`url(#${id})`}>{SHAPES.map(([d, a], i) => <path key={i} d={d} style={{ '--i': i % 7, '--x': Math.cos((a * Math.PI) / 180).toFixed(3), '--y': Math.sin((a * Math.PI) / 180).toFixed(3) } as CSSProperties} />)}</g>
    </svg>
  )
}
