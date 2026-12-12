import { characterBuilderCatalog } from "./character-builder";
import {
  createLevelUpDraft,
  levelUpCharacter,
  levelUpEligibility,
  previewLevelUp,
} from "./character-level-up";
import type { FormField } from "./creation-form";
import { bindCreation } from "./creation-session";
import { dndCreationForm } from "./dnd-creation";
import type { SheetContent } from "./sheet-content";
import { button, type SrdContext } from "./srd-sheet-context";

function lockChoices(field: FormField, lockedIds: ReadonlySet<string>): FormField {
  if (field.type === "group")
    return { ...field, fields: field.fields.map((child) => lockChoices(child, lockedIds)) };
  if (field.type !== "choices") return field;
  return {
    ...field,
    options: field.options.map((option) =>
      lockedIds.has(option.id) && field.selected.includes(option.id)
        ? { ...option, unavailable: "Already granted" }
        : option,
    ),
  };
}

export function advancementContent(
  ctx: Pick<SrdContext, "character" | "rulesPackage" | "runtime">,
): Extract<SheetContent, { type: "commands" }> {
  const { character, rulesPackage, runtime } = ctx;
  const catalog = characterBuilderCatalog(rulesPackage);
  const eligibility = levelUpEligibility(character, catalog);
  const previousPrepared = character.loadout.preparedSpellIds.length;
  return {
    type: "commands",
    help: eligibility.reason ?? `Current level ${String(eligibility.currentLevel)}`,
    commands: [
      {
        ...button(
          "level-up",
          "Level up",
          () => {
            const initial = createLevelUpDraft(character, catalog);
            const selectedClass = catalog.classes[initial.classId];
            const featIndex = selectedClass.abilityScoreImprovementLevels.indexOf(initial.level);
            const changes = new Set(
              selectedClass.featureChoices
                .filter(
                  (choice) =>
                    choice.level === initial.level || choice.changeOn?.includes("level-up"),
                )
                .map(({ id }) => id),
            );
            const editable = new Set([
              ...changes,
              ...Object.keys(initial.ritualCasterChoices),
              "classSkillIds",
              "expertiseSkillIds",
              "mastery",
              "cantrips",
              "spellbook",
              "prepared-spells",
              ...(featIndex >= 0
                ? [`feat-${String(featIndex)}`, `feat-proficiencies-${String(featIndex)}`]
                : []),
            ]);
            const previousSkills = new Set(
              character.build.proficiencyChoices.skills.map(({ skillId }) => skillId),
            );
            const previousExpertise = new Set(
              character.build.proficiencyChoices.expertise.map(({ skillId }) => skillId),
            );
            const session = bindCreation(
              initial,
              (draft, update) => {
                const preview = previewLevelUp(character, draft, rulesPackage, {
                  id: character.id,
                  now: new Date(),
                });
                const model = dndCreationForm(draft, catalog, rulesPackage, preview, update);
                const feat = draft.advancementFeats[featIndex]?.featId;
                const selectedFields = model.steps
                  .flatMap((step) =>
                    step.fields.filter(
                      ({ id }) => editable.has(id) || (feat !== undefined && id === feat),
                    ),
                  )
                  .map<FormField>((field) => {
                    const earlierRitual = initial.ritualCasterChoices[field.id];
                    if (earlierRitual && field.type === "group") {
                      const spellChoices = field.fields.find(({ id }) => id === "rituals");
                      const slots =
                        spellChoices?.type === "choices"
                          ? Math.max(0, (spellChoices.max ?? 0) - earlierRitual.spellIds.length)
                          : 0;
                      return {
                        ...field,
                        help: [
                          ...(field.help ?? []),
                          slots === 0
                            ? "The chosen class list and its casting ability are fixed with this feat."
                            : `Earlier selections are locked; this level opens ${String(slots)} new selection${slots === 1 ? "" : "s"}.`,
                        ],
                        fields: field.fields.map((child) =>
                          child.type === "select"
                            ? { ...child, disabled: true }
                            : lockChoices(child, new Set(earlierRitual.spellIds)),
                        ),
                      };
                    }
                    if (field.id === "classSkillIds") return lockChoices(field, previousSkills);
                    if (field.id === "expertiseSkillIds")
                      return lockChoices(field, previousExpertise);
                    if (field.id === "mastery")
                      return lockChoices(
                        field,
                        new Set(character.loadout.selectedWeaponMasteryIds),
                      );
                    if (field.id === "spellbook")
                      return lockChoices(field, new Set(character.build.learnedSpellIds));
                    const changeable = selectedClass.featureChoices.find(
                      ({ id }) => id === field.id,
                    );
                    if (
                      changeable?.changeOn?.includes("level-up") &&
                      field.type === "group" &&
                      changeable.level < draft.level
                    ) {
                      const prior = initial.featureChoiceSelections[field.id] ?? [];
                      const replacements = changeable.replacementMaximum ?? 1;
                      return {
                        ...field,
                        label: field.label.replace(/^Choose /, ""),
                        fields: field.fields.map((child) => {
                          if (child.type !== "choices") return child;
                          const removed = prior.filter((id) => !child.selected.includes(id)).length;
                          return removed >= replacements
                            ? lockChoices(child, new Set(prior))
                            : child;
                        }),
                      };
                    }
                    if (field.id === "prepared-spells" && field.type === "choices") {
                      const growth = Math.max(
                        0,
                        (field.max ?? previousPrepared) - previousPrepared,
                      );
                      return {
                        ...field,
                        layout: "cards",
                        help: [
                          ...(growth
                            ? [
                                `${String(field.selected.length - previousPrepared)} / ${String(growth)} new`,
                              ]
                            : []),
                          ...(field.help ?? []),
                        ],
                      };
                    }
                    return field;
                  });
                const review = model.steps.find(({ id }) => id === "review");
                return {
                  ...model,
                  title: "Level up character",
                  closeLabel: "Close level-up dialog",
                  submitLabel: `Apply level ${String(draft.level)}`,
                  continueLabel: "Review level up",
                  steps: [
                    { id: "choices", label: "Choices", fields: selectedFields },
                    ...(review ? [review] : []),
                  ],
                };
              },
              (draft) =>
                levelUpCharacter(character, draft, rulesPackage, {
                  id: character.id,
                  now: new Date(),
                }),
            );
            runtime.openForm(session);
          },
          !eligibility.eligible,
        ),
        title: eligibility.reason,
      },
    ],
  };
}
