import dnd from "../../../../packages/content-srd-5.2.1/presentation.json";
import type { GameSystemId } from "./stored-character";
import { installedSystem } from "./system-packages.mjs";

interface SystemPresentation {
  label: string;
  shortLabel: string;
  browserPath: string;
  showSystemInLibrary?: boolean | undefined;
}

export function systemPresentation(id: GameSystemId): SystemPresentation {
  return id === "dnd5e" ? dnd : installedSystem(id).presentation;
}

export function characterCaption(system: GameSystemId, campaign: string | null, full = false) {
  const presentation = systemPresentation(system);
  return (
    campaign ??
    (presentation.showSystemInLibrary
      ? full
        ? presentation.label
        : presentation.shortLabel
      : undefined)
  );
}

export function characterOptionLabel(
  name: string,
  system: GameSystemId,
  campaign: string | null,
  browser = false,
) {
  return [name, characterCaption(system, campaign), browser ? "Browser" : undefined]
    .filter(Boolean)
    .join(" · ");
}
