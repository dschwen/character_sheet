import { commitCharacterState, familiarStatBlock } from "@dnd/rules-core";
import type { CharacterState } from "@dnd/character-model";
import type { SheetContent } from "./sheet-content";
import { button, numberField, type SrdContext } from "./srd-sheet-context";

export function familiarContent(ctx: SrdContext): SheetContent {
  const familiar = ctx.character.state.familiar;
  if (!familiar) return { type: "paragraphs", lines: [] };
  const stats = familiarStatBlock(familiar.form);
  const hp = ctx.number("familiar-current", familiar.currentHitPoints);
  const present = familiar.presence === "present";
  function save(next: CharacterState["familiar"], message: string) {
    const state = { ...ctx.character.state };
    if (next) state.familiar = next;
    else delete state.familiar;
    ctx.save(commitCharacterState(ctx.character, state), message);
  }

  return {
    type: "cards",
    cards: [
      {
        id: "familiar",
        title: familiar.form,
        detail: familiar.presence === "vanished" ? "Vanished at 0 HP" : familiar.presence,
        lines: [
          `${String(familiar.currentHitPoints)} / ${String(familiar.maximumHitPoints)} HP`,
          ...(stats
            ? [
                `${String(stats.armorClass)} AC · Speed ${stats.speed}`,
                stats.senses,
                ...(stats.traits ?? []),
                ...stats.actions,
              ]
            : []),
        ],
        fields: present
          ? [
              numberField(
                "familiar-current",
                "Familiar current HP",
                hp,
                0,
                familiar.maximumHitPoints,
                (value) => {
                  ctx.runtime.change("familiar-current", value);
                },
              ),
            ]
          : [],
        commands: [
          ...(present
            ? [
                button(
                  "hp",
                  "Set familiar HP",
                  () => {
                    save(
                      {
                        ...familiar,
                        currentHitPoints: hp,
                        presence: hp === 0 ? "vanished" : "present",
                      },
                      "Familiar HP updated.",
                    );
                  },
                  !Number.isInteger(hp) || hp < 0 || hp > familiar.maximumHitPoints,
                ),
              ]
            : []),
          ...(familiar.presence !== "vanished"
            ? [
                button(
                  "presence",
                  present ? "Temporarily dismiss" : "Recall within 30 feet",
                  () => {
                    save(
                      { ...familiar, presence: present ? "dismissed" : "present" },
                      "Familiar presence updated.",
                    );
                  },
                ),
              ]
            : []),
          button("dismiss", "Dismiss forever", () => {
            save(undefined, "Familiar dismissed forever.");
          }),
        ],
      },
    ],
  };
}
