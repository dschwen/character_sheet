import type { RulesPackages } from "./server-data";
import type { CreationSession } from "./creation-session";
import { openPackageForm } from "./package-forms";
import { manifestOf } from "./system-packages.mjs";
import { systemPresentation } from "./system-presentation";

/** The systems a new character can use: each package creates its characters with its forms. */
export function availableCreationPackages(rulesPackages: RulesPackages) {
  return Object.entries(rulesPackages)
    .filter(([, rulesPackage]) => "creation" in manifestOf(rulesPackage))
    .map(([id, rulesPackage]) => ({
      id,
      label: systemPresentation(id).label,
      open: (): CreationSession =>
        openPackageForm(rulesPackage, "create", { id: `character-${crypto.randomUUID()}` }),
    }));
}
