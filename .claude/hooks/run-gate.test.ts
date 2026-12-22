import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gateCommand, resolveGateDir } from "./run-gate";

const CWD = "/repo";
const HOME = "/home/dev";
const commit = (cmd: string) => resolveGateDir(cmd, CWD, HOME);

describe("commit gate target", () => {
  test("plain commit uses cwd", () => {
    expect(commit("git commit -m x")).toEqual({ dir: CWD });
  });
  test("cd to an absolute path", () => {
    expect(commit("cd /abs && git commit -m x")).toEqual({ dir: "/abs" });
  });
  test("quoted path with spaces, git add in between", () => {
    expect(commit('cd "/tmp/my tree" && git commit')).toEqual({ dir: "/tmp/my tree" });
    expect(commit('cd "/tmp/my tree" && git add a b && git commit -m "x"')).toEqual({
      dir: "/tmp/my tree",
    });
  });
  test("git -C, with and without global -c", () => {
    expect(commit("git -C /abs commit")).toEqual({ dir: "/abs" });
    expect(commit("git -c safe.directory='*' -C ../wt commit -m x")).toEqual({ dir: "/wt" });
  });
  test("commit later in the chain", () => {
    expect(commit("git status; cd /x && git add a && git -c k=v commit -m 'a && b'")).toEqual({
      dir: "/x",
    });
  });
  test("relative and ~ cd chains", () => {
    expect(commit("cd sub && cd ../other && git commit")).toEqual({ dir: "/repo/other" });
    expect(commit("cd ~/code && git commit")).toEqual({ dir: "/home/dev/code" });
    expect(commit("cd && git commit")).toEqual({ dir: HOME });
    expect(commit("cd - && git commit")).toEqual({ dir: CWD });
  });
  test("a dynamic cd target is unresolved until an absolute cd", () => {
    expect(commit('cd "$WT" && git commit')).toEqual({ unresolved: "$WT" });
    expect(commit("cd $WT && cd /abs && git commit")).toEqual({ dir: "/abs" });
  });
  test("redirections are not separators", () => {
    expect(commit("cd /abs && git commit -m x 2>&1")).toEqual({ dir: "/abs" });
  });
});

describe("not triggered", () => {
  for (const cmd of [
    "git status",
    "git log --oneline",
    'echo "git commit"',
    "git commit-tree abc",
    "gh pr create --fill",
    'cd /x && git push -u origin b && gh pr create --body "$(cat f)"',
    "command -v git commit",
  ]) {
    test(cmd, () => {
      expect(commit(cmd)).toBeNull();
    });
  }
});

describe("wrappers", () => {
  for (const cmd of [
    "command git commit",
    "builtin git commit",
    "env git commit",
    "env -i -u HOME A=1 B=2 git commit",
    "time git commit",
    "time -p git commit",
    "nice git commit",
    "nice -n 5 git commit",
    "nohup git commit",
    "stdbuf -oL git commit",
    "stdbuf -o L git commit",
    "timeout 60 git commit",
    "timeout -k 5 -s KILL 60 git commit",
    "noglob git commit",
    "nohup timeout 60 git commit",
    "A=1 env B=2 command git commit",
  ]) {
    test(cmd, () => {
      expect(commit(cmd)).toEqual({ dir: CWD });
    });
  }
  test("cd then wrapped git -C", () => {
    expect(commit("cd /abs && command git -C wt commit")).toEqual({ dir: "/abs/wt" });
  });
  test("env -C", () => {
    expect(commit("env -C /abs git commit")).toEqual({ dir: "/abs" });
  });
});

