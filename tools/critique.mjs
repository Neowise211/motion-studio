#!/usr/bin/env node
// CLI wrapper for the Motion Studio visual self-critique engine.
// Usage:
//   node tools/critique.mjs --project <id> [--proposal <id>] [--ref <path> | --ref-asset <id>]
//     [--count 12] [--from <frame>] [--to <frame>] [--frames 0,30,60] [--scale 0.5]
//     [--pairs] [--no-sheet] [--out <dir>] [--server http://127.0.0.1:4317]

import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

function usage() {
  console.error(
    [
      'Usage: node tools/critique.mjs --project <id> [options]',
      '',
      'Options:',
      '  --project <id>        Project ID (required)',
      '  --proposal <id>       Pending proposal ID to critique before applying',
      '  --ref <path>          Local reference video/image path (requires MOTION_IMPORT_ROOTS on server)',
      '  --ref-asset <id>      Project video/image asset ID to compare against',
      '  --count <n>           Number of evenly spaced frames (2-24, default: 12)',
      '  --from <frame>        Start frame of sampling range',
      '  --to <frame>          End frame of sampling range',
      '  --frames <list>       Comma-separated explicit frame indices (e.g. 0,30,60)',
      '  --scale <n>           Render scale (0.1-1.0, default: 0.5)',
      '  --pairs               Also save per-frame side-by-side pair PNGs',
      '  --no-sheet            Skip contact sheet PNG generation',
      '  --out <dir>           Output directory (default: ./critique-out)',
      '  --server <url>        Server base URL (default: http://127.0.0.1:4317)',
      '  --help                Show this help text',
    ].join('\n'),
  );
}

function bar(score) {
  const filled = Math.max(0, Math.min(20, Math.round(score / 5)));
  return `${'#'.repeat(filled)}${'-'.repeat(20 - filled)}`;
}

function printReport(report, savedFiles) {
  const header = `Critique: ${report.projectId} (rev ${report.revision}${report.proposalId ? `, proposal ${report.proposalId}` : ''}) | ${report.preset} | ${report.sampledFrames.length} frames`;
  console.log(`\n${header}`);
  console.log('='.repeat(Math.min(88, header.length)));

  const dims = ['scale', 'layout', 'typography', 'colour', 'motion', 'timing', 'contrast', 'overall'];
  for (const dim of dims) {
    const score = report.scores?.[dim] ?? 0;
    const label = dim === 'overall' ? 'OVERALL' : dim.padEnd(10);
    if (dim === 'overall') console.log('-'.repeat(42));
    console.log(`  ${label.padEnd(10)}  ${String(score).padStart(3)}/100  [${bar(score)}]`);
  }

  console.log(`\n  Ready to ship: ${report.readyToShip ? 'YES' : 'NO'}`);

  if (report.polishChecklist) {
    const entries = Object.entries(report.polishChecklist);
    const failed = entries.filter(([, ok]) => !ok).map(([name]) => name);
    console.log(
      failed.length === 0
        ? '  Checklist:     All checks passed'
        : `  Checklist:     Failed -> ${failed.join(', ')}`,
    );
  }

  if (Array.isArray(report.worstFrames) && report.worstFrames.length > 0) {
    console.log('\nWorst Frames:');
    for (const entry of report.worstFrames) {
      console.log(
        `  - Frame ${String(entry.frame).padStart(4)}  (${String(entry.score).padStart(3)}/100)  ${entry.reason}`,
      );
    }
  }

  if (Array.isArray(report.issues) && report.issues.length > 0) {
    console.log('\nIssues & Fixes:');
    for (const issue of report.issues) {
      const tag = issue.severity.toUpperCase().padEnd(8);
      const loc = issue.frame === null ? 'seq   ' : `f${String(issue.frame).padStart(4)} `;
      console.log(`  [${tag}] ${loc} (${issue.dimension}) ${issue.message}`);
      console.log(`             -> Fix: ${issue.suggestion}`);
    }
  } else {
    console.log('\nIssues & Fixes:\n  None.');
  }

  if (savedFiles.length > 0) {
    console.log('\nSaved:');
    for (const file of savedFiles) {
      console.log(`  - ${file}`);
    }
  }
  console.log('');
}

async function main() {
  const { values } = parseArgs({
    options: {
      project: { type: 'string' },
      proposal: { type: 'string' },
      ref: { type: 'string' },
      'ref-asset': { type: 'string' },
      count: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      frames: { type: 'string' },
      scale: { type: 'string' },
      pairs: { type: 'boolean', default: false },
      'no-sheet': { type: 'boolean', default: false },
      out: { type: 'string', default: './critique-out' },
      server: { type: 'string', default: 'http://127.0.0.1:4317' },
      help: { type: 'boolean', default: false },
    },
    strict: true,
  });

  if (values.help) {
    usage();
    return;
  }
  if (!values.project) {
    console.error('Error: --project <id> is required.\n');
    usage();
    process.exitCode = 1;
    return;
  }

  const body = {
    includeSheet: !values['no-sheet'],
    includePairs: Boolean(values.pairs),
  };
  if (values.proposal) body.proposalId = values.proposal;
  if (values.ref) body.referencePath = resolve(values.ref);
  if (values['ref-asset']) body.referenceAssetId = values['ref-asset'];
  if (values.count !== undefined) body.count = Number(values.count);
  if (values.from !== undefined) body.fromFrame = Number(values.from);
  if (values.to !== undefined) body.toFrame = Number(values.to);
  if (values.scale !== undefined) body.scale = Number(values.scale);
  if (values.frames) {
    body.frames = values.frames
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
  }

  const baseUrl = values.server.replace(/\/+$/, '');
  const url = `${baseUrl}/api/projects/${encodeURIComponent(values.project)}/critique`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.error?.message ?? `HTTP ${response.status}`;
    console.error(`Critique failed: ${message}`);
    process.exitCode = 1;
    return;
  }

  const outDir = resolve(values.out);
  await mkdir(outDir, { recursive: true });
  const savedFiles = [];

  if (typeof payload.contactSheetPngBase64 === 'string') {
    const sheetPath = join(outDir, 'contact-sheet.png');
    await writeFile(sheetPath, Buffer.from(payload.contactSheetPngBase64, 'base64'));
    savedFiles.push(sheetPath);
  }

  if (Array.isArray(payload.pairs)) {
    for (const pair of payload.pairs) {
      if (typeof pair?.pngBase64 !== 'string') continue;
      const pairPath = join(outDir, `pair-${String(pair.frame).padStart(4, '0')}.png`);
      await writeFile(pairPath, Buffer.from(pair.pngBase64, 'base64'));
      savedFiles.push(pairPath);
    }
  }

  const { contactSheetPngBase64: _sheet, pairs: _pairs, ...report } = payload;
  const reportPath = join(outDir, 'critique-report.json');
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  savedFiles.unshift(reportPath);

  printReport(report, savedFiles);
}

main().catch((error) => {
  console.error(`Critique error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
