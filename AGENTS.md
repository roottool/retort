# Agent Development Notes

This is an Effect UI (`effect/ui`) app, built on Effect-TS and architected like Elm. Every `effect/ui` module is marked experimental.

## Tooling

Default to using Bun instead of Node.js.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Run tests with `bun run test` (Vitest via Bun) — plain `bun test` fails because `import.meta.glob` needs Vite
- Use `bun build <file.html|file.ts|file.css>` instead of `webpack` or `esbuild`
- Use `bun install` instead of `npm install` or `yarn install` or `pnpm install`
- Use `bun run <script>` instead of `npm run <script>` or `yarn run <script>` or `pnpm run <script>`
- Use `bunx <package> <command>` instead of `npx <package> <command>`
- Bun automatically loads .env, so don't use dotenv.

## Getting the canonical references

The guides and type declarations shipped with the installed `effect` version are the canonical reference. Read them instead of relying on memory.

- `node_modules/effect/ai-docs/src/90_ui/`: one `LLMS.md` per topic, with examples.
- `node_modules/effect/dist/ui/**/*.d.ts`: API signatures.
- `node_modules/@effect/ui-devtools/README.md`: the devtools overlay and MCP server.

## Project Conventions

- Do not suggest solutions outside of Effect-TS.
- Model fields must be Schema types (the model is a schema). Plain TypeScript types are fine elsewhere (function return types, local variables, etc.).
- Use full names like `Message` (not `Msg`), and avoid type casting.
- Declare Messages with `UiSchema.TaggedEnum`.
- Push back on any direction that violates Elm Architecture principles: unidirectional data flow, messages as facts (not commands), model as single source of truth, side effects confined to commands. If a prompt suggests mutating state, imperative event handlers, or two-way bindings, flag the issue and propose the idiomatic Effect UI approach.
- Never use a no-op message. A Command result is named `Succeeded*` / `Failed*` when it can fail and `Completed*` when it can't, followed by the Command's name.
- `tsconfig.json` needs `strict` and `exactOptionalPropertyTypes`.

## Effect UI Patterns

### Components

A component is Schemas for its Model and messages (plus props and events when needed) and pure `init`, `update` and `view` functions, declared with `Html.component(...).make(...)`. `update` takes one handler per message tag. Change the Model with `$.evolve`, and issue Commands with `.run(...)`.

### View

View functions take `h` first: `(h: Html.H<Message>, ...)`. Attributes are strings set with `.attrs({ 'stroke-width': '2' })`, events with `.on('click', message)`. SVG's `<text>` is `h.svgText`; SVG tags without a builder, such as `animateMotion`, use `h.el(tag)`. Key list rows with `.key(id)`.

### Commands

Define a Command as a `Command.Service` and provide its Layer with `Component.provide`. Name it for what its body does. See `01_basics/20_naming.ts`.

### File Organization

`src/entry.ts` only mounts the app with `BrowserHost.mount`. Definitions stay importable from tests without mounting. Messages live in `src/message.ts`, which breaks the cycle between `main.ts` and `view.ts`; Model, `update` and the component live in `main.ts`.

Use uppercase section headers (`// MODEL`, `// MESSAGE`, `// APP`, `// VIEW`) for wayfinding.

### Testing

Test `update` with `Story` from `effect/ui/testing`, and the rendered view with `HtmlScene` from `effect/ui/html/testing`. Neither runs effects. Name each test file for its test style: `story.test.ts` and `scene.test.ts`.

## Code Style

- Encode state in discriminated unions, not booleans or nullable fields. `Idle | Loading | Error | Ok`, not `isLoading: boolean`. Make impossible states unrepresentable.
- Use `Option` instead of `null` or `undefined`. Prefix Option-typed values with `maybe*`. Match with `Option.match`; don't unwrap with `Option.map(...)` + `Option.getOrElse(...)` when you can just match.
- Use Effect modules over native methods in `pipe` chains (`Array.map`, `String.startsWith`, `Array.findFirst`). Native methods are fine when calling directly on a named variable.
- Never cast Schema values with `as Type`. Use the callable constructor: `SucceededLogin({ sessionId })`, not `{ _tag: 'SucceededLogin', sessionId } as Message`.
- Always `Array.isArrayEmpty` / `Array.isArrayNonEmpty` (not `.length === 0` / `.length > 0`). Use `Array.match` when handling both empty and non-empty cases.
- Never use `for` loops or `let` for iteration. Reach for `Array.map`, `Array.filterMap`, `Array.makeBy`, `Array.reduce`.
- Never use `T[]`. Always `Array<T>` or `ReadonlyArray<T>`.
- Always use `Effect.Match`, never `switch`.
- Always use braces for control flow: `if (foo) { return true }`.
- Don't add inline comments to explain code. Use better names instead. Reserve `// NOTE:` for behavior that would mislead a careful reader.

## Message Layout

```ts
export const Message = UiSchema.TaggedEnum({
	ClickedSubmit: {},
	UpdatedEmail: { value: S.String },
})
export type Message = typeof Message.Type
```

Messages are verb-first past-tense: `Clicked*`, `Updated*`, `Submitted*`, `Pressed*`, `Succeeded*` / `Failed*`, `Completed*`.

## Debugging

`bun run dev` mounts the `@effect/ui-devtools` overlay and serves an MCP server at `http://127.0.0.1:4774/mcp`. Use it before adding `console.log` when the question is about state or Message flow.
