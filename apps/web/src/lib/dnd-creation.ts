import { featureChoiceEnabled, type StartingEquipmentItem } from "@dnd/content-schema";
import type { LoadedRulesPackage } from "@dnd/rules-api";
import presentation from "../../../../packages/content-srd-5.2.1/presentation.json";
import navigation from "../../../../packages/content-srd-5.2.1/creation-navigation.json";
import { featIncreases, featSelectionKey } from "./advancement-feats";
import {
  activeSpeciesChoices,
  advancementOptions,
  advancementSkillCandidates,
  builderClassIds,
  builderOriginChoiceDefinitions,
  classSkillCount,
  defaultBuilderDraft,
  expertiseCount,
  expertiseSelectionSources,
  expertiseSkillCandidates,
  featureChoiceCount,
  featureChoiceOptionsForLevel,
  featureFeatOptionAlreadySelected,
  featureSpellbookChoices,
  magicInitiateFeatIds,
  masteryCount,
  reconcileMagicInitiateChoices,
  ritualCasterBounds,
  ritualCasterFeatIds,
  ritualCasterInitialCandidates,
  skillIds,
  spellSelectionCounts,
  updateAdvancementFeatSelection,
  updateBuilderBackground,
  updateBuilderFeatureChoice,
  updateBuilderLevel,
  updateBuilderSpecies,
  updateBuilderSpeciesChoice,
  updateMagicInitiateSelection,
  updateRitualCasterSelection,
  type BuilderCatalog,
  type BuilderChoiceOption,
  type BuilderPreview,
  type CharacterBuilderDraft,
  type FeatBuilderCatalog,
  type MagicInitiateSelection,
} from "./character-builder";
import type { ChoiceField, CreationFormModel, FormField, FormOption } from "./creation-form";
import { abilities, numericFact, shortEntityName, signed, titleCase } from "./presentation";
import {
  advancementToolCandidates,
  reconcileToolProficiencies,
  sourceToolCandidates,
  toolSources,
} from "./tool-proficiencies";

type UpdateDraft = (change: (draft: CharacterBuilderDraft) => CharacterBuilderDraft) => void;

function originOption({ id, label, description, disabledReason }: BuilderChoiceOption): FormOption {
  return { id, label, detail: description, unavailable: disabledReason };
}

function namedOption({ id, name }: { id: string; name: string }): FormOption {
  return { id, label: name };
}

function skillName(id: string): string {
  return titleCase(id.replace("srd521.skill.", ""));
}

function proficiencyOptions(
  skills: string[],
  tools: string[],
  catalog: BuilderCatalog,
): FormOption[] {
  return [
    ...skills.map((id) => ({ id, label: skillName(id) })),
    ...tools.map((id) => ({ id, label: `Tool: ${catalog.tools[id]?.name ?? id}` })),
  ];
}

function splitProficiencies(ids: string[], catalog: BuilderCatalog) {
  return {
    skillIds: ids.filter((id) => catalog.tools[id] === undefined),
    toolIds: ids.filter((id) => catalog.tools[id] !== undefined),
  };
}

function provenance(feat: FeatBuilderCatalog | undefined): string[] {
  const source = feat?.editionReference;
  return source
    ? [`Out-of-SRD edition reference: ${source.edition} ${source.book}. ${source.referenceUrl}`]
    : [];
}

function magicInitiateFields(
  featId: string,
  draft: CharacterBuilderDraft,
  catalog: BuilderCatalog,
  update: UpdateDraft,
): FormField[] {
  const feat = catalog.feats[featId];
  const definition = feat?.magicInitiate;
  const selection = draft.magicInitiateChoices[featId];
  if (!feat || !definition || !selection) return [];
  function change(selection: Partial<MagicInitiateSelection>) {
    update((current) => updateMagicInitiateSelection(current, catalog, featId, selection));
  }
  return [
    {
      id: featId,
      type: "group",
      label: `${feat.name} spell choices`,
      appearance: "fieldset",
      className: "builder-subsection",
      help: ["One free cast per Long Rest."],
      fields: [
        {
          id: "ability",
          type: "select",
          label: "Spellcasting ability",
          value: selection.ability,
          options: definition.abilityIds.map((id) => ({ id, label: titleCase(id) })),
          change: (id) => {
            const ability = definition.abilityIds.find((candidate) => candidate === id);
            if (ability) change({ ability });
          },
        },
        {
          id: "cantrips",
          type: "choices",
          label: "Cantrips",
          showLabel: true,
          selected: selection.cantripIds,
          max: definition.cantripMaximum,
          options: definition.cantrips.map(namedOption),
          change: (cantripIds) => {
            change({ cantripIds });
          },
        },
        {
          id: "spell",
          type: "select",
          label: "Level 1 spell",
          value: selection.levelOneSpellId,
          options: definition.levelOneSpells.map(namedOption),
          change: (levelOneSpellId) => {
            change({ levelOneSpellId });
          },
        },
      ],
    },
  ];
}

