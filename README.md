# companion-module-seraphim

A [Bitfocus Companion](https://bitfocus.io/companion) module that runs the show in
[Seraphim](https://github.com/Arty2/seraphim), from the same PC or another one on its network: blackouts, timers,
messages, Preview and Live, and the soundboard, with buttons that light by what the screens really show.

[companion/HELP.md](companion/HELP.md) says how to connect it and what it does. It needs Seraphim v0.5.5, the version it
was written against, or later, and a Companion that takes modules of API 2.1.

> **Early.** It is tested against Seraphim's own server code and inside Companion, on Linux. It has not been tried with
> the Seraphim app on Windows yet. Media, masks, patterns and presets are still to come.

## Try it

It isn't in Companion's module list. Either build a package and import it on Companion's Modules page:

```bash
corepack enable
yarn install
yarn package # writes seraphim-<version>.tgz
```

or put this folder in the one chosen as Companion's developer modules path, and run `yarn dev`.

## How it works

The module is one of Seraphim's Devices, as a phone with its remote is. It joins with the PIN, keeps the login, is sent
the whole state of the show after each change (`GET /events`), and posts requests (`POST /do`).

| File                                             |                                                                                              |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `src/protocol.ts`                                | What is sent and received                                                                    |
| `src/client.ts`                                  | The connection: certificate, joining, events, requests, connecting again                     |
| `src/timer.ts`                                   | What a timer shows at a moment, worked out here as the state only changes when the show does |
| `src/actions.ts`, `feedbacks.ts`, `variables.ts` | What Companion offers                                                                        |

Seraphim makes its own certificate, so the module remembers its fingerprint, and checks it before it sends anything.

## Tests

`yarn test` runs those that need nothing else. `test/seraphim.test.ts` runs against Seraphim's own server, when it is told
where that is:

```bash
(cd ../seraphim && cargo build -p seraphim-remote --example demo)
SERAPHIM_DEMO=../seraphim/target/debug/examples/demo \
SERAPHIM_VECTORS=../seraphim/crates/seraphim-remote/web/vectors.json \
yarn test
```

CI does so with the commit named in `.github/workflows/node.yaml`.

## License

MIT, see [LICENSE](LICENSE).
