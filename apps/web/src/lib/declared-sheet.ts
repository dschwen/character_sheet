import { z } from "zod";
import { characterDocumentSchema, type CharacterDocument } from "@dnd/character-model";
import type { LoadedRulesPackage } from "@dnd/rules-api";
import dnd from "../../../../packages/content-srd-5.2.1/sheet/index.mjs";
import sheetDefinition from "../../../../packages/content-srd-5.2.1/sheet.json";
import {
  loadSheetProgram,
  type Effects,
  type SheetProgram,
} from "../../../../packages/system-workflows/sheet-program.mjs";
import type { SheetView } from "../../../../packages/system-workflows/sheet-presentation";
import {
  loadSheetDefinition,
  type SheetInputs,
} from "../../../../packages/system-workflows/sheet.mjs";
import type { D20RollRequest, DicePoolRollRequest, DiceRollResult } from "./dice-roll";
import { entityLookup } from "./entity-lookup";
import { openPackageForm, packageForms } from "./package-forms";
import { sheetBinder } from "./package-sheet";
import { rulesFunctions } from "./rules-functions";
import type { SheetContent, SheetRuntime } from "./sheet-content";
import type { BoundSheet } from "./sheet-packages";

const definition = loadSheetDefinition(sheetDefinition);
const views = dnd.views as readonly SheetView[];

const text = z.string();
const controls = z.record(z.string(), z.union([text, z.number(), z.boolean()]));
const d20 = z.custom<D20RollRequest>(
  (value) => z.object({ label: text, modifier: z.number(), mode: text }).safeParse(value).success,
);
const pool = z.custom<DicePoolRollRequest>(
  (value) =>
    z.object({ label: text, diceCount: z.number(), diceSize: z.number() }).safeParse(value).success,
);
const rolled = z.custom<DiceRollResult>(
  (value) => z.object({ label: text, total: z.number() }).safeParse(value).success,
);

/** What the steps of a command can do. `content` connects the controls of a presented panel. */
function sheetEffects(
  runtime: SheetRuntime,
  rulesPackage: LoadedRulesPackage,
  content: (source: unknown) => SheetContent,
) {
  const set = (changes: z.infer<typeof controls>) => {
    for (const [id, value] of Object.entries(changes)) runtime.change(id, value);
  };
  return {
    message: (value) => {
      runtime.message(text.parse(value));
    },
    set: (value) => {
      set(controls.parse(value));
    },
    save: (value) => {
      const { character, message, restore } = z
        .object({ character: characterDocumentSchema, message: text, restore: controls.optional() })
        .parse(value);
      runtime.save(
        character,
        message,
        restore &&
          (() => {
            set(restore);
          }),
      );
    },
    undo: () => {
      runtime.undo();
    },
    inspect: (value) => {
      runtime.inspect(
        z
          .object({ title: text, entries: z.object({ label: text, value: text }).array() })
          .parse(value),
      );
    },
    rollCheck: (value) => {
      const { request, initiative } = z
        .object({ request: d20, initiative: z.boolean().default(false) })
        .parse(value);
      return runtime.rollCheck(request, initiative);
    },
    rollPool: (value) => runtime.rollPool(pool.parse(value)),
    rollAlternatives: (value) => {
      const { name, request, count } = z
        .object({ name: text, request: pool, count: z.number() })
        .parse(value);
      return runtime.rollAlternativePools(name, request, count);
    },
    showRoll: (value) => {
      runtime.showRoll(rolled.parse(value));
    },
    present: (value) => {
      const { id, block } = z.object({ id: text, block: z.unknown().optional() }).parse(value);
      runtime.present(id, block === undefined ? undefined : content(block));
    },
    openForm: (value) => {
      const { id, options } = z
        .object({ id: text, options: z.record(z.string(), z.unknown()) })
        .parse(value);
      runtime.openForm(openPackageForm(rulesPackage, id, options));
    },
    openTargetedAction: (value) => {
      const { id, level } = z.object({ id: text, level: z.number() }).parse(value);
      const action = runtime.targetedActions.find((entry) => entry.action === id);
      if (action) runtime.openTargetedAction(action, level);
    },
  } satisfies Effects;
}
const effects = [
  "message",
  "set",
  "save",
  "undo",
  "inspect",
  "rollCheck",
  "rollPool",
  "rollAlternatives",
  "showRoll",
  "present",
  "openForm",
  "openTargetedAction",
] satisfies (keyof ReturnType<typeof sheetEffects>)[];

const inputs = [
  "character",
  "controls",
  "externalEffects",
  "previousRoll",
  "canUndo",
  "targetedActions",
];
const loaded = new WeakMap<LoadedRulesPackage, SheetProgram>();

/** Loads the sheet of a rules package. Formulas call the rules engine as `rules.name(…)`. */
export function loadPackageSheet(
  rulesPackage: LoadedRulesPackage,
  rules: Readonly<Record<string, unknown>> = rulesFunctions(rulesPackage),
): SheetProgram {
  return loadSheetProgram(dnd.program, {
    inputs,
    functions: {
      ...entityLookup(rulesPackage),
      rules,
      readForm: (id: string, options: Record<string, unknown>) =>
        packageForms(rulesPackage).read(id, { options }),
    },
    effects,
  });
}

function packageSheet(rulesPackage: LoadedRulesPackage): SheetProgram {
  const program = loaded.get(rulesPackage) ?? loadPackageSheet(rulesPackage);
  loaded.set(rulesPackage, program);
  return program;
}

/** Binds a character to the sheet that its package data describes. */
export function bindDeclaredSheet(
  character: CharacterDocument,
  rulesPackage: LoadedRulesPackage,
): BoundSheet {
  const program = packageSheet(rulesPackage);
  const open = (runtime?: SheetRuntime) =>
    program.open({
      character,
      controls: runtime?.values ?? {},
      externalEffects: runtime?.externalEffects ?? [],
      previousRoll: runtime?.previousRoll,
      canUndo: runtime?.canUndo ?? false,
      targetedActions: runtime?.targetedActions ?? [],
    });
  const bind = (runtime: SheetRuntime) => {
    const sheet = open(runtime);
    const binder: ReturnType<typeof sheetBinder> = sheetBinder({
      sheet,
      effects: sheetEffects(runtime, rulesPackage, (source) => binder.content(source)),
      change: (id, value) => {
        runtime.change(id, controls.valueType.parse(value));
      },
      report: runtime.message,
    });
    return { sheet, ...binder };
  };
  const idle = open();
  return {
    definition,
    views,
    get inputs() {
      return idle.inputs() as SheetInputs;
    },
    updateResources: () => character,
    initiative: () => d20.optional().parse(idle.initiative()),
    quickActions: (runtime) => {
      const { sheet, buttons } = bind(runtime);
      return buttons(sheet.quickActions());
    },
    content(runtime, section) {
      const { sheet, content } = bind(runtime);
      const view = views.find(({ id }) => id === section) ?? views[0];
      const blocks = (view?.panels ?? []).flatMap((panel) => {
        const id = typeof panel === "string" ? panel : panel.id;
        const source = sheet.block(id);
        if (source === undefined) return [];
        const block = content(source);
        // A panel without cards stays out of the sheet unless it says why it is empty.
        return block.type === "cards" && !block.cards.length && !block.empty
          ? []
          : [[id, block] as const];
      });
      return {
        blocks: Object.fromEntries(blocks),
        summary: content(sheet.summary()),
        inputs: sheet.inputs() as SheetInputs,
      };
    },
  };
}
