import type { LoadedRulesPackage } from "@dnd/rules-api";
import navigation from "../../../../packages/content-dc20-0.10/creation-navigation.json";
import {
  buildCharacter,
  characterBuilderCatalog,
  defaultBuilderDraft,
  fighterId,
  previewBuilderCharacter,
} from "./character-builder";
import { bindCreation, type CreationSession } from "./creation-session";
import { dc20CreationPackage, makeDc20Character } from "./dc20.mjs";
import { dc20SpellWorkflow, makeCurrentDc20Character } from "./dc20-build.mjs";
import {
  dc20EquipmentKit,
  makeEquippedDc20Character,
  withDc20Equipment,
} from "./dc20-equipment.mjs";
import {
  dc20OrderIssues,
  emptyDc20Order,
  makeOrderedDc20Character,
  supportsDc20Order,
  tidyDc20Order,
  withDc20Order,
} from "./dc20-order.mjs";
import { describeCreation } from "./declared-creation";
import { dndCreationForm } from "./dnd-creation";
import type { Dc20Character, GameSystemId } from "./stored-character";
import { systemPresentation } from "./system-presentation";

function startSrdCreation(rulesPackage: LoadedRulesPackage) {
  const catalog = characterBuilderCatalog(rulesPackage);
  const previewOptions = {
    id: "builder-preview-character",
    now: new Date("2026-08-02T00:00:00.000Z"),
  };
  return bindCreation(
    defaultBuilderDraft(fighterId, catalog),
    (draft, update) =>
      dndCreationForm(
        draft,
        catalog,
        rulesPackage,
        previewBuilderCharacter(draft, rulesPackage, previewOptions),
        update,
      ),
    (draft) =>
      buildCharacter(draft, rulesPackage, {
        id: `character-${crypto.randomUUID()}`,
        now: new Date(),
      }),
  );
}

export function openDefinitionCreation(
  initial?: Dc20Character,
  {
    spells: allowSpellLoadout = true,
    equipment: allowEquipment = true,
    setupEquipment = false,
    order: allowOrder = true,
    setupOrder = false,
  } = {},
): CreationSession {
  const base = dc20CreationPackage.creation;
  function withStartingKit(build: Record<string, unknown>) {
    if (
      !allowEquipment ||
      (initial &&
        build.className === initial.build.className &&
        !initial.build.equipment &&
        !setupEquipment)
    )
      return build;
    const kit = dc20EquipmentKit(build);
    return kit ? { ...build, equipment: build.equipment ?? kit.defaults } : build;
  }
  function keepLegacyChoices(build: Record<string, unknown>) {
    return (
      initial !== undefined &&
      initial.build.className === build.className &&
      initial.build.spells === undefined &&
      (build.spells === undefined || (Array.isArray(build.spells) && build.spells.length === 0))
    );
  }
  function prepareBuild(values: Record<string, unknown>) {
    const build = withStartingKit(values);
    if (
      !allowOrder ||
      !supportsDc20Order(build) ||
      (initial?.build.className === build.className && !initial?.build.order && !setupOrder)
    )
      return build;
    return { ...build, order: tidyDc20Order(build) ?? emptyDc20Order() };
  }
  return bindCreation(
    { name: initial?.name ?? "", build: initial?.build ?? base.defaults },
    (draft, update) => {
      const build: Record<string, unknown> = { spells: [], ...prepareBuild(draft.build) };
      const spellWorkflow = (allowSpellLoadout ? dc20SpellWorkflow(build) : undefined) ?? base;
      const ordered = allowOrder && supportsDc20Order(build) && build.order !== undefined;
      const workflow = ordered
        ? withDc20Order(spellWorkflow, build)
        : build.equipment
          ? withDc20Equipment(spellWorkflow, build)
          : spellWorkflow;
      const legacy = workflow !== base && keepLegacyChoices(draft.build);
      const model = describeCreation(
        legacy
          ? {
              ...workflow,
              sections: workflow.sections.map((section) =>
                section.id === "spells"
                  ? {
                      ...section,
                      fields: section.fields.map((field) =>
                        field.type === "multiple" ? { ...field, min: 0 } : field,
                      ),
                    }
                  : section,
              ),
            }
          : workflow,
        {
          ...draft,
          build,
        },
        (change) => {
          update((current) => change({ ...current, build: prepareBuild(current.build) }));
        },
        navigation,
        initial !== undefined,
      );
      return ordered
        ? {
            ...model,
            issues: [...model.issues, ...dc20OrderIssues(build).map(({ message }) => message)],
          }
        : model;
    },
    ({ name, build }) => {
      if (!allowSpellLoadout) return makeDc20Character(name.trim(), build, initial);
      const choices = keepLegacyChoices(build) ? { ...build, spells: undefined } : build;
      if (!allowEquipment) return makeCurrentDc20Character(name.trim(), choices, initial);
      if (allowOrder) return makeOrderedDc20Character(name.trim(), prepareBuild(choices), initial);
      return makeEquippedDc20Character(name.trim(), withStartingKit(choices), initial);
    },
  );
}

const creators: Record<GameSystemId, (rulesPackage: LoadedRulesPackage) => CreationSession> = {
  dnd5e: startSrdCreation,
  dc20: () => openDefinitionCreation(),
};

export function availableCreationPackages(rulesPackage: LoadedRulesPackage) {
  return (Object.keys(creators) as GameSystemId[]).map((id) => ({
    id,
    label: systemPresentation(id).label,
    open: () => creators[id](rulesPackage),
  }));
}
