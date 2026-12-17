import fs from 'node:fs';
import path from 'node:path';
import { parseInstant } from '../domain/clock';
import type { ActionEvent } from '../domain/types';
import { actionEventSchema } from '../tools/schemas';

export interface ActionJournal {
  append(event: ActionEvent): void;
  readAll(): ActionEvent[];
  clear(): void;
}

function assertValidEventTimestamps(event: ActionEvent, lineNum: number, filePath: string): void {
  if (!parseInstant(event.timestamp)) {
    throw new Error(`Invalid timestamp at line ${lineNum} in ${filePath}: ${event.timestamp}`);
  }
  if (event.tool === 'reschedule_session') {
    if (!parseInstant(event.payload.old_start)) {
      throw new Error(
        `Invalid old_start at line ${lineNum} in ${filePath}: ${event.payload.old_start}`,
      );
    }
    if (!parseInstant(event.payload.new_start)) {
      throw new Error(
        `Invalid new_start at line ${lineNum} in ${filePath}: ${event.payload.new_start}`,
      );
    }
  }
}

export function createJsonlJournal(filePath: string): ActionJournal {
  return {
    append(event: ActionEvent): void {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.appendFileSync(filePath, `${JSON.stringify(event)}\n`, 'utf8');
    },

    readAll(): ActionEvent[] {
      if (!fs.existsSync(filePath)) return [];
      const raw = fs.readFileSync(filePath, 'utf8');
      if (raw.trim() === '') return [];

      return raw
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line, index) => {
          const lineNum = index + 1;
          let parsedJson: unknown;
          try {
            parsedJson = JSON.parse(line);
          } catch {
            throw new Error(`Corrupt JSONL entry at line ${lineNum} in ${filePath}`);
          }
          const validated = actionEventSchema.safeParse(parsedJson);
          if (!validated.success) {
            throw new Error(`Invalid action event at line ${lineNum} in ${filePath}`);
          }
          assertValidEventTimestamps(validated.data, lineNum, filePath);
          return validated.data;
        });
    },

    clear(): void {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, '', 'utf8');
    },
  };
}
