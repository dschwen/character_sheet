import type { RulesPackages } from "./server-data";
import {
  tidyCreation,
  type CreationValues,
} from "../../../../packages/system-workflows/creation.mjs";
import { bindCreation, type CreationSession } from "./creation-session";
import { describeCreation, type CreationNavigation } from "./declared-creation";
import { openPackageForm } from "./package-forms";
import type { GameSystemId, SystemCharacter } from "./stored-character";
import { installedSystems, manifestOf, type SystemRules } from "./system-packages.mjs";
import { systemPresentation } from "./system-presentation";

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

export function availableCreationPackages(rulesPackages: RulesPackages) {
  // A package with guided forms creates its characters with them.
  const guided = Object.entries(rulesPackages).filter(
    ([, rulesPackage]) => "creation" in manifestOf(rulesPackage),
  );
  const creators: [GameSystemId, () => CreationSession][] = [
    ...guided.map(([id, rulesPackage]): [GameSystemId, () => CreationSession] => [
      id,
      () => openPackageForm(rulesPackage, "create", { id: `character-${crypto.randomUUID()}` }),
    ]),
    ...[...installedSystems]
      .filter(([id]) => !guided.some(([other]) => other === id))
      .map(([id, system]): [GameSystemId, () => CreationSession] => [
        id,
        () => openSystemCreation(system.rules(), system.presentation.navigation),
      ]),
  ];
  return creators.map(([id, open]) => ({ id, label: systemPresentation(id).label, open }));
}
