import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test as nodeTest } from "node:test";
import { parseJsonc } from "../scripts/check-policy.mjs";

const root = resolve(import.meta.dirname, "..");

function runOxlint(cwd: string, file: string): { status: number | null; output: string } {
  const result = spawnSync(
    join(root, "node_modules/.bin/oxlint"),
    ["-c", join(cwd, ".oxlintrc.json"), "--deny-warnings", file],
    { cwd, encoding: "utf8" },
  );
  return { status: result.status, output: result.stdout + result.stderr };
}

nodeTest("the configured directive policy accepts documented sites and rejects bypasses", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-stash-directives-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  copyFileSync(join(root, ".oxlintrc.json"), join(dir, ".oxlintrc.json"));
  mkdirSync(join(dir, "scripts"));
  copyFileSync(
    join(root, "scripts/oxlint-suppressions-plugin.mjs"),
    join(dir, "scripts/oxlint-suppressions-plugin.mjs"),
  );
  mkdirSync(join(dir, "docs"));
  writeFileSync(
    join(dir, "docs/code-quality.md"),
    [
      "# Code quality records",
      "",
      "## Quality exceptions",
      "",
      "### QX-TEST: Fixture exception",
      "",
      "- **Rule and scope:** `eslint/no-debugger` on [`fixture.mjs`](../fixture.mjs).",
      "",
    ].join("\n"),
  );

  const file = join(dir, "fixture.mjs");
  const cases = [
    {
      target: file,
      source:
        "// oxlint-disable-next-line eslint/no-debugger -- QX-TEST: fixture reason\ndebugger;\n",
      diagnostic: null,
    },
    {
      target: file,
      source: "// oxlint-disable-next-line eslint/no-debugger -- QX-FAKE: unrecorded\ndebugger;\n",
      diagnostic: /is not recorded/,
    },
    {
      target: file,
      source:
        "// oxlint-disable-next-line eslint/no-var -- QX-TEST: wrong rule\nexport var x = 1;\n",
      diagnostic: /is not recorded/,
    },
    {
      target: join(dir, "other.mjs"),
      source: "// oxlint-disable-next-line eslint/no-debugger -- QX-TEST: wrong file\ndebugger;\n",
      diagnostic: /is not recorded/,
    },
    {
      target: file,
      source: "// oxlint-disable-next-line eslint/no-debugger\ndebugger;\n",
      diagnostic: /must cite a recorded exception/,
    },
    {
      target: file,
      source: "// oxlint-disable eslint/no-debugger -- QX-TEST: fixture reason\ndebugger;\n",
      diagnostic: /single-line oxlint-disable-next-line/,
    },
    {
      target: file,
      source:
        "// eslint-disable-next-line eslint/no-debugger -- QX-TEST: fixture reason\ndebugger;\n",
      diagnostic: /single-line oxlint-disable-next-line/,
    },
    {
      target: file,
      source:
        "// oxlint-disable-next-line eslint/no-debugger, eslint/no-var -- QX-TEST: fixture reason\nexport function f() { var _x = 1; debugger; }\n",
      diagnostic: /single-line oxlint-disable-next-line/,
    },
    {
      target: file,
      source:
        "// oxlint-disable-next-line eslint/no-debugger eslint/no-var -- QX-TEST: fixture reason\nexport function f() { var _x = 1; debugger; }\n",
      diagnostic: /single-line oxlint-disable-next-line/,
    },
    {
      target: file,
      source: "// oxlint-disable-next-line -- QX-TEST: fixture reason\ndebugger;\n",
      diagnostic: /Blanket or self-targeted lint directive/,
    },
    {
      target: file,
      source: "// oxlint-disable-next-line repo-policy/documented-disables\ndebugger;\n",
      diagnostic: /Blanket or self-targeted lint directive/,
    },
    {
      target: file,
      source:
        "/* oxlint-disable-line eslint/no-debugger\n -- QX-TEST: fixture reason */\ndebugger;\n",
      diagnostic: /disable-line.*single line|disable-line.*multiple lines/,
    },
    {
      target: file,
      source: "// @ts-nocheck\nexport const x = 1;\n",
      diagnostic: /TypeScript suppression comments/,
    },
    {
      target: file,
      source: "// @ts-ignore\nexport const x = 1;\n",
      diagnostic: /TypeScript suppression comments/,
    },
    {
      target: file,
      source: "// @ts-expect-error suppressed\nexport const x = 1;\n",
      diagnostic: /TypeScript suppression comments/,
    },
    {
      target: join(dir, "other.cjs"),
      source: "// @ts-nocheck\nmodule.exports = 1;\n",
      diagnostic: /TypeScript suppression comments/,
    },
    {
      target: join(dir, "other.js"),
      source: "// @ts-nocheck\nexport const x = 1;\n",
      diagnostic: /TypeScript suppression comments/,
    },
    {
      target: file,
      source: "// @ts-check\nexport const x = 1;\n",
      diagnostic: null,
    },
  ];
  for (const { target, source, diagnostic } of cases) {
    writeFileSync(target, source);
    const { status, output } = runOxlint(dir, target);
    if (diagnostic === null) {
      assert.equal(status, 0, output);
    } else {
      assert.equal(status, 1, output);
      assert.match(output, diagnostic);
    }
  }
});

