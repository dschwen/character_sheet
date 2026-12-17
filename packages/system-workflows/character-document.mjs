import { z } from "zod";

/** Packages may narrow either JSON value with a JSON Schema in their rules data.
 * @param {{systemId:string, edition:string, schemaVersion:string, build?:object, state?:object}} definition */
export function characterDocumentShape({ systemId, edition, schemaVersion, build, state }) {
  return z.strictObject({
    system: z.literal(systemId),
    edition: z.literal(edition),
    schemaVersion: z.literal(schemaVersion),
    id: z.string().min(1),
    name: z.string().trim().min(1).max(80),
    build: payload(build),
    state: payload(state),
  });
}

/** @param {object | undefined} schema @returns {z.ZodType<z.JSONType>} */
function payload(schema) {
  return schema
    ? z.json().pipe(/** @type {z.ZodType<z.JSONType>} */ (z.fromJSONSchema(schema)))
    : z.json();
}

/** @typedef {z.infer<ReturnType<typeof characterDocumentShape>>} PackageCharacter */
/** @typedef {{severity:string, message:Record<string,string>, code:string}} Issue */

export class CharacterValidationError extends Error {
  /** @param {Issue[]} issues */
  constructor(issues) {
    super(
      issues.length
        ? issues.map(({ message, code }) => message.en ?? code).join(" ")
        : "The rules engine could not evaluate this character. Check its build and content references.",
    );
    this.issues = issues;
  }
}

/** Read a complete character. Only a form preview may evaluate an incomplete draft.
 * @template {{validations: Issue[]}} Evaluation
 * @param {z.ZodType<PackageCharacter>} schema
 * @param {unknown} input
 * @param {(character:PackageCharacter)=>Evaluation} evaluate */
export function readCharacter(schema, input, evaluate) {
  const character = schema.parse(input);
  let evaluation;
  try {
    evaluation = evaluate(character);
  } catch {
    throw new CharacterValidationError([]);
  }
  const errors = evaluation.validations.filter(({ severity }) => severity === "error");
  if (errors.length) throw new CharacterValidationError(errors);
  return { character, evaluation };
}
