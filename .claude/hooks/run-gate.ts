/**
 * PreToolUse Bash gate: `bun run-gate.ts commit` runs the commit checks in the worktree a
 * `git commit` targets, with the hook JSON on stdin.
 *
 * The target comes from the command's own `cd` / `git -C`, not the session cwd: agents
 * commit with `cd <worktree> && git commit` from the main checkout, and a gate run in the
 * main checkout would check the wrong tree. A target it cannot read (`cd "$WT"`) denies
 * rather than guessing. stdout carries only the deny JSON: Claude Code ignores a hook's
 * JSON when anything else is on stdout, so all check output goes to stderr.
 *
 * Failure policy: settings.json runs this on every Bash call that mentions git, without
 * `onFailure: "block"`, so a broken toolchain (no Bun, a crash before the command is
 * classified) never refuses unrelated calls; it shows a hook error instead. Once the command
 * is known to be a commit, any failure, including a check that runs past CHECK_TIMEOUT_MS,
 * denies. The hook is started from `$CLAUDE_PROJECT_DIR` only so the mise `bun` shim finds
 * its version; the target tree comes from the input's `cwd` and the command.
 *
 * Known gaps (text only, no expansion): shell functions, aliases, `eval`, `bash -c`,
 * `xargs`/`exec git commit`, a commit inside a quoted `"$(…)"` or a `${…}`, `--git-dir` or `GIT_DIR`
 * without a work tree, an exported `GIT_WORK_TREE`, and spellings that split the word `git`
 * (`g\it`, `"g"it`), which the settings `if` prefilter skips (a test pins it to `Bash(*`).
 * Also missed when they come before the commit in the same call: an escaped quote inside
 * ANSI-C quoting (`$'it\'s'`), an unbalanced brace inside a quoted `${…}` default, and zsh's
 * `(#i)` glob flag (read as a comment). CI's check still runs on every PR.
 * Tests: run-gate.test.ts.
 */

import { homedir } from "node:os";
import { resolve } from "node:path";

// Only the static checks: `check` also runs the build and the hook tests, which stay CI's job.
const GATES: Record<string, { steps: string[][]; message: string } | undefined> = {
  commit: {
    steps: [
      ["run", "lint"],
      ["run", "format:check"],
      ["run", "format:hugo:check"],
      ["run", "typecheck"],
    ],
    message:
      "Commit blocked: `bun run lint`, `format:check`, `format:hugo:check` and `typecheck` must pass first.",
  },
};

interface Word {
  text: string;
  dynamic: boolean;
}

type DirState = { dir: string } | { unknown: string };

const BLANK = new Set([" ", "\t"]);

/** Brackets the commands of a subshell or command substitution, whose `cd` does not leak out. */
type Scope = "enter" | "leave";

/**
 * Splits a command line into simple commands of words. Quotes are honoured; nothing is
 * expanded. Comments and heredoc bodies are skipped: an apostrophe or `<<` in a comment, or
 * a message with an apostrophe or a backticked `cd` written through a heredoc, must neither
 * hide nor redirect the commit.
 */
