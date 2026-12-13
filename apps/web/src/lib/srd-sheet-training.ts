import { openPackageForm } from "./package-forms";
import type { SrdContext } from "./srd-sheet-context";

export function editTraining({ character, evaluation, rulesPackage, runtime }: SrdContext) {
  runtime.openForm(openPackageForm(rulesPackage, "recordTools", { character, evaluation }));
}
