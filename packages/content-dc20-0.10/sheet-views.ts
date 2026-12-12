import type { SheetView } from "../system-workflows/sheet-presentation.js";

export const dc20SheetViews = [
  {
    id: "overview",
    label: "Overview",
    columns: "three",
    panels: [
      {
        id: "attributes",
        title: "Attributes",
        blocks: [
          {
            type: "roll-cards",
            entries: [
              { id: "might-check", label: "Might" },
              { id: "agility-check", label: "Agility" },
              { id: "intelligence-check", label: "Intelligence" },
              { id: "charisma-check", label: "Charisma" },
            ],
          },
        ],
      },
      {
        id: "saving-throws",
        title: "Saving throws",
        blocks: [
          {
            type: "roll-rows",
            entries: [
              { id: "might-save", label: "Might" },
              { id: "agility-save", label: "Agility" },
              { id: "intelligence-save", label: "Intelligence" },
              { id: "charisma-save", label: "Charisma" },
            ],
          },
        ],
      },
      {
        id: "skills",
        title: "Skills",
        blocks: [
          {
            type: "roll-rows",
            masteryPath: "build.skills",
            entries: [
              { id: "acrobatics", detail: "AGI" },
              { id: "animal", detail: "CHA" },
              { id: "athletics", detail: "MIG" },
              { id: "awareness", detail: "PRIME" },
              { id: "influence", detail: "CHA" },
              { id: "insight", detail: "CHA" },
              { id: "intimidation", detail: "MIG" },
              { id: "investigation", detail: "INT" },
              { id: "medicine", detail: "INT" },
              { id: "stealth", detail: "AGI" },
              { id: "survival", detail: "INT" },
              { id: "trickery", detail: "AGI" },
            ],
          },
        ],
      },
      "health-and-resources",
      "notes",
      {
        id: "cleric-order",
        title: "Cleric Order",
        blocks: [{ type: "projection", source: "cleric-order" }],
      },
    ],
  },
  {
    id: "combat",
    label: "Combat",
    panels: [
      {
        id: "combat-checks",
        title: "Combat checks",
        blocks: [
          {
            type: "roll-cards",
            entries: [{ id: "initiative" }, { id: "attack" }, { id: "martial" }],
          },
          { type: "text", text: "{facts.maneuvers} maneuver choices from your class" },
        ],
      },
      "health-and-resources",
      {
        id: "equipment",
        title: "Equipment",
        wide: true,
        blocks: [{ type: "projection", source: "equipment" }],
      },
    ],
  },
  {
    id: "spellcasting",
    label: "Spellcasting",
    panels: [
      {
        id: "known-spells",
        title: "Known spells",
        wide: true,
        blocks: [
          { type: "projection", source: "known-spells", presentation: { listClass: "spell-list" } },
        ],
      },
      {
        id: "targeted-actions",
        title: "Campaign spells",
        blocks: [{ type: "projection", source: "targeted-actions" }],
      },
      {
        id: "spell-checks",
        title: "Spell checks",
        blocks: [
          { type: "roll-cards", entries: [{ id: "spell" }] },
          { type: "text", text: "Save DC {facts.saveDc}" },
          { type: "text", text: "{facts.spells} spell choices from your class" },
        ],
      },
      {
        id: "casting-resources",
        title: "Casting resources",
        blocks: [
          { type: "resources", ids: ["action", "mana"] },
          { type: "text", text: "Adjust points after resolving a spell at the table." },
        ],
      },
      "notes",
    ],
  },
] satisfies readonly SheetView[];
