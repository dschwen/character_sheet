export const sheetSections = [
  { id: "overview", label: "Overview" },
  { id: "play", label: "Play" },
  { id: "combat", label: "Combat" },
  { id: "spells", label: "Spells" },
  { id: "features", label: "Features" },
  { id: "diagnostics", label: "Diagnostics" },
  { id: "settings", label: "Settings" },
  { id: "campaigns", label: "Campaigns" },
] as const;

export const overviewChecks = [
  {
    id: "abilities",
    title: "Ability scores",
    eyebrow: "Core attributes",
    layout: "cards",
    source: "abilities",
  },
  {
    id: "saves",
    title: "Saving throws",
    eyebrow: "Defenses",
    layout: "rows",
    source: "saves",
  },
  {
    id: "skills",
    title: "Skills & tools",
    eyebrow: "Checks & proficiencies",
    layout: "rows",
    source: "skills",
  },
] as const;

export const toolChecks = {
  help: "Tool checks list each ability; use the ability called for by the DM. Tool ownership and skill/tool overlap Advantage remain manual.",
  missing:
    "This older save has no recorded class/background tool choices; missing choices are not assumed.",
  edit: "Record missing tool choices",
  optionalMinimums: "Optional d20 minimums",
};

const panels = {
  overview: [
    ["abilities", "Ability scores"],
    ["saves", "Saving throws"],
    ["skills", "Skills & tools"],
    ["vitals", "At a glance"],
    ["movement", "Movement capabilities"],
  ],
  play: [
    ["health", "Hit Points"],
    ["conditions", "Conditions"],
    ["effects", "Status effects"],
    ["recovery", "Rest & recovery"],
    ["resources", "Class resources"],
    ["actions", "Class actions"],
    ["items", "Magic items"],
    ["itemEffects", "Magic item effects"],
    ["castFeedback", "Casting result"],
    ["casting", "Cast a spell"],
    ["companions", "Familiar"],
  ],
  combat: [
    ["defenses", "Character vitals"],
    ["attacks", "Attacks"],
    ["attackFeedback", "Attack result"],
    ["extraDamage", "Extra damage"],
    ["grapple", "Declared combat benefits"],
    ["inventory", "Inventory"],
    ["currency", "Coin purse"],
  ],
  spells: [
    ["slots", "Spell slots"],
    ["preparation", "Spell preparation"],
    ["spellList", "Spell list"],
  ],
  features: [["traits", "Features & traits"]],
  diagnostics: [["diagnostics", "Diagnostics"]],
  settings: [["settings", "Character settings"]],
  campaigns: [],
} as const;

const collectionPresentation: Readonly<Record<string, { listClass?: string; rowClass?: string }>> =
  {
    inventory: { rowClass: "inventory-row" },
    actions: { listClass: "play-action-list" },
    items: { listClass: "magic-item-list", rowClass: "effect-action-setup" },
    attacks: { listClass: "attack-list" },
    casting: { listClass: "play-spell-list" },
    spellList: { listClass: "spell-list" },
    castFeedback: { listClass: "cast-feedback" },
  };

export const srdSheetViews = sheetSections
  .filter(({ id }) => panels[id].length > 0)
  .map(({ id, label }) => ({
    id,
    label,
    columns: id === "overview" ? ("three" as const) : ("two" as const),
    panels: panels[id].map(([source, title]) => ({
      id: source,
      title,
      ...(source === "spellList" && { wide: true }),
      blocks: [
        {
          type: "projection" as const,
          source,
          ...(collectionPresentation[source]
            ? { presentation: collectionPresentation[source] }
            : {}),
        },
      ],
    })),
  }));