describe("other ways to reach git commit", () => {
  test("a path-qualified git", () => {
    expect(commit("/usr/bin/git commit -m x")).toEqual({ dir: CWD });
    expect(commit("cd /abs && /usr/bin/git -C wt commit")).toEqual({ dir: "/abs/wt" });
  });
  for (const cmd of [
    "if git commit -m x; then echo ok; fi",
    "! git commit -m x",
    "{ git commit -m x; }",
    "for i in 1; do git commit -m x; done",
    "while true; do git commit -m x; done",
    "echo $(git commit -m x)",
    "echo `git commit -m x`",
  ]) {
    test(cmd, () => {
      expect(commit(cmd)).toEqual({ dir: CWD });
    });
  }
  test("--work-tree sets the target like -C", () => {
    expect(commit("git --work-tree /a commit")).toEqual({ dir: "/a" });
    expect(commit("git --work-tree=../wt commit")).toEqual({ dir: "/wt" });
    expect(commit("git -C /a --work-tree b commit")).toEqual({ dir: "/a/b" });
  });
  test("a cd into a command substitution is unresolved, not $HOME", () => {
    expect(commit("cd $(pwd)/x && git commit")).toEqual({ unresolved: "$(pwd)/x" });
    expect(commit("cd `pwd` && git commit")).toEqual({ unresolved: "`pwd`" });
  });
  test("a substitution that does not commit", () => {
    expect(commit("echo $(git rev-parse HEAD) commit")).toBeNull();
  });
  test("GIT_WORK_TREE sets the target like --work-tree", () => {
    expect(commit("GIT_WORK_TREE=/b git commit")).toEqual({ dir: "/b" });
    expect(commit("env GIT_WORK_TREE=wt git -C /a commit")).toEqual({ dir: "/a/wt" });
    expect(commit("GIT_WORK_TREE=/b git --work-tree /c commit")).toEqual({ dir: "/c" });
    expect(commit('GIT_WORK_TREE="$WT" git commit')).toEqual({ unresolved: "$WT" });
    expect(commit("GIT_WORK_TREE=/b; git commit")).toEqual({ dir: CWD });
  });
});

// A cd in a subshell or substitution stays there; one inside it applies to its own commands.
describe("subshell and substitution scope", () => {
  for (const [cmd, dir] of [
    ["cd /a && echo `cd /b` && git commit", "/a"],
    ["echo $(cd /b) && git commit", CWD],
    ["echo $(cd /b; echo $(cd /c)) && git commit", CWD],
    ["(cd /b); git commit", CWD],
    ["(cd /b && git commit)", "/b"],
    ["echo $(cd /b && git commit -m x)", "/b"],
    ["cd /a && x=$(cd /b) git -C wt commit", "/a/wt"],
  ]) {
    test(cmd, () => {
      expect(commit(cmd)).toEqual({ dir });
    });
  }
});

