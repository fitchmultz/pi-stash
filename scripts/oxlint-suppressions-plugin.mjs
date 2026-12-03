import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const exceptionId = /^(QX-[A-Z0-9-]+):\s+\S/u;
const policyRule = "repo-policy/documented-disables";
const jsFilePattern = /\.[cm]?jsx?$/iu;
const tsEscapeComment = /(?:^|\r?\n)[\s/*]*@ts-(?:ignore|nocheck|expect-error)/u;
const repoRoot = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), ".."));

/**
 * @typedef {{ rule: string; files: Set<string> }} RecordedException
 */

/**
 * @param {string} rootDir
 * @param {string} scopeLine
 * @returns {Set<string>}
 */
function parseScopeFiles(rootDir, scopeLine) {
  const docsDir = join(rootDir, "docs");
  /** @type {Set<string>} */
  const files = new Set();
  for (const match of scopeLine.matchAll(/\]\(([^)]+)\)/gu)) {
    const target = match[1];
    if (target === undefined || target.startsWith("http")) {
      continue;
    }
    const relPath = relative(rootDir, resolve(docsDir, target)).replaceAll("\\", "/");
    if (relPath !== "" && !relPath.startsWith("../")) {
      files.add(relPath);
    }
  }
  return files;
}

/**
 * @param {string} docsPath
 * @returns {string}
 */
function readExceptionsSection(docsPath) {
  if (!existsSync(docsPath)) {
    throw new Error(`Missing code-quality exception record at ${docsPath}`);
  }
  const content = readFileSync(docsPath, "utf8");
  const sectionStart = content.search(/^## Quality exceptions\b/mu);
  if (sectionStart < 0) {
    throw new Error(`Missing "## Quality exceptions" section in ${docsPath}`);
  }
  const afterHeader = content.slice(sectionStart);
  const nextH2 = afterHeader.slice(1).search(/\n## /u);
  return nextH2 < 0 ? afterHeader : afterHeader.slice(0, nextH2 + 1);
}

/**
 * @param {string} rootDir
 * @param {string} docsPath
 * @param {string} id
 * @param {string} body
 * @returns {RecordedException}
 */
function parseExceptionSection(rootDir, docsPath, id, body) {
  const scopeLine = /^- \*\*Rule and scope:\*\*([^\n]*)$/mu.exec(body)?.[1];
  if (scopeLine === undefined) {
    throw new Error(`Malformed quality exception ${id} in ${docsPath}`);
  }
  const rule = /`([a-z0-9-]+(?:\/[a-z0-9-]+)?)`/u.exec(scopeLine)?.[1];
  const files = parseScopeFiles(rootDir, scopeLine);
  if (rule === undefined || files.size === 0) {
    throw new Error(`Malformed quality exception ${id} in ${docsPath}`);
  }
  return { rule, files };
}

/**
 * @param {string} [rootDir]
 * @returns {Map<string, RecordedException>}
 */
export function loadRecordedExceptions(rootDir = repoRoot) {
  const docsPath = join(rootDir, "docs", "code-quality.md");
  const section = readExceptionsSection(docsPath);
  /** @type {Map<string, RecordedException>} */
  const recorded = new Map();
  const matches = [...section.matchAll(/^### (QX-[A-Z0-9-]+):[^\n]*$/gmu)];
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const id = match?.[1];
    if (match === undefined || id === undefined) {
      continue;
    }
    if (recorded.has(id)) {
      throw new Error(`Duplicate quality exception ${id} in ${docsPath}`);
    }
    const bodyEnd = matches[index + 1]?.index ?? section.length;
    recorded.set(
      id,
      parseExceptionSection(rootDir, docsPath, id, section.slice(match.index, bodyEnd)),
    );
  }
  return recorded;
}

/**
 * @param {string} filename
 * @returns {string}
 */
function relativeRepoPath(filename) {
  const resolved = existsSync(filename) ? realpathSync(filename) : resolve(filename);
  return relative(repoRoot, resolved).replaceAll("\\", "/");
}

/**
 * @param {import("@oxlint/plugins").Context} context
 */
function checkJsTsComments(context) {
  if (!jsFilePattern.test(context.filename)) {
    return;
  }
  for (const comment of context.sourceCode.getAllComments()) {
    if (tsEscapeComment.test(comment.value)) {
      context.report({
        node: comment,
        message:
          "TypeScript suppression comments (@ts-ignore, @ts-nocheck, @ts-expect-error) are forbidden in checked JS files.",
      });
    }
  }
}

/**
 * @param {import("@oxlint/plugins").Context} context
 * @param {ReturnType<import("@oxlint/plugins").SourceCode["getDisableDirectives"]>["directives"][number]} directive
 * @returns {string | null}
 */
function extractSingleDirectiveRule(context, directive) {
  const { type, node, value } = directive;
  const rules = value
    .split(/[\s,]+/u)
    .map((rule) => rule.trim())
    .filter(Boolean);
  // These directives could suppress the diagnostic from this rule itself.
  if (rules.length === 0 || rules.includes(policyRule)) {
    throw new Error(`Blanket or self-targeted lint directive in ${context.filename}`);
  }
  const [rule] = rules;
  if (
    type !== "disable-next-line" ||
    !/^\s*oxlint-disable-next-line\b/u.test(node.value) ||
    node.loc.start.line !== node.loc.end.line ||
    rules.length !== 1 ||
    rule === undefined
  ) {
    context.report({
      node,
      message: "Use a single-line oxlint-disable-next-line directive for one rule.",
    });
    return null;
  }
  return rule;
}

/**
 * @param {import("@oxlint/plugins").Context} context
 * @param {Map<string, RecordedException>} recorded
 * @param {string} relFile
 * @param {ReturnType<import("@oxlint/plugins").SourceCode["getDisableDirectives"]>["directives"][number]} directive
 */
function validateDirective(context, recorded, relFile, directive) {
  const rule = extractSingleDirectiveRule(context, directive);
  if (rule === null) {
    return;
  }
  const id = exceptionId.exec(directive.justification.trim())?.[1];
  if (id === undefined) {
    context.report({
      node: directive.node,
      message: "Lint directives must cite a recorded exception (for example, -- QX-001: reason).",
    });
    return;
  }
  const entry = recorded.get(id);
  if (entry === undefined || entry.rule !== rule || !entry.files.has(relFile)) {
    context.report({
      node: directive.node,
      message: `Lint directive ${rule} (${id}) is not recorded for ${relFile} in docs/code-quality.md.`,
    });
  }
}

/** @type {import("@oxlint/plugins").Plugin} */
const plugin = {
  meta: { name: "repo-policy" },
  rules: {
    "documented-disables": {
      create(context) {
        const recorded = loadRecordedExceptions();
        return {
          Program() {
            checkJsTsComments(context);
            const { directives, problems } = context.sourceCode.getDisableDirectives();
            for (const problem of problems) {
              throw new Error(`${problem.message} (${context.filename})`);
            }
            const relFile = relativeRepoPath(context.filename);
            for (const directive of directives) {
              validateDirective(context, recorded, relFile, directive);
            }
          },
        };
      },
    },
  },
};

export default plugin;
