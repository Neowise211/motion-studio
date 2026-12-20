// Embeds docs/agent-guide.md into src/guide.generated.ts so the guide works in tests and the built server.
// Run: pnpm --filter @motion-studio/agents gen:guide. A test fails when the generated file is stale.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const markdown = readFileSync(join(here, '../../../docs/agent-guide.md'), 'utf8');
const out = `// GENERATED from docs/agent-guide.md by scripts/gen-guide.mjs. Do not edit; run \`pnpm --filter @motion-studio/agents gen:guide\`.
export const AGENT_GUIDE_MARKDOWN = ${JSON.stringify(markdown)};
`;
writeFileSync(join(here, '../src/guide.generated.ts'), out);
