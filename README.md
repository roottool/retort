# retort

A web page that shows you the infrastructure that is currently serving it.

Deploy the sample stack, feed its state back into a rebuild and redeploy, open the URL, and
you're looking at a diagram of the exact Cloudflare resources rendering that diagram in front
of you — the `Api` Worker serves this viewer as a static asset, and the graph built into the
viewer comes from that same Worker's deployment state.

Under the hood, `retort` reads the deployment state of a Cloudflare stack managed by
[Alchemy](https://alchemy.run) (Infrastructure-as-Effects), extracts a dependency graph of
the cloud resources, and renders it with [Effect UI](https://ui.effect.website) (the
experimental `effect/ui` frontend framework). Both are built on
[Effect](https://effect.website), the TypeScript functional ecosystem.

The name is a play on alchemy: a _retort_ is a vessel used in distillation, and also what
the retort pouch, a sealed ready-made meal, is named after. The graph leans into the
distillation side: nodes render as flasks filled with a gradient liquid, and dependency
edges carry a flowing droplet animation.

## History

The first version was built with [Foldkit](https://foldkit.dev) and later moved to
`effect/ui`, which ships inside the `effect` package. The graph Schema (`src/schema.ts`)
and the layout calculation (`src/layout.ts`) did not change in the move.

## What it does

Alchemy can persist deployment state as plain JSON files on disk (via
`State.localState()`) instead of a remote state store. This project reads that local
state, extracts a dependency graph of your cloud resources (which resource binds to
which), and renders it as an interactive diagram in the browser.

The sample stack's `Api` Worker also serves this project's own built viewer as a static
asset (see `alchemy.run.ts`) — so once rebuilt and redeployed with its parsed state, the graph
it shows is its own.

## Scope

- **Cloudflare only.** Other providers (AWS, etc.) are out of scope.
- This is a throwaway proof of concept, not a maintained package. There is no npm
  publish plan.

## Prerequisites

- A Cloudflare account.
- [Bun](https://bun.sh).

## Getting started

```bash
bun install

# Build the viewer so the Api Worker has something under ./dist to deploy as
# a static asset (see alchemy.run.ts).
bun run build

# Deploy the sample stack (KV Namespace + D1 Database + 2 Workers) to
# Cloudflare. This writes local state files under .alchemy/state/ (gitignored
# — they contain real account/resource identifiers). `alchemy deploy` defaults to the
# `live_$USER` stage, so name the stage to keep updating a `dev_$USER` stack.
bunx alchemy deploy --stage "dev_$USER"

# Read that stage's files under .alchemy/state/ and write src/graph.generated.json.
bun run parse-alchemy --stage "dev_$USER"

# The graph is embedded into the bundle at build time (import.meta.glob), so
# rebuild and redeploy to the same stage to show it on the deployed page.
bun run build
bunx alchemy deploy --stage "dev_$USER"

# Start the dev server (hot-reloading; separate from the static build above).
bun run dev
```

Open the dev server URL and you'll see each resource as a labeled box, with edges
showing which resource binds to which (e.g. the `Api` Worker binding a KV Namespace, a
D1 Database, the `Auth` Worker via a service binding, and the static assets it serves).
Clicking a node highlights it and its directly connected neighbors, dimming the rest of
the graph.

If you skip the deploy/parse steps, the app falls back to a small built-in dummy graph
(same shape as the sample stack) so the viewer still renders something out of the box.

## Checking a diagram against the stack

`infra.retort` is a hand-written diagram of the stack in `alchemy.run.ts`. Each line is a
chain of resource `logicalId`s joined by `->`. Blank lines and lines starting with `#` are
ignored.

```
Api -> Auth -> Db
Api -> Sessions
```

`bun run typecheck` checks it against `infra.snapshot.json`, which is committed and holds
only logicalIds, resource types and edges. A name that doesn't exist, or an edge the stack
doesn't have, is a type error on that name. Leaving something out is not an error.

```
infra.retort(2,16): error TS2339: Property 'Sessions' does not exist on type 'ConnectionsFrom_Auth'.
```

### Mermaid

The same check reads Mermaid flowcharts, in `.mmd` files and in `mermaid` code blocks inside
`.md` files. A file is checked when it is in `include` in `tsconfig.json`. In Markdown, only
blocks with a `%% retort` line are checked, so unrelated diagrams can stay. This one is:

```mermaid
%% retort
flowchart LR
  Api[Api: serves the viewer] --> Auth & Sessions & Viewer
  Auth --> Db[(Db)]
```

- The node id is the resource's `logicalId`; labels are free text. Every node has to be a
  resource, so an id like `User` is an error.
- `-->`, `-.->` and `==>` work, with or without text, and so do `&` and `subgraph`.
- Other links (`---`, `<-->`, `--x`, ...) and other diagram types are errors in a checked
  diagram, never skipped.

### Snapshot

The snapshot comes from evaluating `alchemy.run.ts`, so it needs no deploy and no
Cloudflare credentials, and a diagram can be checked while you are still writing the stack.
Regenerate it after changing the stack. `check-snapshot` writes nothing and exits 1 with
the differences when the committed file is out of date.

```bash
bun run generate-snapshot
bun run check-snapshot
```

CI runs `typecheck` and `check-snapshot` on every pull request, without Cloudflare
credentials, so a false diagram or a stale snapshot turns the pull request red.

The check is a TypeScript 7.1 [content mapper](https://www.typescriptlang.org/docs/handbook/content-mappers/implementation.html)
(`packages/retort-mapper`). A content mapper is a program that `tsc` launches, so
TypeScript only runs it if you opt in with `--runExternalCode` on the command line; it
can't be set in `tsconfig.json`. Without the flag `tsc` stops with `TS18068`.

For the same errors in VS Code (1.126 or later):

1. Install the [TypeScript 7](https://marketplace.visualstudio.com/items?itemName=TypeScriptTeam.native-preview)
   extension and trust the workspace; it doesn't run in Restricted Mode.
2. Keep the `js/ts.contentMappers.enabled` setting on (the default). `bun` must be on the
   editor's `PATH`.
3. Open a `.ts` file such as `src/main.ts` first, then `infra.retort`. Opening only
   `infra.retort` doesn't start the extension.

Editor errors have not been tried for `.mmd` and `.md`; `bun run typecheck` covers both.

## Scripts

| Command                     | Description                                                  |
| --------------------------- | ------------------------------------------------------------ |
| `bun run dev`               | Start the Vite dev server                                    |
| `bun run build`             | Build for production                                         |
| `bun run preview`           | Preview the production build                                 |
| `bun run parse-alchemy`     | Regenerate `src/graph.generated.json` from `.alchemy/state/` |
| `bun run generate-snapshot` | Regenerate `infra.snapshot.json` from `alchemy.run.ts`       |
| `bun run check-snapshot`    | Check that `infra.snapshot.json` matches `alchemy.run.ts`    |
| `bun run typecheck`         | Type-check the code, `infra.retort` and the diagram above    |
| `bun run test`              | Run the test suite (`vitest`)                                |
| `bun run lint`              | Lint `src/`, `scripts/` and `packages/` (`oxlint`)           |
| `bun run format`            | Format the repo (`oxfmt`)                                    |

`parse-alchemy` reads one stage at a time. Without `--stage` it uses `$ALCHEMY_STAGE`, or
the only stage there is; if several match, it lists them and stops.
`--stack` tells apart stacks that share a stage name.

## How the graph is derived

Each Alchemy state file (one per resource) has a `bindings` array listing what that
resource depends on. The `Api` Worker's state file, for example, lists the KV Namespace,
D1 Database, and `Auth` Worker it binds to, each with a binding `type` (`kv_namespace`,
`d1`, `service`, etc.) and a `sid`, the binding's name in `env`. Nodes come from each file's
`logicalId` / `resourceType`, edges from `bindings`.

The name in `env` can differ from the target's `logicalId`, so `extractGraph` finds the
target by the identifier the binding carries (a D1 binding's `databaseId`, a service
binding's Worker name, ...), matched against the attributes (`attr`) in the other state
files. If no resource matches that way, it falls back to the one whose
`logicalId` equals the `sid`. A binding that matches neither way, such as a plain text
variable, gets no edge.

The one exception is the static assets a Worker serves (`assets` in `alchemy.run.ts`):
that's a plain prop on the Worker's own state file, not a `bindings` entry, so
`extractGraph` (`src/extractGraph.ts`) special-cases it — a Worker with `props.assets` set
gets a synthetic `Viewer` node and an edge pointing at it. `scripts/parse-alchemy.ts` only
finds, reads and decodes the state files and writes the result.

## Built on Effect — testing & devtools

The viewer itself is as much a demo of Effect UI's testing and devtools story as it is a
demo of the graph it renders:

- **Schema-validated at every boundary.** `scripts/parse-alchemy.ts` decodes each raw
  Alchemy state file with an Effect `Schema.Struct` (defined in `src/extractGraph.ts`)
  before it ever becomes a node/edge — unrelated fields (account IDs, most of `attr` and
  `props`, ...) are silently dropped, and the identifiers used to match bindings never reach
  `graph.generated.json`. `src/main.ts`
  decodes that generated file again at runtime with `Schema.decodeUnknownOption`, so a
  malformed or stale `graph.generated.json` falls back to `dummyGraph` instead of crashing
  the app.
- **`update` tested with no DOM at all.** `src/story.test.ts` uses `Story` from
  `effect/ui/testing` to send messages straight to the component's `update` and assert on
  the resulting model and pending commands.
- **`view` tested without a browser.** `src/scene.test.ts` uses `HtmlScene` from
  `effect/ui/html/testing` to drive the real `view` + `update` pair and assert on the
  rendered view — e.g. clicking the `Sessions` node and checking the detail text.
- **Time-travel devtools, live.** The `@effect/ui-devtools` Vite plugin (`vite.config.ts`)
  mounts an inspector overlay during `bun run dev` only; production builds don't include
  it. The same plugin serves an MCP server at `http://127.0.0.1:4774/mcp` so AI agents can
  list messages, inspect and diff models, and time-travel. Dispatching messages from an
  agent is off unless the plugin is given `dispatch: true`.

## Known limitations

- No file-watching / live reload of `.alchemy/state/` yet; re-run `bun run parse-alchemy`
  after each deploy. The deployed page shows the new graph only after another
  `bun run build` and `alchemy deploy`.

## Related projects

`retort` is deliberately narrow: it reads local state and draws the binding
graph. If you want a dashboard, look at these instead:

- [alchemy-run/alchemy#1640](https://github.com/alchemy-run/alchemy/pull/1640) —
  the official dashboard (draft): `alchemy dashboard`, `deploy --ui`, plan
  approval and apply progress in the browser, hosted variants for Cloudflare
  and AWS.
- [pkishorez/monorepo — alchemy-console](https://github.com/pkishorez/monorepo/tree/main/apps/alchemy-console) —
  a multi-store console for browsing remote state and safely deleting stages.

Neither draws a dependency graph, and neither is built on Effect UI.

## Versions

Built and deployed against `alchemy` 2.0.0-beta.88 and `effect` 4.2.2 (December 2026).
The diagram check needs TypeScript 7.1 (`bun.lock` pins 7.1.2). Alchemy is still in beta
and `effect/ui` is experimental; both change quickly. If it stops working, pin to those
versions.

## License

MIT — see [LICENSE](./LICENSE).