export function tokenize(command: string): (Word[] | Scope)[] {
  const out: (Word[] | Scope)[] = [];
  let segment: Word[] = [];
  let text = "";
  let dynamic = false;
  let inWord = false;
  // Open `(`, `$(` and backticks. A substitution remembers the command it sits in, which
  // resumes after it with the whole substitution as a dynamic part of the current word.
  const scopes: { kind: "(" | "$(" | "`"; start: number; outer?: [Word[], string] }[] = [];
  const heredocs: { delimiter: string; stripTabs: boolean }[] = [];

  const endWord = () => {
    if (inWord) segment.push({ text, dynamic });
    text = "";
    dynamic = false;
    inWord = false;
  };
  const endSegment = () => {
    endWord();
    if (segment.length > 0) out.push(segment);
    segment = [];
  };
  const enter = (kind: "(" | "$(" | "`", start: number) => {
    if (kind === "(") {
      endSegment();
      scopes.push({ kind, start });
    } else {
      scopes.push({ kind, start, outer: [segment, text] });
      segment = [];
      text = "";
      dynamic = false;
      inWord = false;
    }
    out.push("enter");
  };
  const leave = (end: number) => {
    const scope = scopes.pop();
    endSegment();
    out.push("leave");
    if (scope?.outer) {
      [segment, text] = scope.outer;
      text += command.slice(scope.start, end + 1);
      dynamic = true;
      inWord = true;
    }
  };

  // `((` at `open` is arithmetic only when its inner `(` closes right before the outer `)`;
  // otherwise zsh and bash read two subshells. Returns the final `)`, or -1.
  const arithmeticEnd = (open: number) => {
    if (!command.startsWith("((", open)) return -1;
    let depth = 0;
    for (let j = open; j < command.length; j++) {
      if (command[j] === "(") depth++;
      else if (command[j] === ")" && --depth === 1) return command[j + 1] === ")" ? j + 1 : -1;
    }
    return command.length - 1; // unterminated: a syntax error, so nothing after it runs
  };

  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    const top = scopes.at(-1)?.kind;
    const arith = c === "$" ? arithmeticEnd(i + 1) : c === "(" && !inWord ? arithmeticEnd(i) : -1;
    if (c === "#" && !inWord) {
      // A comment; mid-word (`a#b`, `$#`, `${#x}`) it is text, as in the shell.
      const nl = command.indexOf("\n", i);
      i = (nl === -1 ? command.length : nl) - 1;
    } else if (c === "'") {
      const end = command.indexOf("'", i + 1);
      const stop = end === -1 ? command.length : end;
      text += command.slice(i + 1, stop);
      inWord = true;
      i = stop;
    } else if (c === '"') {
      inWord = true;
      for (i++; i < command.length && command[i] !== '"'; i++) {
        if (command[i] === "\\" && i + 1 < command.length) {
          text += command[++i];
          continue;
        }
        if (command[i] === "$" || command[i] === "`") dynamic = true;
        text += command[i];
      }
    } else if (c === "\\") {
      if (command[i + 1] === "\n") i++;
      else if (i + 1 < command.length) {
        text += command[++i];
        inWord = true;
      }
    } else if (arith !== -1) {
      // Arithmetic runs no commands, and its `<<` is a shift, not a heredoc.
      text += command.slice(i, arith + 1);
      dynamic = true;
      inWord = true;
      i = arith;
    } else if (c === "$" && command[i + 1] === "{") {
      // One word to the matching `}`: a `<<` or `#` in it is an operator of the expansion.
      let depth = 0;
      let j = i + 1;
      for (; j < command.length; j++) {
        if (command[j] === "\\") j++;
        else if (command[j] === "{") depth++;
        else if (command[j] === "}" && --depth === 0) break;
      }
      text += command.slice(i, j + 1);
      dynamic = true;
      inWord = true;
      i = j;
    } else if (c === "$" && command[i + 1] === "(") {
      enter("$(", i++);
    } else if (c === "`") {
      if (top === "`") leave(i);
      else enter("`", i);
    } else if (c === "(") {
      enter("(", i);
    } else if (c === ")") {
      if (top === "(" || top === "$(") leave(i);
      else endWord();
    } else if (c === "$") {
      text += c;
      dynamic = true;
      inWord = true;
    } else if (command.startsWith("<<<", i)) {
      text += "<<<";
      inWord = true;
      i += 2;
    } else if (command.startsWith("<<", i)) {
      // A heredoc: the body, from the next line through the delimiter line, is skipped there.
      endWord();
      let j = i + 2;
      const stripTabs = command[j] === "-";
      if (stripTabs) j++;
      while (BLANK.has(command[j])) j++;
      let delimiter = "";
      for (; j < command.length && !/[\s;&|<>()]/.test(command[j]); j++) {
        const q = command[j];
        const close = q === "'" || q === '"' ? command.indexOf(q, j + 1) : -1;
        if (close !== -1) {
          delimiter += command.slice(j + 1, close);
          j = close;
        } else if (q === "\\" && j + 1 < command.length) delimiter += command[++j];
        else delimiter += q;
      }
      if (delimiter) heredocs.push({ delimiter, stripTabs });
      i = j - 1;
    } else if (c === "&" && (text.endsWith(">") || text.endsWith("<") || command[i + 1] === ">")) {
      // A redirection (`2>&1`, `&>file`), not a command separator.
      text += c;
      inWord = true;
    } else if (c === "\n") {
      endSegment();
      for (const { delimiter, stripTabs } of heredocs.splice(0)) {
        while (i < command.length) {
          const next = command.indexOf("\n", i + 1);
          const end = next === -1 ? command.length : next;
          const line = command.slice(i + 1, end);
          i = end;
          if ((stripTabs ? line.replace(/^\t+/, "") : line) === delimiter) break;
        }
      }
    } else if (c === ";" || c === "|" || c === "&") {
      endSegment();
    } else if (BLANK.has(c)) {
      endWord();
    } else {
      text += c;
      inWord = true;
    }
  }
  endSegment();
  return out;
}

