import { z } from 'zod';

export const roleSchema = z.enum(['teen', 'parent', 'coach']);

const nonBlankIdSchema = z.string().trim().min(1).max(64);
const dateOnlyStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date string');
const isoDateTimeWithOffsetSchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/,
    'Expected ISO 8601 datetime with explicit timezone offset',
  );

export const toolEnvelopeSchema = z
  .object({
    caller_id: nonBlankIdSchema,
    role: roleSchema,
    args: z.record(z.string(), z.unknown()),
  })
  .strict();

export type ToolEnvelope = z.infer<typeof toolEnvelopeSchema>;

export const listStudentsArgsSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const getRoadmapArgsSchema = z
  .object({
    student_id: nonBlankIdSchema,
  })
  .strict();

export const listSessionsArgsSchema = z
  .object({
    student_id: nonBlankIdSchema,
    status: z.enum(['upcoming', 'past']).optional(),
  })
  .strict();

export const getProgressArgsSchema = z
  .object({
    student_id: nonBlankIdSchema,
    from: dateOnlyStringSchema.optional(),
    to: dateOnlyStringSchema.optional(),
  })
  .strict();

export const searchFaqsArgsSchema = z
  .object({
    query: z.string().trim().min(1).max(500),
  })
  .strict();

export const rescheduleSessionArgsSchema = z
  .object({
    session_id: nonBlankIdSchema,
    new_datetime: isoDateTimeWithOffsetSchema,
  })
  .strict();

export const escalateToCoachArgsSchema = z
  .object({
    student_id: nonBlankIdSchema,
    reason: z.string().trim().min(1).max(100),
    summary: z.string().trim().min(1).max(4000),
  })
  .strict();

export const logFeedbackArgsSchema = z
  .object({
    student_id: nonBlankIdSchema,
    text: z.string().trim().min(1).max(4000),
  })
  .strict();

export const actionEventSchema = z.discriminatedUnion('tool', [
  z
    .object({
      event_id: z.string().min(1),
      tool: z.literal('reschedule_session'),
      caller_id: nonBlankIdSchema,
      role: roleSchema,
      student_id: nonBlankIdSchema,
      timestamp: isoDateTimeWithOffsetSchema,
      payload: z
        .object({
          session_id: nonBlankIdSchema,
          old_start: isoDateTimeWithOffsetSchema,
          new_start: isoDateTimeWithOffsetSchema,
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      event_id: z.string().min(1),
      tool: z.literal('escalate_to_coach'),
      caller_id: nonBlankIdSchema,
      role: roleSchema,
      student_id: nonBlankIdSchema,
      timestamp: isoDateTimeWithOffsetSchema,
      payload: z
        .object({
          task_id: z.string().min(1),
          coach_id: nonBlankIdSchema,
          reason: z.string().trim().min(1).max(100),
          summary: z.string().trim().min(1).max(4000),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      event_id: z.string().min(1),
      tool: z.literal('log_feedback'),
      caller_id: nonBlankIdSchema,
      role: roleSchema,
      student_id: nonBlankIdSchema,
      timestamp: isoDateTimeWithOffsetSchema,
      payload: z
        .object({
          feedback_id: z.string().min(1),
          text: z.string().trim().min(1).max(4000),
        })
        .strict(),
    })
    .strict(),
]);

export function toParametersJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
  const { $schema: _, ...rest } = jsonSchema;
  return rest;
}
