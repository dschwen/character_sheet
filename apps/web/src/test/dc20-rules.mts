import { z } from "zod";
import { characterDocumentShape } from "../../../../packages/system-workflows/character-document.mjs";
import { randomUUID } from "node:crypto";
import { openRules } from "@dnd/rules-core";
import rules from "../../../../packages/content-dc20-0.10/rules/index.mjs";
import forms from "../../../../packages/content-dc20-0.10/creation/index.mjs";

/** A test-specific view of the JSON used by DC20's resource assertions. */
export const dc20Document = characterDocumentShape({
  systemId: "dc20",
  edition: "0.10",
  schemaVersion: "0.1.0",
}).extend({
  build: z.record(z.string(), z.json()),
  state: z.strictObject({
    loadout: z.strictObject({
      inventory: z.array(z.strictObject({ id: z.string(), quantity: z.number().int() })),
      armor: z.string(),
      held: z.array(z.string()),
    }),
    temp: z.number().int().optional(),
    recovery: z
      .strictObject({ shorts: z.number(), long: z.boolean(), half: z.string(), dc: z.number() })
      .optional(),
    terrain: z.string().optional(),
    stance: z.string().optional(),
    health: z.number().int(),
    action: z.number().int(),
    actionDeficit: z.number().int().optional(),
    stamina: z.number().int(),
    mana: z.number().int(),
    grit: z.number().int(),
    rest: z.number().int(),
    conditions: z
      .array(
        z.object({
          id: z.string(),
          source: z.string(),
          stacks: z.number().int(),
          rounds: z.number().int(),
        }),
      )
      .optional(),
  }),
});

/** A saved DC20 character. */
export interface Dc20Character {
  system: "dc20";
  edition: "0.10";
  schemaVersion: "0.1.0";
  id: string;
  name: string;
  build: Record<string, unknown>;
  state: z.infer<typeof dc20Document>["state"];
}

type Build = Record<string, unknown>;
interface Check {
  id: string;
  modifier: number;
}
interface Evaluation {
  checks: Check[];
  resources: { id: string; value: number; max: number }[];
  updates: { id: string; available: boolean; changes: Record<string, number> }[];
  validations: { code: string; message: string }[];
}

/** The shared engine with DC20's rules. Read a rule with `engine.read(name, args, inputOf(…))`. */
export const engine = openRules(rules);
const input = (build: Build, state: object = {}) => ({
  character: { build, state },
  packages: [],
});

/** The input for reading a rule of a character or a build. */
export function inputOf(character: { build: Build; state?: object }) {
  return input(character.build, character.state);
}

/** The build the create form starts with. */
export const defaultBuild = forms.definitions.defaultBuild as Build;

export function evaluateDc20(character: Pick<Dc20Character, "build" | "state">) {
  return engine.evaluate({ character, packages: [] }) as unknown as Evaluation;
}

/** The messages of the build's issues. */
export function buildIssues(build: Build) {
  return engine
    .read<{ message: string }[]>("buildIssues", [], input(build))
    .map(({ message }) => message);
}

/**
 * Makes a character the way the create and edit forms do: choices of groups that do not apply
 * are dropped and groups that apply start from their defaults. An edit keeps the resources spent
 * from the previous character.
 */
export function makeDc20Character(name: string, build: Build, previous?: Dc20Character) {
  const groups = engine.read<Record<string, { applies: boolean; defaults: unknown }>>(
    "buildGroups",
    [],
    input(build),
  );
  const prepared: Build = Object.fromEntries(
    Object.entries(build).filter(([id]) => groups[id]?.applies !== false),
  );
  for (const [id, group] of Object.entries(groups))
    if (group.applies && prepared[id] == null) prepared[id] = group.defaults;
  const issues = buildIssues(prepared);
  if (issues.length > 0) throw new Error(issues.join(" "));
  const finished = engine.read<Build>("finishedBuild", [], input(prepared));
  const state = engine.read<Dc20Character["state"]>(
    "fittedState",
    [previous ? evaluateDc20(previous).resources : null],
    input(finished, previous?.state),
  );
  return {
    system: "dc20",
    edition: "0.10",
    schemaVersion: "0.1.0",
    id: previous?.id ?? randomUUID(),
    name,
    build: finished,
    state,
  } satisfies Dc20Character;
}

/** The character's derived numbers, such as its defenses. */
export function factsOf(character: Dc20Character) {
  return engine.read<Record<string, number>>("facts", [], inputOf(character));
}

/** The state changes of an update, or nothing when it is unavailable. */
export function updateChanges(character: Dc20Character, id: string) {
  const update = evaluateDc20(character).updates.find((entry) => entry.id === id);
  return update?.available ? update.changes : undefined;
}

/** The modifier of one of the character's checks. */
export function checkModifier(character: Dc20Character, id: string) {
  return evaluateDc20(character).checks.find((check) => check.id === id)?.modifier;
}

/** The validation codes of a saved character. */
export function validationCodes(character: Pick<Dc20Character, "build" | "state">) {
  return evaluateDc20(character).validations.map(({ code }) => code);
}

export function restPlan(character: Dc20Character, kind: string, options: object = {}) {
  return engine.read<{
    available: boolean;
    problem: string;
    changes: Partial<Dc20Character["state"]>;
    needsRoll: boolean;
    dc: number;
  }>("restProposal", [{ kind, ...options }], inputOf(character));
}
