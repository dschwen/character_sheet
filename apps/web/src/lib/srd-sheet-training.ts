import { characterBuilderCatalog } from "./character-builder";
import { bindCreation } from "./creation-session";
import {
  legacyToolCandidates,
  legacyToolChoiceEditor,
  proposeLegacyToolChoices,
  validateLegacyToolChoices,
  type ToolSelections,
} from "./legacy-tool-choices";
import { shortEntityName } from "./presentation";
import type { SrdContext } from "./srd-sheet-context";

export function editTraining(ctx: SrdContext) {
  const { character, rulesPackage, runtime } = ctx;
  const catalog = characterBuilderCatalog(rulesPackage);
  const editor = legacyToolChoiceEditor(character, catalog);
  const initial: ToolSelections = {};
  runtime.openForm(
    bindCreation(
      initial,
      (selections, update) => {
        const issues = validateLegacyToolChoices(character, catalog, selections);
        return {
          title: "Record missing tool choices",
          closeLabel: "Cancel",
          submitLabel: "Apply tool choices",
          submitDisabled: issues.length > 0,
          issuesLabel: "Tool choice issues",
          issues,
          steps: [
            {
              id: "tools",
              label: "Original tool proficiencies",
              fields: (editor.issues.length === 0 ? editor.sources : [])
                .filter(({ maximum }) => maximum > 0)
                .map((source) => ({
                  id: source.sourceId,
                  type: "choices",
                  label: `${shortEntityName(source.sourceId)} missing tools`,
                  showLabel: true,
                  max: source.maximum,
                  replaceAtLimit: source.maximum === 1,
                  selected: selections[source.sourceId] ?? [],
                  options: legacyToolCandidates(editor, selections, source.sourceId).map((id) => ({
                    id,
                    label: `Tool: ${catalog.tools[id]?.name ?? id}`,
                  })),
                  change: (tools) => {
                    update((previous) => ({ ...previous, [source.sourceId]: tools }));
                  },
                })),
            },
          ],
        };
      },
      (selections) => {
        const proposal = proposeLegacyToolChoices(character, catalog, rulesPackage, selections);
        if (!proposal.nextCharacter) throw new Error(proposal.issues.join(" "));
        return proposal.nextCharacter;
      },
    ),
  );
}
