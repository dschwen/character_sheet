import type { GameSystemId } from "./stored-character";
import { installedSystem, packageManifest } from "./system-packages.mjs";

interface SystemPresentation {
  label: string;
  shortLabel: string;
  browserPath: string;
  showSystemInLibrary?: boolean | undefined;
}

export function systemPresentation(id: GameSystemId): SystemPresentation {
  return packageManifest(id)?.presentation ?? installedSystem(id).presentation;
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
