import type { GameSystemId } from "./stored-character";
import { packageManifest } from "./system-packages.mjs";

interface SystemPresentation {
  label: string;
  shortLabel: string;
  browserPath: string;
  showSystemInLibrary?: boolean | undefined;
}

export function systemPresentation(id: GameSystemId): SystemPresentation {
  const manifest = packageManifest(id);
  if (!manifest) throw new Error(`No package is installed for ${id}.`);
  return manifest.presentation;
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
