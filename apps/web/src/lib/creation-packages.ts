import type { LoadedRulesPackage } from "@dnd/rules-api";
import {
  tidyCreation,
  type CreationValues,
} from "../../../../packages/system-workflows/creation.mjs";
import {
  buildCharacter,
  characterBuilderCatalog,
  defaultBuilderDraft,
  fighterId,
  previewBuilderCharacter,
} from "./character-builder";
import { bindCreation, type CreationSession } from "./creation-session";
import { describeCreation, type CreationNavigation } from "./declared-creation";
import { dndCreationForm } from "./dnd-creation";
import type { GameSystemId, SystemCharacter } from "./stored-character";
import { installedSystems, type SystemRules } from "./system-packages.mjs";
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

/**
 * Creates or edits a character with one release of a data-defined system. `setup` names groups of
 * choices to open on a character saved without them.
 */
export function openSystemCreation(
  rules: SystemRules,
  navigation: CreationNavigation,
  initial?: SystemCharacter,
  setup: readonly string[] = [],
): CreationSession {
  const { creation } = rules;
  // A saved character keeps working without choices that a later release introduced.
  const missing = Object.entries(creation.groups).filter(
    ([id]) =>
      initial !== undefined && initial.build[id] === undefined && rules.supports(id, initial.build),
  );
  const waiting = missing
    .filter(([id, { adopt }]) => adopt === "setup" && !setup.includes(id))
    .map(([id]) => id);
  const offered = missing.filter(([, { adopt }]) => adopt === "offer");
  const unused = (build: CreationValues) =>
    offered
      .filter(
        ([id, { defaults }]) =>
          build[id] === undefined || JSON.stringify(build[id]) === JSON.stringify(defaults),
      )
      .map(([id]) => id);

  function prepare(values: CreationValues) {
    const build = { ...tidyCreation(creation, values) };
    for (const [id, { defaults }] of Object.entries(creation.groups))
      if (build[id] === undefined && rules.supports(id, build) && !waiting.includes(id))
        build[id] = defaults;
    return build;
  }
  const without = (build: CreationValues, omit: (id: string) => boolean) =>
    Object.fromEntries(Object.entries(build).filter(([id]) => !omit(id)));

  return bindCreation(
    { name: initial?.name ?? "", build: prepare(initial?.build ?? creation.defaults) },
    (draft, update) =>
      describeCreation(
        creation,
        {
          ...draft,
          // Choices for another class stay in the draft in case the player switches back.
          build: without(
            draft.build,
            (id) => Object.hasOwn(creation.groups, id) && !rules.supports(id, draft.build),
          ),
        },
        (change) => {
          update((current) => {
            const next = change(current);
            return { ...next, build: prepare(next.build) };
          });
        },
        navigation,
        initial !== undefined,
        unused(draft.build),
      ),
    ({ name, build }) => {
      const skipped = unused(build);
      return rules.makeCharacter(
        name.trim(),
        without(build, (id) => skipped.includes(id)),
        initial,
      );
    },
  );
}

export function availableCreationPackages(rulesPackage: LoadedRulesPackage) {
  const creators: [GameSystemId, () => CreationSession][] = [
    ["dnd5e", () => startSrdCreation(rulesPackage)],
    ...[...installedSystems].map(([id, system]): [GameSystemId, () => CreationSession] => [
      id,
      () => openSystemCreation(system.rules(), system.presentation.navigation),
    ]),
  ];
  return creators.map(([id, open]) => ({ id, label: systemPresentation(id).label, open }));
}