function advancementFields(
  draft: CharacterBuilderDraft,
  catalog: BuilderCatalog,
  update: UpdateDraft,
): FormField[] {
  const selectedClass = catalog.classes[draft.classId];
  const feats = draft.advancementFeats.flatMap((selected, index): FormField[] => {
    const feat = catalog.feats[selected.featId];
    const choices = advancementOptions(draft, catalog, index);
    const value = featSelectionKey(selected);
    const fields: FormField[] = [
      {
        id: `feat-${String(index)}`,
        type: "select",
        value,
        label: `Level ${String(selectedClass.abilityScoreImprovementLevels[index])} Feat`,
        help: [...provenance(feat), ...(feat?.advancement?.combatGuidance ?? [])],
        options: [
          ...(choices.some((option) => option.value === value)
            ? []
            : [{ id: value, label: "Choose a legal feat and ability increase" }]),
          ...choices.map(({ value, label }) => ({ id: value, label })),
        ],
        change: (id) => {
          const option = choices.find(({ value }) => value === id);
          if (option)
            update((current) =>
              updateAdvancementFeatSelection(
                current,
                catalog,
                index,
                structuredClone(option.selection),
              ),
            );
        },
      },
    ];
    if (feat && feat.skillMaximum > 0) {
      fields.push({
        id: `feat-proficiencies-${String(index)}`,
        type: "choices",
        showLabel: true,
        label: `${feat.name} proficiency choices`,
        className: "builder-subsection",
        max: feat.skillMaximum,
        replaceAtLimit: feat.skillMaximum === 1,
        selected: [...(selected.skillIds ?? []), ...(selected.toolIds ?? [])],
        options: proficiencyOptions(
          advancementSkillCandidates(draft, catalog, index),
          advancementToolCandidates(draft, catalog, index),
          catalog,
        ),
        change: (ids) => {
          update((current) =>
            updateAdvancementFeatSelection(current, catalog, index, {
              ...selected,
              ...splitProficiencies(ids, catalog),
            }),
          );
        },
      });
    }
    if (
      feat?.magicInitiate &&
      feat.id !== draft.originFeatId &&
      feat.id !== catalog.backgrounds[draft.backgroundId]?.featId
    ) {
      fields.push(...magicInitiateFields(feat.id, draft, catalog, update));
    }
    return fields;
  });

  const rituals = ritualCasterFeatIds(draft, catalog).flatMap((featId): FormField[] => {
    const feat = catalog.feats[featId];
    const definition = feat?.ritualCaster;
    const selection = draft.ritualCasterChoices[featId];
    if (!feat || !definition || !selection) return [];
    const bounds = ritualCasterBounds(definition, draft, catalog, featId);
    const is2014 = definition.edition === "2014";
    const fields: FormField[] = [];
    if (is2014) {
      fields.push({
        id: "class-list",
        type: "select",
        label: "Spell list class",
        value: selection.listClassId,
        options: definition.classListOptions.map(namedOption),
        change: (listClassId) => {
          update((current) =>
            updateRitualCasterSelection(current, catalog, featId, { listClassId }),
          );
        },
      });
    }
    fields.push({
      id: "rituals",
      type: "choices",
      label: "Level 1 ritual spells",
      showLabel: true,
      selected: selection.spellIds,
      max: bounds.maximum,
      options: ritualCasterInitialCandidates(draft, catalog, featId).map(namedOption),
      change: (spellIds) => {
        update((current) => updateRitualCasterSelection(current, catalog, featId, { spellIds }));
      },
    });
    return [
      {
        id: featId,
        type: "group",
        label: feat.name,
        appearance: "fieldset",
        className: "builder-subsection",
        help: [
          is2014
            ? "Level 1 spells from the chosen class list · exactly two"
            : `Level 1 Ritual-tagged spells · select ${String(bounds.minimum)}–${String(bounds.maximum)} (Proficiency Bonus ${String(bounds.maximum)})`,
          ...provenance(feat),
        ],
        fields,
      },
    ];
  });
  return [...feats, ...rituals];
}

