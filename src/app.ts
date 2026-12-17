import express, { type ErrorRequestHandler, type Express } from 'express';
import type { ActionJournal } from './data/journal';
import type { Store } from './data/store';
import { resolvePrincipal } from './domain/authorization';
import type { Clock } from './domain/clock';
import { DomainError, errorEnvelope, errorHttpStatus } from './domain/errors';
import type { ToolDefinition } from './domain/types';
import { toolEnvelopeSchema, toParametersJsonSchema } from './tools/schemas';

export interface AppDependencies {
  store: Store;
  clock: Clock;
  journal: ActionJournal;
  tools: readonly ToolDefinition[];
}

export function createApp({ store, clock, journal, tools }: AppDependencies): Express {
  const app = express();
  const toolMap = new Map(tools.map((tool) => [tool.name, tool]));

  app.use(express.json({ limit: '64kb' }));

  app.get('/tools', (_req, res) => {
    res.json({
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: toParametersJsonSchema(tool.argsSchema),
      })),
    });
  });

  app.post('/tools/:name', async (req, res, next) => {
    try {
      const envelope = toolEnvelopeSchema.safeParse(req.body);
      if (!envelope.success) {
        throw new DomainError('invalid_request', 'Invalid tool request envelope.');
      }

      const tool = toolMap.get(req.params.name);
      if (!tool) {
        throw new DomainError('not_found', `Unknown tool: ${req.params.name}`);
      }

      const state = store.getState();
      const principal = resolvePrincipal(envelope.data.caller_id, envelope.data.role, state);

      const rawArgs = envelope.data.args;
      if (
        tool.requiresStudentId &&
        !Object.prototype.hasOwnProperty.call(rawArgs, 'student_id') &&
        principal.studentIds.size > 1 &&
        tool.argsSchema.safeParse({ ...rawArgs, student_id: '__probe__' }).success
      ) {
        throw new DomainError(
          'needs_clarification',
          'Multiple students are in your scope; please specify student_id (call list_students first if needed).',
        );
      }

      const parsedArgs = tool.argsSchema.safeParse(rawArgs);
      if (!parsedArgs.success) {
        throw new DomainError('invalid_request', 'Invalid tool arguments.');
      }

      const data = await tool.handler(parsedArgs.data, {
        principal,
        store,
        clock,
        journal,
      });

      res.json({ ok: true, data });
    } catch (err) {
      next(err);
    }
  });

  app.post('/reset', async (_req, res, next) => {
    try {
      await store.runExclusive(() => {
        journal.clear();
        store.reset();
      });
      res.json({ ok: true, data: {} });
    } catch (err) {
      next(err);
    }
  });

  const handleError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof DomainError) {
      res.status(errorHttpStatus(err.code)).json(errorEnvelope(err.code, err.message));
      return;
    }

    const bodyParserType =
      typeof err === 'object' && err !== null && 'type' in err ? err.type : undefined;
    if (bodyParserType === 'entity.parse.failed' || bodyParserType === 'entity.too.large') {
      res
        .status(400)
        .json(errorEnvelope('invalid_request', 'Malformed or oversized JSON request body.'));
      return;
    }

    // Brief defines only four error codes; avoid leaking internal exception details.
    res.status(500).json(errorEnvelope('invalid_request', 'Internal server error.'));
  };

  app.use(handleError);

  return app;
}
