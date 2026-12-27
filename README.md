<p align="center"><a href="https://offorbit.app"><img src="public/og.png" alt="OFFORBIT: put liquidity in orbit" width="820"></a></p>

# OFFORBIT

Liquidity ladders, crews and coin launches on Robinhood Chain (chain id 4663).

[offorbit.app](https://offorbit.app) · [@offorbitapp](https://x.com/offorbitapp) · [Docs](https://offorbit.app/docs)

OFFORBIT takes one deposit and spreads it over up to 40 neighbouring Uniswap price steps, in one transaction. Around that sit a trading terminal, on-chain crews that rank by the liquidity their members have working, and a launchpad that can lock a coin's pool for good.

> **$OFFORBIT** is at `0x91c43b8AD613B530F5694E320DEC5670512b822f` on Robinhood Chain. [Buy it on Pons](https://ponsfamily.com/launchpad/0x91c43b8ad613b530f5694e320dec5670512b822f). Any other address using the name is not ours. The contracts listed below run the app, and none of them is the token.

## What you can do with it

| Page | What it does |
| --- | --- |
| [Markets](https://offorbit.app/markets) | Uniswap v3 and v4 pools on Robinhood Chain with price, volume, traders, liquidity and fees. Build a ladder or swap from any of them. |
| [Terminal](https://offorbit.app/terminal) | One pool on one screen: candles, depth, live swaps, a swap ticket and the ladder builder. Runs from the keyboard. |
| [Positions](https://offorbit.app/positions) | Every v3 and v4 position your wallet holds. Collect fees or close them. |
| [Crews](https://offorbit.app/crews) | Teams of up to 32 wallets with passes, pledges and a permanent log. |
| [Map](https://offorbit.app/map) | All crews around one centre. Higher rank sits closer in. |
| [Launch](https://offorbit.app/launch) | Create a fixed-supply coin and its Uniswap v3 pool in one transaction, with an optional permanent lock. |
| [Statistics](https://offorbit.app/stats) | Totals read from the two OFFORBIT contracts and their events. |

## How a ladder works

A Uniswap position earns fees while the price is inside its range. A ladder cuts one range into adjoining positions so you can put more weight at some prices than at others.

- **Flat** gives every step the same weight.
- **Core** is heaviest at the current price.
- **Rim** is heaviest at the far edges.

Core and Rim give the heaviest step ten times the weight of the lightest. Steps above the price hold only the coin, steps below hold only what it is priced in, and the step holding the price needs both in the ratio Uniswap sets.

The whole ladder is one call to Uniswap's own position manager, and every position NFT is minted straight to your wallet. OFFORBIT never holds it. If the price moves past your limit before the transaction lands, all of it reverts. Approvals are for the amount you deposit, not unlimited.

The maths is in [`src/chain/ladder.ts`](src/chain/ladder.ts) and tested in [`tests/unit/ladder.test.ts`](tests/unit/ladder.test.ts).

## Fees

| Action | OFFORBIT takes |
| --- | --- |
| Ladders | 0% |
| Swaps | 0% |
| Launches | 0% |
| Crew passes | 5% a trade: 4% to the crew's members, 1% to the protocol. The 4% is waived while a crew is empty. |

Gas and Uniswap's own pool fee still apply.

## Contracts

| Contract | What it does | Address on Robinhood Chain |
| --- | --- | --- |
| [`OffOrbitCrews`](contracts/src/OffOrbitCrews.sol) | Crews, passes, fee split, pledges and log | `0x7350a606A4ecF2C59615066Bec5e717b034E0c0a` |
| [`OffOrbitLaunch`](contracts/src/OffOrbitLaunch.sol) | Coin factory, pool seeding and liquidity lock | `0x5d9eAEa83e80090A3248CC8165c9EDFB44DD9170` |
| [`OffOrbitCoin`](contracts/src/OffOrbitCoin.sol) | The coin the factory creates: fixed supply, no owner, no mint, no transfer fee | one per launch |

Neither Crews nor Launch has an owner, a pause or an upgrade path. That also means nobody can fix a bug after the fact. The crews treasury address can only name its own successor.

**They have not been audited by an outside firm.** They are covered by unit, fuzz, invariant and mainnet-fork tests. Start small.

Rules worth knowing before you read the code:

- Pass number n+1 costs n × 0.0001 ETH. Selling walks the same line back down and is always paid from ETH the contract already holds.
- Crew rank counts only the ETH and USDG inside pledged positions, because anyone can create a token and set its price.
- Pledging does not move the position NFT and needs no approval. A sold position stops counting at once.
- At least 80% of a launched coin's supply goes into its pool. A locked position has no function that can withdraw it, while its trading fees stay claimable.
- Log entries are at most 280 bytes, and nobody can edit or remove them.

## Where the numbers come from

There is no database and no indexer.

| Data | Source |
| --- | --- |
| Price, depth, swaps, positions, crews, launches | Read from the chain |
| Swap quotes | Uniswap's quoter contract |
| Candles, volume, trader counts | GeckoTerminal, with DexScreener as fallback for volume and liquidity |
| The "stock" mark | The on-chain beacon every Robinhood stock token points to, never the token's name |

A number that cannot be read is shown as a dash.

## Project layout

```
api/             Vercel functions: RPC relay, market list, candles, swaps, launches
contracts/       Solidity 0.8.28, Foundry: src, tests and deploy scripts
public/          Coin and crew pictures, token logos
scripts/         Deploy contracts, open crews, launch and buy coins on Pons
src/chain/       Reads and transactions: ladders, swaps, positions, crews, launches
src/gl/          WebGL drawing of the homepage light and the bin charts
src/pages/       One file per page
src/ui/          Shared components, wallet and formatting
tests/           Unit tests and mainnet-fork tests
```

Built with React 19, TypeScript, Vite, viem, TanStack Query, lightweight-charts and Motion.

## Run it

You need Node 24 or newer and [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm dev          # against Robinhood Chain
pnpm test         # ladder, market and swap maths
pnpm build        # type-check and build
```

| Variable | Use |
| --- | --- |
| `RPC_URLS` | Optional. Comma-separated upstream nodes for `/api/rpc`, tried in order. |
| `VITE_SITE_URL` | Public URL, used in share tags. |
| `VITE_PLANNER` | Set to `1` to build the ladder drafts, which pay OffRouter up to $0.01 a call. Off by default: not yet proven with a real payment. |

### Contract tests

They need [Foundry](https://getfoundry.sh).

```bash
cd contracts
forge test --no-match-contract Fork
RH_RPC=https://robinhood.drpc.org forge test --match-contract Fork
```

### On a local fork

```bash
anvil --fork-url https://robinhood.drpc.org --chain-id 4663 --port 8546
node scripts/deploy.mjs --fork
OFFORBIT_FORK=1 FORK_RPC=http://127.0.0.1:8546 pnpm dev
```

This adds a "Fork wallet" that signs through anvil. It exists only in the dev server and is never part of a build.

### Deploy the contracts

Keys live in an encrypted Foundry keystore outside this repository.

```bash
node scripts/deploy.mjs          # simulate against mainnet, sends nothing
node scripts/deploy.mjs --send   # broadcast, then write src/chain/deployments.ts
node scripts/open-crews.mjs      # check the 30 open crews; add --send to found them
```

## Risks

- A ladder can end up worth less than holding the two tokens, and fees may not make up for it.
- When price leaves your range you stop earning and hold one side, often the one that fell.
- Coins on the launch board are jokes or were made by strangers. A locked pool does not make a coin worth anything.
- Tokenised stocks have their own terms and may be restricted where you live.

## Found a bug?

Open an issue. If it puts funds at risk, message [@offorbitapp](https://x.com/offorbitapp) privately first, since the contracts cannot be paused.

## Credits

Coin and crew pictures are built from [Openclipart](https://openclipart.org) drawings (CC0). Source ids are in [`scripts/pictures/recipes.json`](scripts/pictures/recipes.json). Company logos belong to their owners. `contracts/lib` contains OpenZeppelin Contracts and forge-std under their own licences.

OFFORBIT is independent. It is not run by Robinhood or Uniswap.

© 2026 Orbitum Adventic Lab LLC