export function dndCreationForm(
  draft: CharacterBuilderDraft,
  catalog: BuilderCatalog,
  rulesPackage: LoadedRulesPackage,
  preview: BuilderPreview,
  update: UpdateDraft,
): CreationFormModel {
  const selectedClass = catalog.classes[draft.classId];
  const species = catalog.species[draft.speciesId];
  const background = catalog.backgrounds[draft.backgroundId];
  if (!species || !background) throw new Error("The selected builder origin is unavailable.");

  const spellcasting = selectedClass.spellcasting;
  const origin = builderOriginChoiceDefinitions(draft, catalog);
  const activeFeatures = selectedClass.featureChoices.filter(
    (choice) =>
      choice.level <= draft.level && featureChoiceEnabled(choice, draft.featureChoiceSelections),
  );
  const featureSpells = new Set(featureSpellbookChoices(draft, catalog));
  const originFeat = catalog.feats[draft.originFeatId];

  function patch(values: Partial<CharacterBuilderDraft>) {
    update((current) => ({ ...current, ...values }));
  }

  const identity: FormField[] = [
    {
      id: "name",
      type: "text",
      label: "Character name",
      value: draft.name,
      maxLength: 80,
      required: true,
      change: (name) => {
        patch({ name });
      },
    },
    {
      id: "class",
      type: "choices",
      layout: "cards",
      label: "Choose a starting class",
      showLabel: true,
      badge: "Starting class",
      selected: [draft.classId],
      single: true,
      options: builderClassIds.map((id) => ({
        id,
        label: catalog.classes[id].name,
        detail: catalog.classes[id].description,
      })),
      change: (_, id) => {
        const classId = builderClassIds.find((candidate) => candidate === id);
        if (classId)
          update((current) => defaultBuilderDraft(classId, catalog, current.level, current.name));
      },
    },
  ];

  const applyOrigin: Partial<Record<(typeof origin)[number]["selection"], (id: string) => void>> = {
    speciesId: (id) => {
      update((current) => updateBuilderSpecies(current, catalog, id));
    },
    backgroundId: (id) => {
      update((current) => updateBuilderBackground(current, catalog, id));
    },
    originFeatId: (id) => {
      const feat = catalog.feats[id];
      if (!feat) return;
      const unavailable = new Set([
        ...background.skillIds,
        ...draft.classSkillIds,
        ...draft.speciesSkillIds,
      ]);
      const candidates = skillIds
        .map((skill) => `srd521.skill.${skill}`)
        .filter((id) => !unavailable.has(id));
      update((current) =>
        reconcileMagicInitiateChoices(
          reconcileToolProficiencies(
            {
              ...current,
              originFeatId: feat.id,
              originFeatSkillIds: candidates.slice(0, feat.skillMaximum),
            },
            catalog,
          ),
          catalog,
        ),
      );
    },
  };
  const originBadges = {
    speciesId: "Species",
    backgroundId: "Background",
    originFeatId: "Origin feat",
  };
  for (const key of ["speciesId", "backgroundId", "originFeatId"] as const) {
    const choice = origin.find(({ selection }) => selection === key);
    const apply = applyOrigin[key];
    if (!choice || !apply || (key === "originFeatId" && species.originFeatMaximum === 0)) continue;
    identity.push({
      id: choice.id,
      type: "choices",
      label: choice.prompt,
      showLabel: true,
      layout: "cards",
      badge: originBadges[key],
      single: true,
      selected: [draft[key]],
      options: choice.options.map(originOption),
      change: (_, id) => {
        apply(id);
      },
    });
  }
  const size = origin.find(({ selection }) => selection === "speciesSize");
  if (size) {
    identity.push({
      id: size.id,
      type: "select",
      label: size.prompt,
      value: draft.speciesSize,
      options: size.options.map(originOption),
      help: [`Walking speed ${String(species.walkingSpeed)} feet.`],
      change: (id) => {
        const speciesSize = species.sizeOptions.find((candidate) => candidate === id);
        if (speciesSize) patch({ speciesSize });
      },
    });
  }
  for (const choice of activeSpeciesChoices(species, draft.speciesChoiceSelections)) {
    identity.push({
      id: choice.id,
      type: "select",
      label: choice.prompt,
      value: draft.speciesChoiceSelections[choice.id]?.[0] ?? "",
      options: choice.options.map(originOption),
      help: [
        choice.changeOn.includes("long-rest")
          ? "This choice can be replaced after a Long Rest."
          : "This choice is preserved when you level up.",
      ],
      change: (id) => {
        update((current) => updateBuilderSpeciesChoice(current, catalog, choice.id, [id]));
      },
    });
  }
  for (const id of magicInitiateFeatIds(draft, catalog)) {
    if (id === draft.originFeatId || id === background.featId) {
      identity.push(...magicInitiateFields(id, draft, catalog, update));
    }
  }
  identity.push({
    id: "level",
    type: "select",
    label: "Starting level",
    value: String(draft.level),
    options: Array.from(
      {
        length:
          selectedClass.builder.supportedLevelMaximum -
          selectedClass.builder.supportedLevelMinimum +
          1,
      },
      (_, index) => {
        const level = selectedClass.builder.supportedLevelMinimum + index;
        const subclass =
          selectedClass.subclassLevel !== undefined && level >= selectedClass.subclassLevel
            ? selectedClass.subclassName
            : undefined;
        return { id: String(level), label: `Level ${String(level)}`, detail: subclass };
      },
    ),
    change: (id) => {
      update((current) => updateBuilderLevel(current, catalog, Number(id)));
    },
  });
  for (const choice of activeFeatures) {
    const name = shortEntityName(choice.id);
    const selected = draft.featureChoiceSelections[choice.id] ?? [];
    const max = featureChoiceCount(choice, draft.level);
    identity.push({
      id: choice.id,
      type: "group",
      label: `Choose ${name}`,
      className: "skill-choice-section",
      fields: [
        {
          id: "selection",
          type: "choices",
          label: name,
          badge: name,
          layout: "cards",
          single: max === 1,
          max,
          selected,
          searchable: choice.spellSelection !== undefined,
          help:
            choice.spellSelection === undefined
              ? undefined
              : [
                  choice.spellSelection.alwaysPrepared
                    ? "Always prepared and separate from your normal spell selections."
                    : "Added to your spellbook. Prepare these spells normally.",
                ],
          options: featureChoiceOptionsForLevel(choice, draft.level).map((option) => {
            const prerequisite = option.prerequisiteOptionIds.find((id) => !selected.includes(id));
            const alreadyGranted =
              featureFeatOptionAlreadySelected(draft, catalog, choice.id, option.id) ||
              (!selected.includes(option.id) &&
                choice.spellSelection?.spellbookAddition === true &&
                featureSpells.has(option.id));
            let unavailable;
            if (alreadyGranted) unavailable = "Already selected for another feature grant";
            else if (option.minimumClassLevel > draft.level)
              unavailable = `Requires level ${String(option.minimumClassLevel)}`;
            else if (prerequisite)
              unavailable = `Requires ${choice.options.find(({ id }) => id === prerequisite)?.name ?? shortEntityName(prerequisite)}`;
            return { ...namedOption(option), detail: option.description, unavailable };
          }),
          change: (_, id) => {
            update((current) => updateBuilderFeatureChoice(current, catalog, choice.id, id));
          },
        },
      ],
    });
  }

  const abilityFields: FormField[] = [];
  const allocation = origin.find(
    ({ selection }) => selection === "backgroundAbilityScoreIncreases",
  );
  if (allocation) {
    abilityFields.push({
      id: allocation.id,
      type: "choices",
      label: allocation.prompt,
      showLabel: true,
      single: true,
      help: [`Choose the ability increases granted by your ${background.name} background.`],
      selected: allocation.options
        .filter(({ abilityIncreases }) =>
          abilities.every(
            (ability) =>
              (abilityIncreases?.[ability] ?? 0) ===
              (draft.backgroundAbilityScoreIncreases[ability] ?? 0),
          ),
        )
        .map(({ id }) => id),
      options: allocation.options.map(originOption),
      change: (_, id) => {
        const option = allocation.options.find((candidate) => candidate.id === id);
        if (option?.abilityIncreases)
          patch({ backgroundAbilityScoreIncreases: { ...option.abilityIncreases } });
      },
    });
  }
  const featBonuses = featIncreases(draft.advancementFeats);
  abilityFields.push(
    {
      id: "ability-scores",
      type: "group",
      label: "Base ability scores",
      appearance: "fieldset",
      layout: "grid",
      fields: abilities.map((ability) => {
        const final =
          draft.abilityScores[ability] +
          (draft.backgroundAbilityScoreIncreases[ability] ?? 0) +
          (featBonuses[ability] ?? 0);
        return {
          id: ability,
          type: "integer",
          appearance: "card",
          label: titleCase(ability),
          value: draft.abilityScores[ability],
          min: 3,
          max: 18,
          help: [
            Number.isFinite(final)
              ? `Final ${String(final)} · ${signed(Math.floor((final - 10) / 2))}`
              : "Enter a base score from 3 to 18.",
          ],
          change: (score) => {
            update((current) => ({
              ...current,
              abilityScores: { ...current.abilityScores, [ability]: score },
            }));
          },
        };
      }),
    },
    ...advancementFields(draft, catalog, update),
  );

  const allSelectedSkills = new Set([
    ...background.skillIds,
    ...draft.classSkillIds,
    ...draft.speciesSkillIds,
    ...draft.originFeatSkillIds,
    ...draft.advancementFeats.flatMap((selection) => selection.skillIds ?? []),
  ]);
  const skillField = (
    key: "classSkillIds" | "speciesSkillIds" | "expertiseSkillIds",
    label: string,
    max: number,
    ids: string[],
  ): FormField => ({
    id: key,
    type: "group",
    label,
    className: "skill-choice-section",
    fields: [
      {
        id: "skills",
        type: "choices",
        layout: "rows",
        label,
        max,
        selected: draft[key],
        options: ids.map((id) => ({
          id,
          label: skillName(id),
          unavailable:
            key !== "expertiseSkillIds" && allSelectedSkills.has(id) && !draft[key].includes(id)
              ? "Already proficient"
              : undefined,
        })),
        change: (next) => {
          patch({ [key]: next });
        },
      },
    ],
  });
  const requiredClassSkills = classSkillCount(draft, catalog);
  const requiredExpertise = expertiseCount(draft, catalog);
  const proficiencies: FormField[] = [
    {
      id: "background-skills",
      type: "group",
      label: background.name,
      help: [`Background skills: ${background.skillIds.map(skillName).join(", ")}`],
      fields: [],
    },
    skillField(
      "classSkillIds",
      `Choose ${String(requiredClassSkills)} class skill${requiredClassSkills === 1 ? "" : "s"}`,
      requiredClassSkills,
      selectedClass.skillIds,
    ),
  ];
  if (requiredExpertise > 0) {
    proficiencies.push(
      skillField(
        "expertiseSkillIds",
        `Choose ${String(requiredExpertise)} Expertise skill${requiredExpertise === 1 ? "" : "s"}`,
        requiredExpertise,
        expertiseSkillCandidates(draft, catalog),
      ),
    );
  }
  if (species.skillMaximum > 0) {
    proficiencies.push(
      skillField(
        "speciesSkillIds",
        `Choose ${String(species.skillMaximum)} ${species.name} skill${species.skillMaximum === 1 ? "" : "s"}`,
        species.skillMaximum,
        species.skillIds,
      ),
    );
  }
  for (const source of toolSources(draft, catalog)) {
    if (source.sourceId === draft.originFeatId) continue;
    proficiencies.push({
      id: source.sourceId,
      type: "choices",
      label: `${shortEntityName(source.sourceId)} tool choices`,
      className: "builder-subsection",
      showLabel: true,
      max: source.maximum,
      replaceAtLimit: source.maximum === 1,
      selected: draft.toolProficiencySelections?.[source.sourceId] ?? [],
      options: proficiencyOptions(
        [],
        sourceToolCandidates(draft, catalog, source.sourceId),
        catalog,
      ),
      change: (tools) => {
        update((current) => ({
          ...current,
          toolProficiencySelections: {
            ...current.toolProficiencySelections,
            [source.sourceId]: tools,
          },
        }));
      },
    });
  }
  if (originFeat && originFeat.skillMaximum > 0) {
    const chosenTools = draft.toolProficiencySelections?.[originFeat.id] ?? [];
    proficiencies.push({
      id: originFeat.id,
      type: "choices",
      label: `${originFeat.name} origin proficiency choices`,
      showLabel: true,
      className: "builder-subsection",
      max: originFeat.skillMaximum,
      replaceAtLimit: originFeat.skillMaximum === 1,
      selected: [...draft.originFeatSkillIds, ...chosenTools],
      options: proficiencyOptions(
        skillIds
          .map((skill) => `srd521.skill.${skill}`)
          .filter((id) => !allSelectedSkills.has(id) || draft.originFeatSkillIds.includes(id)),
        originFeat.allowsTools ? sourceToolCandidates(draft, catalog, originFeat.id) : [],
        catalog,
      ),
      change: (ids) => {
        const { skillIds, toolIds } = splitProficiencies(ids, catalog);
        update((current) => ({
          ...current,
          originFeatSkillIds: skillIds,
          toolProficiencySelections: {
            ...current.toolProficiencySelections,
            [originFeat.id]: toolIds,
          },
        }));
      },
    });
  }

  const equipmentNames = new Map(
    rulesPackage.entities
      .filter((entity) => entity.kind.startsWith("equipment-"))
      .map((entity) => [entity.id, entity.name.en ?? Object.values(entity.name)[0]]),
  );
  function equipmentItem(item: StartingEquipmentItem) {
    const name =
      item.kind === "text"
        ? item.name
        : (item.label ?? equipmentNames.get(item.entityId) ?? shortEntityName(item.entityId));
    return item.quantity === 1 ? name : `${String(item.quantity)} ${name}`;
  }

  const equipmentOptions = selectedClass.startingEquipment.options.map((option) => ({
    id: option.id,
    label: option.label,
    detail: [...option.items.map(equipmentItem), `${String(option.currencyGp)} GP`].join(", "),
  }));
  const equipment: FormField[] = [
    {
      id: "starting-equipment",
      type: "choices",
      label: "Starting equipment",
      showLabel: true,
      single: true,
      layout: "cards",
      badge: "Starting equipment",
      options: equipmentOptions,
      selected: [draft.startingEquipmentOptionId],
      change: (_, startingEquipmentOptionId) => {
        patch({ startingEquipmentOptionId });
      },
    },
  ];
  const masteries = masteryCount(draft, catalog);
  if (!spellcasting && masteries > 0) {
    equipment.push({
      id: "mastery",
      type: "choices",
      label: "Weapon Mastery",
      showLabel: true,
      max: masteries,
      selected: draft.weaponMasteryIds,
      options: selectedClass.weaponMasteryIds.map((id) => ({
        id,
        label: catalog.weaponNames[id] ?? shortEntityName(id),
      })),
      change: (weaponMasteryIds) => {
        patch({ weaponMasteryIds });
      },
    });
  }
  const counts = spellSelectionCounts(draft, catalog);
  if (spellcasting && counts) {
    const isSpellbook = spellcasting.preparation === "spellbook";
    const cantrips = spellcasting.spells.filter((spell) => spell.level === 0);
    const leveled = spellcasting.spells.filter(
      (spell) => spell.level > 0 && spell.level <= counts.maximumSpellLevel,
    );
    const spellField = (
      id: string,
      label: string,
      spells: typeof cantrips,
      max: number,
    ): ChoiceField => {
      const ids = new Set(spells.map((spell) => spell.id));
      return {
        id,
        type: "choices",
        label,
        showLabel: true,
        max,
        selected: draft.learnedSpellIds.filter((id) => ids.has(id)),
        options: spells.map((spell) => ({
          ...namedOption(spell),
          detail: `${spell.level === 0 ? "Cantrip" : `Level ${String(spell.level)}`} · ${titleCase(spell.school)}`,
          unavailable: featureSpells.has(spell.id) ? "Feature spellbook addition" : undefined,
        })),
        change: (selected) => {
          update((current) => {
            const learnedSpellIds = [
              ...current.learnedSpellIds.filter((id) => !ids.has(id)),
              ...selected,
            ];
            return {
              ...current,
              learnedSpellIds,
              preparedSpellIds: current.preparedSpellIds.filter((id) =>
                learnedSpellIds.includes(id),
              ),
            };
          });
        },
      };
    };
    equipment.push(spellField("cantrips", "Cantrips", cantrips, counts.cantrips));
    if (isSpellbook)
      equipment.push(spellField("spellbook", "Spellbook", leveled, counts.learnedLeveledSpells));
    equipment.push({
      id: "prepared-spells",
      type: "choices",
      label: "Prepared spells",
      showLabel: true,
      max: counts.preparedSpells,
      selected: draft.preparedSpellIds,
      className: "prepared-choice-section",
      help:
        counts.maximumExpandedSelections > 0
          ? [`Choose at most ${String(counts.maximumExpandedSelections)} off-list preparations.`]
          : undefined,
      options: leveled
        .filter(
          ({ id }) =>
            counts.eligiblePreparedSpellIds.includes(id) &&
            !counts.alwaysPreparedSpellIds.includes(id) &&
            (!isSpellbook || draft.learnedSpellIds.includes(id)),
        )
        .map((spell) => ({ ...namedOption(spell), detail: `Level ${String(spell.level)}` })),
      change: (preparedSpellIds) => {
        patch({ preparedSpellIds });
      },
    });
  }

  const chosenEquipment = equipmentOptions.find(({ id }) => id === draft.startingEquipmentOptionId);
  const nameList = (ids: string[], names: Readonly<Record<string, string | undefined>> = {}) =>
    ids.map((id) => names[id] ?? shortEntityName(id)).join(", ") || "None";
  const evaluation = preview.evaluation;
  const review: FormField[] = [
    {
      id: "review",
      type: "summary",
      label: draft.name.trim() || `Unnamed ${selectedClass.name}`,
      entries: [
        {
          label: "Class",
          value: [
            `Level ${String(draft.level)} ${selectedClass.name}`,
            selectedClass.subclassLevel !== undefined && draft.level >= selectedClass.subclassLevel
              ? selectedClass.subclassName
              : undefined,
          ]
            .filter(Boolean)
            .join(" · "),
        },
        {
          label: "Origin",
          value: `${species.name} (${titleCase(draft.speciesSize)}) · ${background.name}`,
        },
        ...(evaluation
          ? [
              { label: "Hit Points", value: String(numericFact(evaluation, "hitPoints.maximum")) },
              { label: "Armor Class", value: String(numericFact(evaluation, "armorClass")) },
              { label: "Speed", value: `${String(numericFact(evaluation, "speed.walking"))} ft.` },
              {
                label: "Proficiency bonus",
                value: signed(numericFact(evaluation, "proficiencyBonus")),
              },
            ]
          : []),
        {
          label: "Abilities",
          value: abilities
            .map((ability) => {
              const score = evaluation?.facts[`ability.${ability}.score`];
              return `${titleCase(ability)} ${String(typeof score === "number" ? score : draft.abilityScores[ability])}`;
            })
            .join(" · "),
        },
        { label: "Skills", value: [...allSelectedSkills].map(skillName).sort().join(", ") },
        ...(requiredExpertise > 0
          ? [
              {
                label: `Expertise (${[...new Set(expertiseSelectionSources(draft, catalog))].map(shortEntityName).join(" / ")})`,
                value: draft.expertiseSkillIds.map(skillName).join(", "),
              },
            ]
          : []),
        ...activeFeatures.map((choice) => ({
          label: shortEntityName(choice.id),
          value: nameList(
            draft.featureChoiceSelections[choice.id] ?? [],
            Object.fromEntries(choice.options.map(({ id, name }) => [id, name])),
          ),
        })),
        ...(chosenEquipment
          ? [{ label: chosenEquipment.label, value: chosenEquipment.detail }]
          : []),
        ...(masteries > 0
          ? [
              {
                label: "Weapon Masteries",
                value: nameList(draft.weaponMasteryIds, catalog.weaponNames),
              },
            ]
          : []),
        ...(spellcasting
          ? [
              {
                label: "Prepared spells",
                value: nameList(
                  draft.preparedSpellIds,
                  Object.fromEntries(spellcasting.spells.map(({ id, name }) => [id, name])),
                ),
              },
            ]
          : []),
      ],
    },
  ];

  const fields: Record<string, FormField[]> = {
    identity,
    abilities: abilityFields,
    proficiencies,
    equipment,
    review,
  };
  return {
    ...presentation.creation,
    steps: navigation.map(({ id, label }) => ({
      id,
      label: id === "equipment" && !spellcasting ? "Equipment" : label,
      fields: fields[id] ?? [],
    })),
    issues: preview.issues,
  };
}