function applyCd(state: DirState, target: Word | undefined, home: string): DirState {
  if (!target || target.text === "~") return { dir: home };
  if (target.dynamic) return { unknown: target.text };
  if (target.text.startsWith("~/")) return { dir: resolve(home, target.text.slice(2)) };
  if (target.text.startsWith("/")) return { dir: resolve(target.text) };
  return "dir" in state ? { dir: resolve(state.dir, target.text) } : state;
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
// Shell keywords that can precede a command (`if git commit …; then`, `! git commit`).
const KEYWORDS = new Set(["if", "then", "elif", "else", "do", "while", "until", "!", "{"]);
const GIT_VALUE_OPTIONS = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--exec-path",
  "--config-env",
]);

/**
 * Skips the wrappers that run their arguments as the command (Claude Code strips the same
 * ones before matching permission rules, plus `env`). Returns the index of the command
 * name, the directory an `env -C` gives it, or -1 for a lookup (`command -v`) that runs nothing.
 */
function skipWrappers(words: Word[], state: DirState, home: string): [number, DirState] {
  let i = 0;
  const at = (k: number) => words[k]?.text;
  for (;;) {
    const w = at(i);
    if (w === undefined) return [i, state];
    if (ASSIGNMENT.test(w) || KEYWORDS.has(w) || w === "nohup" || w === "noglob") {
      i++;
    } else if (w === "command" || w === "builtin") {
      if (w === "command" && (at(i + 1) === "-v" || at(i + 1) === "-V")) return [-1, state];
      i += w === "command" && at(i + 1) === "-p" ? 2 : 1;
    } else if (w === "env") {
      for (i++; at(i) !== undefined; ) {
        const t = at(i) as string;
        if (["-i", "-0", "-", "--ignore-environment", "--null"].includes(t)) i++;
        else if (t === "-u" || t === "--unset") i += 2;
        else if (t === "-C" || t === "--chdir") {
          state = applyCd(state, words[i + 1], home);
          i += 2;
        } else if (t.startsWith("--chdir=")) {
          state = applyCd(state, { ...words[i], text: t.slice("--chdir=".length) }, home);
          i++;
        } else if (t.startsWith("--unset=") || /^-u./.test(t) || ASSIGNMENT.test(t)) i++;
        else break;
      }
    } else if (w === "time") {
      i += at(i + 1) === "-p" ? 2 : 1;
    } else if (w === "nice") {
      i++;
      if (at(i) === "-n" || at(i) === "--adjustment") i += 2;
      else if (/^(-\d+|--adjustment=.*)$/.test(at(i) ?? "")) i++;
    } else if (w === "stdbuf") {
      for (i++; /^-[ioe]|^--(input|output|error)=/.test(at(i) ?? ""); ) {
        i += /^-[ioe]$/.test(at(i) as string) ? 2 : 1;
      }
    } else if (w === "timeout") {
      for (i++; (at(i) ?? "").startsWith("-"); ) {
        const t = at(i) as string;
        i += ["-s", "-k", "--signal", "--kill-after"].includes(t) ? 2 : 1;
      }
      i++; // the duration
    } else {
      return [i, state];
    }
  }
}

/** Finds the directory the first `git commit` in `command` runs in; `null` when there is none. */
export function resolveGateDir(
  command: string,
  cwd: string,
  home = homedir(),
): { dir: string } | { unresolved: string } | null {
  let state: DirState = { dir: cwd };
  const result = (s: DirState) => ("dir" in s ? { dir: s.dir } : { unresolved: s.unknown });

  const saved: DirState[] = [];
  for (const words of tokenize(command)) {
    if (words === "enter") saved.push(state);
    if (words === "leave") state = saved.pop() ?? state;
    if (typeof words === "string") continue;
    const [i, local] = skipWrappers(words, state, home);
    if (i < 0) continue;
    const name = words[i];
    if (!name || name.dynamic) continue;
    const program = name.text.slice(name.text.lastIndexOf("/") + 1);

    if (name.text === "cd") {
      const args = words.slice(i + 1).filter((w) => w.text !== "--" && !/^-[LPe@]+$/.test(w.text));
      if (args[0]?.text !== "-") state = applyCd(state, args[0], home);
    } else if (program === "git") {
      let target = local;
      // An assignment before git (or in `env`) sets the work tree; a `--work-tree` overrides it.
      let workTree = words.slice(0, i).findLast((w) => w.text.startsWith("GIT_WORK_TREE="));
      let j = i + 1;
      while (words[j]?.text.startsWith("-")) {
        const t = words[j].text;
        if (GIT_VALUE_OPTIONS.has(t)) {
          if (t === "-C" || t === "--work-tree") target = applyCd(target, words[j + 1], home);
          if (t === "--work-tree") workTree = undefined;
          j += 2;
        } else {
          if (t.startsWith("--work-tree=")) {
            target = applyCd(target, { ...words[j], text: t.slice("--work-tree=".length) }, home);
            workTree = undefined;
          }
          j++;
        }
      }
      if (words[j]?.text !== "commit") continue;
      // Applied after `-C`, which a relative GIT_WORK_TREE is read against.
      if (workTree) {
        const path = workTree.text.slice("GIT_WORK_TREE=".length);
        target = applyCd(target, { ...workTree, text: path }, home);
      }
      return result(target);
    }
  }
  return null;
}

