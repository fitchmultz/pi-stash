# Code quality records

## Appendix B: Adoption record

- **Repository and standard:** `fitchmultz/pi-stash` adopts the [Strict Oxlint and Oxfmt Engineering Standard v5.8](https://fitchhub.com/standards/oxlint-oxfmt/v5.8.md).
- **Runtimes and package manager:** Node.js 24.22.3 through 24.x, or 26.13.1 and later; npm 12.2.0 is declared in `package.json`. The minimum Pi version is 1.7.0. Pi loads the extension directly, and Node strips types for tests and fixtures.
- **Locked tools:** Oxlint 1.96.0 with tsrs 7.1.0-beta.tsrs8, Oxfmt 0.81.0, TypeScript 7.0.2, and `@oxlint/plugins` 1.96.0 for the directive rule. Development uses `@types/node` 24.19.1 and both Pi host packages at 1.7.0.
- **Configuration and source profiles:** [`.oxlintrc.json`](../.oxlintrc.json) applies Appendix A to `extensions/` and `scripts/`, with the test profile applied to `test/*.test.ts` and test-only `test/fixtures/`. Section 6.4's aliased `nodeTest` allowance applies only to `test/*.test.ts`; lifecycle hooks return `void` and need no allowance. [`tsconfig.json`](../tsconfig.json) checks these same directories in one TypeScript project with checked JavaScript for the scripts. There are no handwritten declarations.
- **Stricter local rule:** Production `max-params` stays at four. Existing production functions fit this limit without extra wrappers or parameter objects. Tests retain the standard limit of six.
- **Formatting and generated files:** [`.oxfmtrc.json`](../.oxfmtrc.json) configures Oxfmt for maintained source, Markdown, YAML, and JSON. npm owns `package-lock.json`; Oxfmt excludes it. The published package contains the TypeScript extension sources and needs no build step.
- **Acceptance and local safeguards:** `npm run check` aggregates formatting, type-aware lint, typecheck, source coverage, policy verification, tests, and the npm pack dry run. The coverage gate checks compiler and linter file membership, formatter selection count, and unexpected nested configs. The policy gate verifies baseline floors for `.oxlintrc.json`, `.oxfmtrc.json`, `tsconfig.json`, and the recorded exception sites below. The [directive plugin](../scripts/oxlint-suppressions-plugin.mjs) rejects unrecorded, blanket, self-targeted, range, and multi-rule lint disables as well as `@ts-ignore`, `@ts-nocheck`, and `@ts-expect-error` comments in checked JS files. Oxlint independently rejects unused directives. `test/standards.test.ts` covers the repository's directive, source-coverage, and policy checks.
- **Verification:** The [v5.8 adoption pull request](https://github.com/fitchmultz/pi-stash/pulls?q=is%3Apr+head%3Achore%2Foxlint-oxfmt-v5-8) records the tested revision, installed versions, and command results. `npm run check:compat` adds native Pi installation and RPC checks. The Pi compatibility workflow records hosted results for the latest official Pi and Fitch Pi targets.

## Quality exceptions

These four exceptions were checked with Oxlint 1.96.0 and tsrs 7.1.0-beta.tsrs8. The directives apply only to the named operations; lint remains enabled elsewhere.

### QX-002: Parse a configured `KeyId`

- **Rule and scope:** `typescript/no-unsafe-type-assertion` on `return value as KeyId` in `resolveShortcut` in [`extensions/stash.ts`](../extensions/stash.ts).
- **Contract and comparison:** `@earendil-works/pi-tui` 1.7.0 declares `KeyId` in `dist/keys.d.ts`, but provides no runtime validator for a keybinding string. The parser checks that the value is a nonblank string before the cast. [The supported configuration](reference.md#shortcut-configuration) accepts nonblank strings without validating keybinding syntax. Duplicating the SDK's `KeyId` union would drift and could reject previously accepted configuration.
- **Remaining assumption and verification:** The cast does not prove that the string names a valid binding; an invalid binding does not match input. Other value and object checks remain active. `npm test` covers default, disabled, custom, and invalidly typed configurations. Revisit if Pi exposes a validator compatible with this contract.

### QX-003: Register the extension with partial test doubles

- **Rule and scope:** `typescript/no-unsafe-type-assertion` on `piStash(api as unknown as ExtensionAPI)` in [`test/stash.test.ts`](../test/stash.test.ts) and [`test/fixtures/stash-process.ts`](../test/fixtures/stash-process.ts).
- **Contract and comparison:** The test doubles capture commands, events, and shortcuts or invoke only the stash command in an isolated child. The SDK interface in `@earendil-works/pi-coding-agent` 1.7.0 requires host APIs and event overloads these tests never call. Implementing the full SDK interface in the doubles would duplicate host behavior without testing it.
- **Remaining assumption and verification:** The test implementations assume the extension calls only the captured methods and uses the context members supplied by each test. `npm test` runs the command and concurrency suites; the native UI test and `npm run check:compat` also exercise the extension against the real SDK and CLI. Revisit if Pi ships a supported partial-mock API.

### QX-004: Observe the native UI in both terminal modes

- **Rule and scope:** `typescript/no-unsafe-type-assertion` on the `InteractiveMode` cast in `hostInternals` in [`test/native-ui.test.ts`](../test/native-ui.test.ts).
- **Contract and comparison:** `@earendil-works/pi-coding-agent` 1.7.0 declares `renderer` and `switchTuiMode` as private in `dist/modes/interactive/interactive-mode.d.ts`. The test reads the actual screen and switches between fullscreen and regular modes. Removing the cast without a public alternative would lose those rendered assertions and native mode coverage.
- **Remaining assumption and verification:** The test assumes the named private members and screen layout structures match `HostInternals`. It asserts on the native rendered output and uses public APIs for the rest of the flow. `npm test` runs the test. Revisit if the host exposes a public mode switch and screen observer, or if the private contract changes.

### QX-006: Settle a fixture child's async message handler

- **Rule and scope:** `typescript/no-misused-promises` on the `process.on("message", async ...)` callback in [`test/fixtures/stash-process.ts`](../test/fixtures/stash-process.ts).
- **Contract and comparison:** Node's event listener does not await callback results. The child replies through IPC when the stash command settles. The handler catches command rejections and reports the original failure as a string. Adding an ignored Promise or artificial callback chain would not improve ownership of that work.
- **Remaining assumption and verification:** Unexpected exceptions outside the catch fail the child and the parent's awaited IPC test. `npm test` runs the eight-child concurrency suite. The directive does not weaken Promise checks on other callbacks. Revisit if the fixture moves to a request API that owns async completion.

The old `QX-001` registration exception is now the defined Section 6.4 mapping. `QX-005` is no longer needed because the smoke script can pass `undefined` to its resolver. `QX-007` is obsolete because tsrs is the required backend.
