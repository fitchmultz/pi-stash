import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const lintable = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"]);
const ownable = new Set([...lintable, ".md", ".markdown", ".yml", ".yaml", ".json", ".jsonc"]);
const nestedConfigNames = new Set([
  ".oxlintrc.json",
  ".oxlintrc.jsonc",
  "oxlint.config.ts",
  "oxlint.config.mts",
  ".oxfmtrc.json",
  ".oxfmtrc.jsonc",
  "oxfmt.config.ts",
  "oxfmt.config.mts",
]);

/** @type {string[]} */
const failures = [];

/** @param {string} profile @param {string} name @param {string[]} args */
function runCoverage(profile, name, args) {
  const result = spawnSync(join(root, "node_modules", ".bin", name), args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.status !== 0) {
    failures.push(
      `${profile} coverage: ${name} ${args.join(" ")} failed\n${result.error?.message ?? `${result.stderr}${result.stdout}`}`,
    );
    return null;
  }
  return result.stdout;
}

const files = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  {
    cwd: root,
    encoding: "utf8",
  },
)
  .split("\0")
  .filter((file) => file !== "" && existsSync(join(root, file)));
const codeFiles = files.filter((file) => lintable.has(extname(file)));
// npm owns package-lock.json; Oxfmt excludes it natively.
const fmtFiles = files.filter((file) => ownable.has(extname(file)) && file !== "package-lock.json");

const compilerOutput = runCoverage("compiler", "tsc", ["--listFilesOnly"]);
const compiled = new Set(
  compilerOutput
    ?.trimEnd()
    .split("\n")
    .filter(Boolean)
    .map((file) => realpathSync(file)),
);
const lintOutput = runCoverage("lint", "oxlint", ["--debug=files", "."]);
const linted = new Set(lintOutput?.trimEnd().split("\n"));
for (const file of codeFiles) {
  if (compilerOutput !== null && !compiled.has(realpathSync(join(root, file)))) {
    failures.push(`compiler coverage: ${file} is not in tsc --listFilesOnly`);
  }
  if (lintOutput !== null && !linted.has(file)) {
    failures.push(`lint coverage: ${file} is not in oxlint --debug=files`);
  }
}

const nestedConfigs = readdirSync(root, { encoding: "utf8", recursive: true }).filter(
  (file) =>
    file.includes("/") &&
    !file.startsWith("node_modules/") &&
    !file.startsWith(".git/") &&
    nestedConfigNames.has(basename(file)),
);
if (nestedConfigs.length > 0) {
  failures.push(
    `coverage: nested configs would shadow the root policy: ${nestedConfigs.join(", ")}`,
  );
}

const formatOutput = runCoverage("format", "oxfmt", ["--check", "."]);
if (
  formatOutput !== null &&
  Number(/on (\d+) files?/.exec(formatOutput)?.[1]) !== fmtFiles.length
) {
  failures.push(
    `format coverage: expected ${fmtFiles.length} formatter-owned files\n${formatOutput}`,
  );
}

console.log(
  `coverage: ${codeFiles.length} maintained code files, ${fmtFiles.length} formatter-owned files`,
);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`coverage: FAIL ${failure}`);
  }
  process.exitCode = 1;
} else {
  console.log("coverage: PASS");
}
