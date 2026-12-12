import type { CharacterEvaluation } from "@dnd/rules-api";
import { overviewChecks, toolChecks } from "../../../../packages/content-srd-5.2.1/sheet-layout";
import { d20RerollRequest, type D20RollRequest } from "./dice-roll";
import { abilities, numericFact, signed, titleCase } from "./presentation";
import type { SheetCheck, SheetCheckPanel } from "./sheet-checks";

export function describeSrdChecks(
  evaluation: CharacterEvaluation,
  {
    roll,
    inspect,
    missingTraining,
    editTraining,
    minimums,
    toggleMinimums,
  }: {
    roll: (request: D20RollRequest) => void;
    inspect: (id: string) => void;
    missingTraining: boolean;
    editTraining: () => void;
    minimums: boolean;
    toggleMinimums: () => void;
  },
): SheetCheckPanel[] {
  const tests = evaluation.d20Tests;
  const sources: Record<(typeof overviewChecks)[number]["source"], () => SheetCheck[]> = {
    abilities: () =>
      abilities.map((ability) => {
        const id = `abilityCheck.${ability}`;
        const traceId = `ability.${ability}.modifier`;
        const modifier = numericFact(evaluation, traceId);
        const check = tests[id];
        const save = tests[`savingThrow.${ability}`];
        const score = numericFact(evaluation, `ability.${ability}.score`);
        const marker = save?.proficiency.level === "none" ? "" : "● ";
        return {
          id,
          label: ability.slice(0, 3).toUpperCase(),
          modifier,
          detail: `${String(score)} score · ${marker}${signed(save?.modifier ?? modifier)} save`,
          roll: () => {
            roll({
              label: `${titleCase(ability)} check`,
              testId: id,
              modifier,
              mode: check?.rollMode ?? "normal",
              ...d20RerollRequest(check),
            });
          },
          inspect: () => {
            inspect(traceId);
          },
        };
      }),
    saves: () =>
      abilities.flatMap((ability) => {
        const save = tests[`savingThrow.${ability}`];
        if (!save) return [];
        return [
          {
            id: save.id,
            label: titleCase(ability),
            marker: save.proficiency.level,
            modifier: save.modifier,
            roll: () => {
              roll({
                label: `${titleCase(ability)} saving throw`,
                testId: save.id,
                modifier: save.modifier,
                mode: save.rollMode,
                ...d20RerollRequest(save),
              });
            },
            inspect: () => {
              inspect(save.traceId);
            },
          },
        ];
      }),
    skills: () =>
      Object.values(tests)
        .filter((test) => test.id.startsWith("skill.") || test.id.startsWith("tool."))
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((skill) => {
          const label = skill.name ?? titleCase(skill.id.replace("skill.", ""));
          const minimum = skill.dieMinimum;
          return {
            id: skill.id,
            label: minimum
              ? `${label} · ${minimum.sourceName}: d20 minimum ${String(minimum.value)}`
              : label,
            marker: skill.proficiency.level,
            detail: skill.ability.slice(0, 3).toUpperCase(),
            modifier: skill.modifier,
            roll: () => {
              roll({
                label,
                testId: skill.id,
                modifier: skill.modifier,
                mode: skill.rollMode,
                ...d20RerollRequest(skill),
              });
            },
            inspect: () => {
              inspect(skill.traceId);
            },
          };
        }),
  };
  const hasMinimums = Object.values(tests).some((test) => test.dieMinimum !== undefined);
  return overviewChecks.map(({ source, ...panel }) => ({
    ...panel,
    entries: sources[source](),
    ...(source === "skills"
      ? {
          responsive: true,
          help: [toolChecks.help, ...(missingTraining ? [toolChecks.missing] : [])],
          controls: [
            ...(hasMinimums
              ? [
                  {
                    id: "minimums",
                    label: `${toolChecks.optionalMinimums}: ${minimums ? "On" : "Off"}`,
                    pressed: minimums,
                    activate: toggleMinimums,
                  },
                ]
              : []),
            ...(missingTraining
              ? [{ id: "training", label: toolChecks.edit, activate: editTraining }]
              : []),
          ],
        }
      : {}),
  }));
}
