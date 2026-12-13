import { z } from "zod";
import { openPackageForm, packageForms } from "./package-forms";
import type { SheetContent } from "./sheet-content";
import { button, type SrdContext } from "./srd-sheet-context";

const advancementSchema = z.object({
  eligible: z.boolean(),
  currentLevel: z.number(),
  reason: z.string().optional(),
});

export function advancementContent(
  ctx: Pick<SrdContext, "character" | "rulesPackage" | "runtime">,
): Extract<SheetContent, { type: "commands" }> {
  const { character, rulesPackage, runtime } = ctx;
  const { eligible, currentLevel, reason } = advancementSchema.parse(
    packageForms(rulesPackage).read("advancement", { options: { character } }),
  );
  return {
    type: "commands",
    help: reason ?? `Current level ${String(currentLevel)}`,
    commands: [
      {
        ...button(
          "level-up",
          "Level up",
          () => {
            runtime.openForm(
              openPackageForm(rulesPackage, "advance", { character, id: character.id }),
            );
          },
          !eligible,
        ),
        title: reason,
      },
    ],
  };
}
