import type { LoadedRulesPackage } from "@dnd/rules-api";

type Entity = LoadedRulesPackage["entities"][number];

/** Functions with which formulas look up the entities of a package. */
export function entityLookup(rulesPackage: LoadedRulesPackage) {
  const byId = new Map<unknown, Entity>();
  const byKind = new Map<unknown, Entity[]>();
  for (const entity of rulesPackage.entities) {
    byId.set(entity.id, entity);
    byKind.set(entity.kind, [...(byKind.get(entity.kind) ?? []), entity]);
  }
  return {
    entity: (id: unknown) => byId.get(id),
    kind: (kind: unknown) => byKind.get(kind) ?? [],
  };
}
