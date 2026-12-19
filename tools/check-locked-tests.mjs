#!/usr/bin/env node
// Locked acceptance tests (SPEC.md, "Locked acceptance tests"). A PR may add files under tests/acceptance/ and may
// append milestones to tests/acceptance/enabled.json, but it may not modify or delete an existing locked file or
// remove a milestone from enabled.json. Only the lead can lift this, by adding the `locked-tests-change` label.
//
// Env: BASE_SHA (the PR base), LABELS (comma-separated PR labels). Exit 0 ok, 1 violation, 2 cannot run.
import { execFileSync } from 'node:child_process';

const LOCKED_DIR = 'tests/acceptance/';
// Locked files outside tests/acceptance/ (the M1 scaffold test).
const LOCKED_FILES = ['packages/core/src/scaffold.test.ts'];
const ENABLED = 'tests/acceptance/enabled.json';
const base = process.env.BASE_SHA;
const labels = (process.env.LABELS ?? '').split(',').map((l) => l.trim());

if (!base) {
  console.error('check-locked-tests: BASE_SHA is not set');
  process.exit(2);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const changed = git(
  'diff',
  '--name-status',
  '--no-renames',
  `${base}...HEAD`,
  '--',
  LOCKED_DIR,
  ...LOCKED_FILES,
)
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [status, path] = line.split('\t');
    return { status, path };
  });

const problems = [];
for (const { status, path } of changed) {
  if (status === 'A') continue;
  if (path === ENABLED && status === 'M') {
    const before = JSON.parse(git('show', `${base}:${ENABLED}`));
    const after = JSON.parse(git('show', `HEAD:${ENABLED}`));
    const removed = before.milestones.filter((m) => !after.milestones.includes(m));
    if (removed.length) problems.push(`${ENABLED}: milestones removed: ${removed.join(', ')}`);
    continue;
  }
  problems.push(`${path}: ${status === 'D' ? 'deleted' : 'modified'} (locked acceptance test)`);
}

if (problems.length === 0) {
  console.log('check-locked-tests: locked acceptance tests unchanged');
  process.exit(0);
}
if (labels.includes('locked-tests-change')) {
  console.log('check-locked-tests: changes allowed by the lead (label locked-tests-change):');
  for (const p of problems) console.log(`  ${p}`);
  process.exit(0);
}
for (const p of problems) console.log(`::error file=${p.split(':')[0]}::${p}`);
console.log(
  'Locked acceptance tests may not be edited by a lane. If the test itself is wrong, ask the lead.',
);
process.exit(1);