// A commit message mentioning a flag the deny rules match goes in a file written by a heredoc.
describe("heredoc bodies are data", () => {
  const msg = (opener: string, body: string, close = "EOF") =>
    `cd /abs && cat > /tmp/msg ${opener}\n${body}\n${close}\ngit commit -F /tmp/msg`;
  for (const opener of ["<<'EOF'", "<<EOF", '<<"EOF"', "<< EOF", "<<\\EOF"]) {
    test(`${opener}, an apostrophe in the body`, () => {
      expect(commit(msg(opener, "fix: the gate doesn't skip"))).toEqual({ dir: "/abs" });
    });
    test(`${opener}, a backticked cd in the body`, () => {
      expect(commit(msg(opener, "fix: handle `cd` targets\n\ncd /elsewhere"))).toEqual({
        dir: "/abs",
      });
    });
  }
  test("<<- strips leading tabs from the delimiter line", () => {
    expect(commit(msg("<<-EOF", "\tit doesn't skip", "\t\tEOF"))).toEqual({ dir: "/abs" });
  });
  test("the review's three probes", () => {
    for (const cmd of [
      "cat > /tmp/msg <<'EOF'\nfix: the gate doesn't skip\nEOF\ngit commit -F /tmp/msg",
      "cat > /tmp/msg <<'EOF'\nfix: handle `cd` targets\nEOF\ngit commit -F /tmp/msg",
      "git commit -F - <<'EOF'\nfix: it doesn't skip\nEOF",
    ]) {
      expect(commit(cmd)).toEqual({ dir: CWD });
    }
  });
  test("a line that only starts with the delimiter does not close the body", () => {
    expect(commit("cat > m <<EOF\nEOF2\ngit commit\nEOF\necho done")).toBeNull();
  });
  test("a real cd after the heredoc still counts", () => {
    expect(commit("cat > m <<'EOF'\ncd /nope\nEOF\ncd /abs && git commit -F m")).toEqual({
      dir: "/abs",
    });
  });
  test("two heredocs on one line are skipped in order", () => {
    const cmd = "cat <<A > a <<'B'\nit's A\nA\ncd /nope\nB\ncd /abs\ngit commit -F a";
    expect(commit(cmd)).toEqual({ dir: "/abs" });
  });
  test("a heredoc inside a command substitution", () => {
    expect(commit("git commit -m $(cat <<'EOF'\nit's `cd`\nEOF\n)")).toEqual({ dir: CWD });
  });
  test("a shift in arithmetic is not a heredoc, and <<< is a here-string", () => {
    expect(commit("echo $((1<<2))\ngit commit")).toEqual({ dir: CWD });
    expect(commit("cat <<< x\ngit commit")).toEqual({ dir: CWD });
  });
  test("an arithmetic command's shift is not a heredoc", () => {
    expect(commit("(( x = 1 << 2 ))\ngit commit")).toEqual({ dir: CWD });
    expect(commit("if (( (1 + 2) << 1 )); then git commit; fi")).toEqual({ dir: CWD });
  });
  test("(( whose inner ( closes early is two subshells, as in the shell", () => {
    expect(commit("((cd /b); git commit)")).toEqual({ dir: CWD });
    expect(commit("((cd /b); cd /c; git commit)")).toEqual({ dir: "/c" });
  });
  test("a ${…} is one word, so its << is not a heredoc", () => {
    expect(commit("echo ${x//<</}\ngit commit")).toEqual({ dir: CWD });
    expect(commit("echo ${x:-${y}} <<EOF\ncd /nope\nEOF\ngit commit")).toEqual({ dir: CWD });
    expect(commit("cd ${HOME}/x && git commit")).toEqual({ unresolved: "${HOME}/x" });
  });
});

// Claude often opens a multi-line call with a comment, and contractions are common in them.
describe("comments are skipped", () => {
  for (const cmd of [
    "# Let's commit the fix\ngit commit -m x",
    "git add a # it's staged\ngit commit -m x",
    "cat > m <<'EOF' # it's the message\nfix: x\nEOF\ngit commit -F m",
    "# write it with <<EOF\ngit commit -m x",
    "# a `cd /nope` and $(cd /nope)\ngit commit",
    "true;# it's done\ngit commit",
  ]) {
    test(JSON.stringify(cmd), () => {
      expect(commit(cmd)).toEqual({ dir: CWD });
    });
  }
  test("a commit inside a comment is not a commit", () => {
    expect(commit("git status # then git commit")).toBeNull();
  });
  for (const cmd of [
    "echo a#b && git commit",
    "echo ${#arr} && git commit",
    "echo ${#arr[@]} && git commit",
    "echo $# && git commit",
    'echo "#" && git commit',
    "echo '# not a comment' && git commit",
    "echo \\# && git commit",
  ]) {
    test(`not a comment: ${cmd}`, () => {
      expect(commit(cmd)).toEqual({ dir: CWD });
    });
  }
  test("a mid-word # does not hide a later cd", () => {
    expect(commit("echo a#b; cd /abs && git commit")).toEqual({ dir: "/abs" });
  });
});

