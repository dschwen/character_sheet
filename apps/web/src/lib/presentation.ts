import type { CharacterDocument } from "@dnd/character-model";

export const abilities = [
  "strength",
  "dexterity",
  "constitution",
  "intelligence",
  "wisdom",
  "charisma",
] as const;

export type Ability = (typeof abilities)[number];

export function signed(value: number): string {
  return value >= 0 ? `+${String(value)}` : String(value);
}

export function titleCase(value: string): string {
  return value
    .split(/[.-]/u)
    .map((part) => (part.length === 0 ? part : `${part.charAt(0).toUpperCase()}${part.slice(1)}`))
    .join(" ");
}

function shortEntityName(entityId: string): string {
  return titleCase(entityId.split(".").at(-1) ?? entityId);
}

export function classSummary(character: CharacterDocument): string {
  const classLevels = new Map<string, number>();
  for (const level of character.build.levels) {
    classLevels.set(level.classId, (classLevels.get(level.classId) ?? 0) + 1);
  }
  return [...classLevels.entries()]
    .map(([classId, levels]) => `${shortEntityName(classId)} ${String(levels)}`)
    .join(" / ");
}