nodeTest("the coverage gate reports omitted source, tool failures, and nested configs", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-stash-coverage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: dir });
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  writeFileSync(join(dir, ".gitignore"), "node_modules/\n");
  writeFileSync(
    join(dir, "tsconfig.json"),
    '{ "compilerOptions": { "allowJs": true, "noEmit": true }, "include": ["scripts/*.mjs"] }\n',
  );
  mkdirSync(join(dir, "scripts"));
  const script = join(dir, "scripts/check-coverage.mjs");
  copyFileSync(join(root, "scripts/check-coverage.mjs"), script);
  const options = { cwd: dir, encoding: "utf8" } as const;
  const format = spawnSync(join(root, "node_modules/.bin/oxfmt"), ["--write", "."], options);
  assert.equal(format.status, 0, format.stderr);
  const passing = spawnSync(process.execPath, [script], options);
  assert.equal(passing.status, 0, passing.stdout + passing.stderr);

  writeFileSync(join(dir, "omitted.ts"), "export const omitted = true;\n");
  const failing = spawnSync(process.execPath, [script], options);
  assert.equal(failing.status, 1, failing.stdout + failing.stderr);
  assert.match(failing.stderr, /compiler coverage: omitted\.ts is not in tsc --listFilesOnly/);

  writeFileSync(join(dir, "omitted.ts"), "export   const omitted=true;\n");
  const unformatted = spawnSync(process.execPath, [script], options);
  assert.equal(unformatted.status, 1, unformatted.stdout + unformatted.stderr);
  assert.match(unformatted.stderr, /coverage: FAIL format coverage: oxfmt --check \. failed/);

  rmSync(join(dir, "omitted.ts"));
  writeFileSync(join(dir, ".gitignore"), "node_modules/\nscripts/.oxlintrc.json\n");
  writeFileSync(join(dir, "scripts/.oxlintrc.json"), "{}\n");
  const shadowed = spawnSync(process.execPath, [script], options);
  assert.equal(shadowed.status, 1, shadowed.stdout + shadowed.stderr);
  assert.match(
    shadowed.stderr,
    /nested configs would shadow the root policy: scripts\/\.oxlintrc\.json/,
  );

  writeFileSync(join(dir, "tsconfig.json"), "{\n");
  writeFileSync(join(dir, ".oxlintrc.json"), "{\n");
  const badConfig = spawnSync(process.execPath, [script], options);
  assert.equal(badConfig.status, 1, badConfig.stdout + badConfig.stderr);
  assert.match(badConfig.stderr, /coverage: FAIL compiler coverage: tsc --listFilesOnly failed/);
  assert.match(badConfig.stderr, /coverage: FAIL lint coverage: oxlint --debug=files \. failed/);
  assert.doesNotMatch(badConfig.stderr, /Error: Command failed/);
});

function readJsonRecord(filePath: string): Record<string, unknown> {
  const parsed: unknown = parseJsonc(readFileSync(filePath, "utf8"));
  assert.ok(typeof parsed === "object" && parsed !== null && !Array.isArray(parsed));
  return Object.fromEntries(Object.entries(parsed));
}

function asRecord(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}

function asArray(value: unknown): unknown[] {
  assert.ok(Array.isArray(value));
  return Array.from(value);
}