// The hook as settings.json runs it: from any cwd, with a toolchain that may be missing.
describe("hook entrypoint", () => {
  const repo = resolve(import.meta.dir, "../..");
  const settings = JSON.parse(readFileSync(join(repo, ".claude/settings.json"), "utf8"));
  const entry = settings.hooks.PreToolUse.flatMap((g: { hooks: unknown[] }) => g.hooks).find(
    (h: { command: string }) => h.command.includes("run-gate.ts"),
  );
  const outside = mkdtempSync(join(tmpdir(), "run-gate-"));
  const sh = Bun.which("sh") as string;
  const run = (command: string, PATH = process.env.PATH ?? "", stdin?: string) => {
    const p = Bun.spawnSync([sh, "-c", entry.command], {
      cwd: outside,
      env: { ...process.env, PATH, CLAUDE_PROJECT_DIR: repo },
      stdin: Buffer.from(stdin ?? JSON.stringify({ cwd: outside, tool_input: { command } })),
      stdout: "pipe",
      stderr: "pipe",
    });
    return { code: p.exitCode, out: p.stdout.toString() };
  };

  // `Bash(git commit *)` would skip `cd x && git commit`; a timeout under 180 s, or
  // `onFailure: "block"` (every Bash call refused when bun cannot start), defeats the gate.
  test("one commit gate: no PR gate, no onFailure block, a wildcard if, 180 s", () => {
    expect(entry.command).not.toContain("run-gate.ts pr");
    expect(entry.onFailure).not.toBe("block");
    if (entry.if !== undefined) expect(entry.if).toStartWith("Bash(*");
    expect(entry.timeout).toBeGreaterThanOrEqual(180);
  });
  test("ls from outside the repo is allowed silently", () => {
    expect(run("ls")).toEqual({ code: 0, out: "" });
  });
  // Under `bun test` the mise shim has already put Bun's install dir on PATH; Claude Code
  // starts hooks with only the shim, which finds no Bun version outside the repo.
  const shimOnly = (process.env.PATH ?? "")
    .split(":")
    .filter((p) => !p.includes("/mise/installs/"))
    .join(":");
  const shimWorksInRepo = Bun.spawnSync([sh, "-c", 'cd "$0" && bun --version', repo], {
    env: { ...process.env, PATH: shimOnly },
  }).success;
  test.skipIf(!shimWorksInRepo)("with only the mise shim on PATH", () => {
    expect(run("ls", shimOnly)).toEqual({ code: 0, out: "" });
    const { out } = run('cd "$WT" && git commit -m x', shimOnly);
    expect(JSON.parse(out).hookSpecificOutput.permissionDecision).toBe("deny");
  });
  test("a commit outside any worktree is denied", () => {
    const { code, out } = run("git commit -m x");
    expect(code).toBe(0);
    expect(JSON.parse(out).hookSpecificOutput.permissionDecision).toBe("deny");
  });
  const otherRepo = (pkg?: object) => {
    const dir = mkdtempSync(join(tmpdir(), "run-gate-repo-"));
    Bun.spawnSync(["git", "init", "-q", dir]);
    if (pkg) writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
    return dir;
  };
  test("a passing gate script, no package.json, or no gate script lets the commit run", () => {
    const repos = [
      otherRepo({ scripts: { lint: "exit 0" } }),
      otherRepo(),
      otherRepo({ scripts: { test: "exit 1" } }),
    ];
    for (const dir of repos) {
      expect(run(`cd ${dir} && git commit -m x`)).toEqual({ code: 0, out: "" });
    }
  });
  test("another repo's own failing gate script still denies", () => {
    const dir = otherRepo({ scripts: { lint: "exit 1" } });
    const { code, out } = run(`cd ${dir} && git commit -m x`);
    expect(code).toBe(0);
    expect(JSON.parse(out).hookSpecificOutput.permissionDecision).toBe("deny");
  });
  test("a crash before the command is classified is a non-blocking error", () => {
    expect(run("", undefined, "not json")).toEqual({ code: 1, out: "" });
  });
  test("a missing bun is a non-blocking error", () => {
    const { code, out } = run("ls", "/usr/bin:/bin");
    expect(out).toBe("");
    expect([0, 2]).not.toContain(code);
  });
});

describe("check command", () => {
  const MISE = ["mise", "exec", "--cd", "/r", "--", "bun", "run", "check"];
  test("a repo that pins its own Bun runs its whole pinned toolchain", () => {
    expect(gateCommand("/r", ["run", "check"], "1.4.4")).toEqual(MISE);
  });
  test("a repo that pins no Bun runs this one", () => {
    expect(gateCommand("/r", ["run", "check"], "")).toEqual([process.execPath, "run", "check"]);
  });
  test("a config mise will not read untrusted is left to mise exec, which trusts it", () => {
    expect(gateCommand("/r", ["run", "check"], null)).toEqual(MISE);
  });
});
