import { createApp } from './app';
import { loadConfig } from './config';
import { createJsonlJournal } from './data/journal';
import { loadBaseline } from './data/loader';
import { createStore } from './data/store';
import { createFixedClock } from './domain/clock';
import { toolRegistry } from './tools/registry';

const config = loadConfig();
const baseline = loadBaseline(config.dataDir);
const clock = createFixedClock(baseline.meta.now, baseline.meta.timezone);
const store = createStore(baseline);
const journal = createJsonlJournal(config.journalPath);

store.replayEvents(journal.readAll());

const app = createApp({ store, clock, journal, tools: toolRegistry });

app.listen(config.port, () => {
  console.log(`Alcovia tool service listening on port ${config.port}`);
});