function deny(reason: string): never {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
}

/** The top level of the worktree holding `dir`, or null when it is not in one. */
export function gitToplevel(dir: string): string | null {
  const top = Bun.spawnSync(
    ["git", "-c", "safe.directory=*", "-C", dir, "rev-parse", "--show-toplevel"],
    { stdout: "pipe", stderr: "pipe" },
  );
  return top.success ? top.stdout.toString().trim() : null;
}

/**
 * The argv for one check step. The hook inherits the PATH the `bun` shim built for this repo,
 * so another repo's own pins (a Hugo site on an older Hugo) apply only through
 * `mise exec --cd`, which also trusts its config and installs a missing tool. A repo that pins
 * no Bun keeps this one: inside `mise exec` its `bun` is a shim with no version.
 */
export function gateCommand(root: string, step: string[], bun: string | null): string[] {
  return bun === "" ? [process.execPath, ...step] : ["mise", "exec", "--cd", root, "--", "bun", ...step];
}

// The Bun version mise resolves for `dir` from every config it reads there, "" for none. null
// when mise refuses an untrusted config that needs trust (`mise exec` trusts it on its own) or
// runs past MISE_TIMEOUT_MS evaluating its templates (`mise exec` then hits the check deadline).
export function targetBun(dir: string): string | null {
  if (!Bun.which("mise")) return "";
  const current = Bun.spawnSync(["mise", "current", "--cd", dir, "bun"], {
    stdout: "pipe",
    stderr: "pipe",
    timeout: MISE_TIMEOUT_MS,
  });
  return current.success ? current.stdout.toString().trim() : null;
}

// The one lookup plus the steps' shared budget stay below the hook's 180 s timeout
// (settings.json), so a hung check or config denies instead of timing out the hook, which
// lets the commit through. 170 s leaves room for mise installing a tool the target pins.
const MISE_TIMEOUT_MS = 5_000;
const CHECK_TIMEOUT_MS = 170_000;

if (import.meta.main) {
  const gate = process.argv[2] ?? "";
  const spec = GATES[gate];
  let found: ReturnType<typeof resolveGateDir>;
  try {
    if (!spec) throw new Error(`unknown gate "${gate}"`);
    const input = await Bun.stdin.json();
    found = resolveGateDir(input.tool_input?.command ?? "", input.cwd ?? process.cwd());
  } catch (error) {
    // Exit 1 is a non-blocking hook error: not yet known to be a commit, so let it run.
    console.error(`run-gate: ${error}`);
    process.exit(1);
  }
  if (!found || !spec) process.exit(0);

  try {
    if ("unresolved" in found) {
      deny(
        `${spec.message} The ${gate} gate cannot tell which worktree \`${found.unresolved}\` is: use a literal path in the \`cd\` / \`git -C\`.`,
      );
    }
    const root = gitToplevel(found.dir);
    if (!root) deny(`${spec.message} \`${found.dir}\` is not inside a git worktree.`);

    // Another repo (a clone in the scratchpad, say) gets only the scripts it defines.
    const pkg = Bun.file(`${root}/package.json`);
    const scripts: Record<string, string> = (await pkg.exists()) ? ((await pkg.json()).scripts ?? {}) : {};

    const steps = spec.steps.filter(([, script]) => script in scripts);
    if (steps.length === 0) process.exit(0);
    const bun = targetBun(root);
    const deadline = performance.now() + CHECK_TIMEOUT_MS;
    for (const step of steps) {
      const run = Bun.spawnSync(gateCommand(root, step, bun), {
        cwd: root,
        stdout: "pipe",
        stderr: "pipe",
        timeout: Math.max(1, Math.ceil(deadline - performance.now())),
      });
      const output = run.stdout.toString() + run.stderr.toString();
      process.stderr.write(output);
      if (run.exitedDueToTimeout) {
        deny(
          `${spec.message}\nThe gate's ${CHECK_TIMEOUT_MS / 1000} s budget ran out during bun ${step.join(" ")} in ${root}. That includes any tool mise installed first: if it was installing one, run \`mise install\` in ${root}, then commit again.`,
        );
      }
      if (!run.success) {
        const tail = output.trimEnd().split("\n").slice(-20).join("\n");
        deny(`${spec.message}\nFailed: bun ${step.join(" ")} in ${root}\n${tail}`);
      }
    }
  } catch (error) {
    deny(`${spec.message} The gate itself failed: ${error}`);
  }
}
