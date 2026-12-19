import { rm } from 'node:fs/promises';
import type { FullConfig } from '@playwright/test';

export default async function cleanup({ metadata }: FullConfig) {
  await rm(metadata.home, { recursive: true, force: true });
}
