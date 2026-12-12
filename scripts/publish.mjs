#!/usr/bin/env node
// Commit and publish the current working tree. See "Publishing a post" in README.md.
//
//   npm run publish -- "New note on the Arctic"
//   npm run publish -- "Fix the quote indent" --skip-build
//
// It stages everything, refuses to commit an empty change, optionally rebuilds
// the publishing bundle as a smoke test, commits, then pushes with retries (the
// proxy drops the SSH connection now and then). GitHub Actions does the real
// deploy on push.
import { execFileSync } from "node:child_process";
import process from "node:process";

const argv = process.argv.slice(2);
const skipBuild = argv.includes("--skip-build");
const message = argv.filter((a) => !a.startsWith("--")).join(" ").trim();

function git(args, opts = {}) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts }).trim();
}

function run(cmd, args) {
  return execFileSync(cmd, args, { encoding: "utf8", stdio: ["inherit", "pipe", "pipe"] });
}

function fail(text) {
  console.error(text);
  process.exit(1);
}

if (!message) {
  fail("usage: npm run publish -- \"what changed\" [--skip-build]");
}

const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
if (branch !== "main") fail("on branch " + branch + ", expected main");

// Build output and the font cache are already ignored by .gitignore.
git(["add", "-A"]);

const staged = git(["diff", "--cached", "--name-only"]);
if (!staged) fail("nothing to commit");

console.log("staging:");
for (const f of staged.split("\n")) console.log("  " + f);
console.log("");

if (!skipBuild) {
  console.log("building dist-publish as a smoke test...");
  try {
    run("npm", ["run", "build:publish"]);
    console.log("build ok");
  } catch (err) {
    console.error(String(err.stdout || "") + String(err.stderr || ""));
    fail("build failed; nothing was committed. Use --skip-build to ignore.");
  }
}

git(["commit", "-m", message]);
const head = git(["rev-parse", "--short", "HEAD"]);
console.log("committed " + head + ": " + message);

// The proxy in front of github.com occasionally times out mid-handshake. Retry a
// few times and confirm through ls-remote instead of trusting the exit code.
let pushed = false;
for (let attempt = 1; attempt <= 5 && !pushed; attempt++) {
  try {
    console.log("push attempt " + attempt + "...");
    execFileSync("git", ["push", "origin", "main"], { stdio: ["ignore", "pipe", "pipe"] });
  } catch (err) {
    const msg = String(err.stderr || err.message || "");
    console.error(msg.split("\n").filter(Boolean).slice(-2).join("\n"));
  }
  try {
    const remote = git(["ls-remote", "origin", "main"]);
    pushed = remote.startsWith(git(["rev-parse", "HEAD"]));
  } catch {}
  if (!pushed) await new Promise((r) => setTimeout(r, 3000));
}

if (!pushed) fail("could not push after 5 attempts; the commit is local, rerun \"git push origin main\"");
console.log("pushed " + head + "; GitHub Actions redeploys in about a minute");
console.log("watch: gh run list --repo ailerie/ailerie.github.io");