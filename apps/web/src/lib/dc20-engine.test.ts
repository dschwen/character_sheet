import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { openRules } from "@dnd/rules-core";
import rules from "../../../../packages/content-dc20-0.10/rules/index.mjs";

interface Recorded {
  id: string;
  character?: { state: { loadout: { held: string[] } } };
  facts?: Record<string, number>;
  resources?: Record<string, { min: number; max: number; value?: number }>;
  actions?: Record<
    string,
    | { proposal: { modifier: number; request: { label: string } } }
    | { changes: Record<string, number> }
    | null
  >;
  attacks?: (
    ({ label: string; total: number; expression: string; detail: string } | null)[] | null
  )[];
}
interface Evaluated {
  facts: Record<string, number>;
  resources: { id: string; min: number; max: number; value: number | null }[];
  checks: { id: string; modifier: number; rollLabel: string }[];
  updates: { id: string; available: boolean; changes: Record<string, number> }[];
}

// The release 11 baseline with current inventory, AP limits and static actions.
const recorded = (
  JSON.parse(
    readFileSync(
      new URL(
        "../../../../packages/test-fixtures/system-workflows/dc20-baseline.snap",
        import.meta.url,
      ),
      "utf8",
    ),
  ) as { characters: Recorded[] }
).characters.filter((entry) => entry.character);

describe("DC20 on the shared rules engine", () => {
  const engine = openRules(rules);
  it.each(recorded.map((entry) => [entry.id, entry] as const))(
    "%s matches the baseline for facts, resources and static actions",
    (_id, entry) => {
      const { character } = entry;
      if (!character) throw new Error("Missing character.");
      const sheet = engine.evaluate({
        character,
        packages: [],
      }) as unknown as Evaluated;
      expect(sheet.facts).toEqual(entry.facts);
      expect(
        Object.fromEntries(
          sheet.resources.map(({ id, min, max, value }) => [
            id,
            { min, max, ...(value !== null && { value }) },
          ]),
        ),
      ).toEqual(
        Object.fromEntries(
          Object.entries(entry.resources ?? {}).map(([id, { min, max, value }]) => [
            id,
            { min, max, ...(value !== undefined && { value }) },
          ]),
        ),
      );
      const actions: Record<string, unknown> = Object.fromEntries<unknown>([
        ...sheet.checks.map(
          ({ id, modifier, rollLabel }) => [id, { modifier, rollLabel }] as const,
        ),
        // The record leaves out an action that is unavailable.
        ...sheet.updates
          .filter(({ available }) => available)
          .map(({ id, changes }) => [id, changes] as const),
      ]);
      const expected = Object.fromEntries(
        Object.entries(entry.actions ?? {}).map(([id, action]) => [
          id,
          action && "proposal" in action
            ? { modifier: action.proposal.modifier, rollLabel: action.proposal.request.label }
            : (action?.changes ?? null),
        ]),
      );
      expect(actions).toEqual(expected);
      // Each held weapon slot attacks a defense of 10 without advantage.
      const attacks = [0, 1].map((index) => {
        const proposal = engine.read<{ available: boolean }>(
          "weaponAttack",
          [{ item: character.state.loadout.held[index] ?? "", defense: 10, advantage: 0 }],
          { character },
        );
        return proposal.available
          ? [1, 4, 12, 20].map((die) =>
              engine.read("attackOutcome", [proposal, [die], []], {
                character,
              }),
            )
          : null;
      });
      expect(attacks).toEqual(entry.attacks);
    },
  );
});
