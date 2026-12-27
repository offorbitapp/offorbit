// Written by scripts/deploy.mjs. A null address means "not deployed yet" and the app says so.
export type Deployment = { address: `0x${string}` | null; block: number }
export const DEPLOYMENTS: { crews: Deployment; launch: Deployment } = {
  crews: { address: '0x7350a606A4ecF2C59615066Bec5e717b034E0c0a', block: 147423377 },
  launch: { address: '0x5d9eAEa83e80090A3248CC8165c9EDFB44DD9170', block: 147423382 },
}