nodeTest("the policy gate rejects weakened lint, format, compiler, or exception records", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-stash-policy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  copyFileSync(join(root, ".oxlintrc.json"), join(dir, ".oxlintrc.json"));
  copyFileSync(join(root, ".oxfmtrc.json"), join(dir, ".oxfmtrc.json"));
  const baseTsconfig = readJsonRecord(join(root, "tsconfig.json"));
  baseTsconfig.include = ["scripts/**/*.mjs"];
  writeFileSync(join(dir, "tsconfig.json"), `${JSON.stringify(baseTsconfig, null, 2)}\n`);
  mkdirSync(join(dir, "scripts"));
  copyFileSync(join(root, "scripts/check-policy.mjs"), join(dir, "scripts/check-policy.mjs"));
  copyFileSync(
    join(root, "scripts/oxlint-suppressions-plugin.mjs"),
    join(dir, "scripts/oxlint-suppressions-plugin.mjs"),
  );
  writeFileSync(
    join(dir, "scripts/fixture.mjs"),
    "// oxlint-disable-next-line eslint/no-debugger -- QX-TEST: fixture\ndebugger;\n",
  );
  mkdirSync(join(dir, "docs"));
  const validDocs = [
    "# Code quality records",
    "",
    "## Quality exceptions",
    "",
    "### QX-TEST: Fixture exception",
    "",
    "- **Rule and scope:** `eslint/no-debugger` on [`scripts/fixture.mjs`](../scripts/fixture.mjs).",
    "",
  ].join("\n");
  writeFileSync(join(dir, "docs/code-quality.md"), validDocs);

  const policyScript = join(dir, "scripts/check-policy.mjs");
  const runPolicy = () =>
    spawnSync(process.execPath, [policyScript], { cwd: dir, encoding: "utf8" });

  const passing = runPolicy();
  assert.equal(passing.status, 0, passing.stdout + passing.stderr);

  const validOxlint = readFileSync(join(dir, ".oxlintrc.json"), "utf8");
  assert.deepEqual(
    parseJsonc(
      '{\n  // keep commas inside strings intact\n  "obj": "x, }", "arr": "y, ]", /* trailing */ }\n',
    ),
    { obj: "x, }", arr: "y, ]" },
  );
  const jsoncOxlint = readJsonRecord(join(dir, ".oxlintrc.json"));
  const overrides = asArray(jsoncOxlint.overrides);
  const firstOverride = asRecord(overrides[0]);
  const firstFiles = asArray(firstOverride.files);
  jsoncOxlint.overrides = [
    { ...firstOverride, files: [...firstFiles, "test/helpers/**/*.ts"] },
    ...overrides.slice(1),
    { files: ["types/**/*.d.ts"], rules: { "max-lines": "off" } },
  ];
  writeFileSync(
    join(dir, ".oxlintrc.json"),
    `// JSONC repository lint policy\n${JSON.stringify(jsoncOxlint, null, 2).replace(/\}\s*$/u, ",\n}\n")}`,
  );
  const jsoncPass = runPolicy();
  assert.equal(jsoncPass.status, 0, jsoncPass.stdout + jsoncPass.stderr);
  writeFileSync(join(dir, ".oxlintrc.json"), validOxlint);

  const weakenedOxlint = readJsonRecord(join(dir, ".oxlintrc.json"));
  const oxlintOptions = asRecord(weakenedOxlint.options);
  const oxlintRules = asRecord(weakenedOxlint.rules);
  oxlintOptions.typeAware = false;
  delete oxlintRules["repo-policy/documented-disables"];
  weakenedOxlint.options = oxlintOptions;
  weakenedOxlint.rules = oxlintRules;
  writeFileSync(join(dir, ".oxlintrc.json"), JSON.stringify(weakenedOxlint));
  const badLint = runPolicy();
  assert.equal(badLint.status, 1, badLint.stdout + badLint.stderr);
  assert.match(badLint.stderr, /options must keep/);
  assert.match(badLint.stderr, /repo-policy\/documented-disables must be enabled/);
  writeFileSync(join(dir, ".oxlintrc.json"), validOxlint);

  const validOxfmt = readFileSync(join(dir, ".oxfmtrc.json"), "utf8");
  const weakenedOxfmt = readJsonRecord(join(dir, ".oxfmtrc.json"));
  weakenedOxfmt.sortPackageJson = false;
  writeFileSync(join(dir, ".oxfmtrc.json"), JSON.stringify(weakenedOxfmt));
  const badFmt = runPolicy();
  assert.equal(badFmt.status, 1, badFmt.stdout + badFmt.stderr);
  assert.match(badFmt.stderr, /sortPackageJson must not be disabled/);
  writeFileSync(join(dir, ".oxfmtrc.json"), validOxfmt);

  const validTsconfig = readFileSync(join(dir, "tsconfig.json"), "utf8");
  const weakenedTs = readJsonRecord(join(dir, "tsconfig.json"));
  const tsOptions = asRecord(weakenedTs.compilerOptions);
  tsOptions.strict = false;
  weakenedTs.compilerOptions = tsOptions;
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(weakenedTs));
  const badTs = runPolicy();
  assert.equal(badTs.status, 1, badTs.stdout + badTs.stderr);
  assert.match(badTs.stderr, /compilerOptions\.strict must be true/);
  writeFileSync(join(dir, "tsconfig.json"), validTsconfig);

  writeFileSync(join(dir, "scripts/fixture.mjs"), "export const clean = true;\n");
  const staleException = runPolicy();
  assert.equal(staleException.status, 1, staleException.stdout + staleException.stderr);
  assert.match(staleException.stderr, /has no matching directive/);
});
