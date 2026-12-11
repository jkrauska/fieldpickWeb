#!/usr/bin/env node
// Fails if tracked (or staged, with --staged) files contain personal contact data or secrets.
// This repo is public: rosters, coach names, emails and phone numbers live only in D1.
// Inspired by jamesmharvey/fieldpick scripts/privacy_guard.py.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const staged = process.argv.includes("--staged");
const files = execFileSync("git", staged ? ["diff", "--cached", "--name-only", "--diff-filter=ACM"] : ["ls-files"], {
  encoding: "utf8",
})
  .split("\n")
  .filter(Boolean);

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const ALLOWED_EMAIL_DOMAINS = new Set(["example.com", "example.org", "example.invalid", "anthropic.com", "users.noreply.github.com"]);
const PHONE = /(?<![\w.])(?:\+1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]\d{3}[ .-]\d{4}(?!\w)/;
const SECRETS = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /"private_key"\s*:\s*"-----BEGIN/,
  /AKIA[0-9A-Z]{16}/,
  /ghp_[A-Za-z0-9]{36}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
];
const SKIP = [/^pnpm-lock\.yaml$/, /\.(png|jpe?g|gif|webp|wasm|ico|pdf)$/i, /^LICENSE$/];
const FORBIDDEN_PATHS = [/(^|\/)\.dev\.vars$/, /(^|\/)\.env(\.|$)(?!example)/, /secret.*\.json$/i, /^private\//];

const problems = [];
for (const f of files) {
  if (FORBIDDEN_PATHS.some((r) => r.test(f)) && !f.endsWith(".example.json")) problems.push(`${f}: file must not be committed`);
  if (SKIP.some((r) => r.test(f))) continue;
  let text;
  try {
    text = readFileSync(f, "utf8");
  } catch {
    continue;
  }
  const bad = [...text.matchAll(EMAIL)].filter((m) => !ALLOWED_EMAIL_DOMAINS.has(m[0].split("@")[1].toLowerCase()));
  // Values are never printed, only the kind of finding.
  if (bad.length) problems.push(`${f}: ${bad.length} email address(es)`);
  if (PHONE.test(text)) problems.push(`${f}: possible phone number`);
  if (SECRETS.some((r) => r.test(text))) problems.push(`${f}: possible secret/key`);
}

if (problems.length) {
  console.error("privacy-guard: blocked\n  " + problems.join("\n  "));
  console.error("Keep people's names and contacts in the database, not in git. Use team codes like Majors_07.");
  process.exit(1);
}
console.log(`privacy-guard: ${files.length} files clean`);
