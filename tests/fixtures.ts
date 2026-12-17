import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createJsonlJournal, type ActionJournal } from '../src/data/journal';
import { loadBaseline, type Baseline } from '../src/data/loader';
import { createStore, type Store } from '../src/data/store';
import { createFixedClock, type Clock } from '../src/domain/clock';
import type { ToolDefinition } from '../src/domain/types';
import { toolRegistry } from '../src/tools/registry';

export interface TestHarness {
  app: Express;
  store: Store;
  clock: Clock;
  journal: ActionJournal;
  journalPath: string;
  tempDir: string;
  cleanup(): void;
}

export interface TestHarnessOptions {
  mutateBaseline?: (baseline: Baseline) => Baseline;
  tools?: readonly ToolDefinition[];
  journal?: ActionJournal;
  nowIso?: string;
  timezone?: string;
  replayOnStart?: boolean;
}

export function createTestHarness(options: TestHarnessOptions = {}): TestHarness {
  const config = loadConfig();
  let baseline = loadBaseline(config.dataDir);
  if (options.mutateBaseline) {
    baseline = options.mutateBaseline(structuredClone(baseline));
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alcovia-tools-test-'));
  const journalPath = path.join(tempDir, 'actions_log.jsonl');
  const journal = options.journal ?? createJsonlJournal(journalPath);
  const clock = createFixedClock(
    options.nowIso ?? baseline.meta.now,
    options.timezone ?? baseline.meta.timezone,
  );
  const store = createStore(baseline);
  if (options.replayOnStart) {
    store.replayEvents(journal.readAll());
  }

  const app = createApp({
    store,
    clock,
    journal,
    tools: options.tools ?? toolRegistry,
  });

  return {
    app,
    store,
    clock,
    journal,
    journalPath,
    tempDir,
    cleanup() {
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}
