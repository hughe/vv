import * as path from "path";
import { execFile } from "child_process";

export interface GitVersions {
  /** True when a previous version exists to diff against. */
  available: boolean;
  /** Commit holding version A (the previous version); null when unavailable. */
  oldRev: string | null;
  /** Short description of A, e.g. "HEAD" or "abc1234". */
  oldLabel: string;
  /** Short description of B, e.g. "uncommitted changes" or "abc1234". */
  newLabel: string;
}

const UNAVAILABLE: GitVersions = {
  available: false,
  oldRev: null,
  oldLabel: "",
  newLabel: "",
};

function git(root: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-C", root, ...args],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
      (err, stdout) => resolve(err ? null : stdout)
    );
  });
}

function short(rev: string): string {
  return rev.slice(0, 7);
}

/**
 * Decide which two versions of a file to compare, per the rules:
 *  - working copy differs from the last commit touching the file (C1):
 *    diff(working, C1) — "A is committed, B is not".
 *  - working copy equals C1: diff(C1, C2) where C2 is the commit before
 *    C1 that touched the file — "both committed".
 * Unavailable when the file is not tracked, git fails, or there is no
 * second version.
 */
export async function findGitVersions(
  root: string,
  absFile: string,
  working: string
): Promise<GitVersions> {
  const rel = path.relative(root, absFile).split(path.sep).join("/");
  if (rel.startsWith("..") || rel === "") return UNAVAILABLE;

  const log = await git(root, ["log", "-n", "2", "--format=%H", "--", rel]);
  if (log === null) return UNAVAILABLE;
  const revs = log.split("\n").filter(Boolean);
  if (revs.length === 0) return UNAVAILABLE;

  const head = await git(root, ["show", `${revs[0]}:${rel}`]);
  if (head === null) return UNAVAILABLE;

  if (head !== working) {
    return {
      available: true,
      oldRev: revs[0],
      oldLabel: revs[0] === (await git(root, ["rev-parse", "HEAD"]))?.trim() ? "HEAD" : short(revs[0]),
      newLabel: "uncommitted changes",
    };
  }

  if (revs.length < 2) return UNAVAILABLE;
  return {
    available: true,
    oldRev: revs[1],
    oldLabel: short(revs[1]),
    newLabel: short(revs[0]),
  };
}

/** Content of a file at a commit, or null if it does not exist there. */
export async function gitShow(root: string, absFile: string, rev: string): Promise<string | null> {
  const rel = path.relative(root, absFile).split(path.sep).join("/");
  return git(root, ["show", `${rev}:${rel}`]);
}
