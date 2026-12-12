import dnd from "../../../../packages/content-srd-5.2.1/presentation.json";
import dc20 from "../../../../packages/content-dc20-0.10/presentation.json";
import type { GameSystemId } from "./stored-character";

interface SystemPresentation {
  label: string;
  shortLabel: string;
  browserPath: string;
  showSystemInLibrary?: boolean;
}

const systems: Record<GameSystemId, SystemPresentation> = { dnd5e: dnd, dc20 };

export function systemPresentation(id: GameSystemId): SystemPresentation {
  return systems[id];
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
