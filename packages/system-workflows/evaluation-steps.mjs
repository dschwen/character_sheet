import { z } from "zod";

const traceSchema = z
  .object({
    id: z.string(),
    result: z.unknown().optional(),
    nodes: z.unknown().array(),
    sourceReferences: z.unknown().array(),
  })
  .strict();

/**
 * What a step adds to the sheet of a character.
 *
 * - `derive` names a value. It sets the fact, the value and the trace of that name to `result`.
 * - `explain` names only a trace. With `extend`, its nodes and sources follow the ones it has, and
 *   the result stays as it is unless the entry has one.
 * - `facts` sets facts by name, and `values` and `traces` add finished ones.
 * - `append` adds entries to lists of the sheet, and `set` replaces whole parts of it.
 * - `issue` reports a problem.
 */
const entrySchema = z
  .object({
    derive: z.string().optional(),
    explain: z.string().optional(),
    extend: z.boolean().default(false),
    result: z.unknown().optional(),
    nodes: z
      .object({
        id: z.string(),
        operation: z.string(),
        inputs: z.unknown().array(),
        // The result of the trace, unless the node says otherwise.
        output: z.unknown().optional(),
        label: z.string().optional(),
        // A node that had no effect, and why.
        suppressed: z.boolean().optional(),
        reason: z.string().optional(),
      })
      .strict()
      .array()
      .default([]),
    sources: z.unknown().array().default([]),
    facts: z.record(z.string(), z.unknown()).default({}),
    values: z
      .record(z.string(), z.object({ value: z.unknown().optional(), traceId: z.string() }).loose())
      .default({}),
    traces: z.record(z.string(), traceSchema).default({}),
    append: z.record(z.string(), z.unknown().array()).default({}),
    set: z.record(z.string(), z.unknown()).default({}),
    issue: z
      .object({
        severity: z.string().default("error"),
        code: z.string(),
        message: z.string(),
        paths: z.string().array(),
      })
      .strict()
      .optional(),
  })
  .strict();

/** @typedef {{ id: string, result: unknown, nodes: unknown[], sourceReferences: unknown[] }} Trace */
/**
 * @typedef {{ facts: Record<string, unknown>, traces: Record<string, Trace>,
 *   values: Record<string, { value: unknown, traceId: string }>, validations: unknown[] }} Sheet
 */

/** Adds an entry to the sheet. @param {Sheet} sheet @param {unknown} source */
export function applyEntry(sheet, source) {
  const entry = entrySchema.parse(source);
  Object.assign(sheet.traces, entry.traces);
  Object.assign(sheet.values, entry.values);
  const traceId = entry.derive ?? entry.explain;
  if (traceId !== undefined) {
    const known = entry.extend ? sheet.traces[traceId] : undefined;
    const result = entry.result === undefined ? known?.result : entry.result;
    sheet.traces[traceId] = {
      id: traceId,
      result,
      nodes: [
        ...(known?.nodes ?? []),
        ...entry.nodes.map((node) => ({
          ...node,
          id: `${traceId}.${node.id}`,
          inputs: node.inputs.map((input) => input ?? null),
          output: node.output === undefined ? result : node.output,
        })),
      ],
      sourceReferences: [...(known?.sourceReferences ?? []), ...entry.sources],
    };
  }
  if (entry.derive !== undefined) {
    sheet.facts[entry.derive] = entry.result;
    sheet.values[entry.derive] = { value: entry.result, traceId: entry.derive };
  }
  Object.assign(sheet.facts, entry.facts);
  const parts = /** @type {Record<string, unknown>} */ (sheet);
  for (const [part, items] of Object.entries(entry.append)) {
    /** @type {unknown} */
    const list = parts[part];
    if (!Array.isArray(list)) throw new Error(`The sheet has no list ${part}.`);
    parts[part] = list.concat(items);
  }
  Object.assign(sheet, entry.set);
  if (entry.issue) {
    const { code, message, ...issue } = entry.issue;
    const id = `${code.toLowerCase()}-${String(sheet.validations.length + 1)}`;
    sheet.validations.push({ id, code, message: { en: message }, ...issue });
  }
}
