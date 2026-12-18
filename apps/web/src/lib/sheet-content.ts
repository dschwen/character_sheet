import type { z } from "zod";
import type { IconName } from "./icons";
import type { FormField } from "./creation-form";
import type { SheetCheckPanel } from "./sheet-checks";
import type { CreationSession } from "./creation-session";
import type {
  D20RollRequest,
  D20RollResult,
  DicePoolRollRequest,
  DicePoolRollResult,
} from "./dice-roll";
import type { StoredCharacter } from "./stored-character";
import type { TargetedAction } from "./targeted-actions";
import type { DiceExpressionResult } from "./dice-expression";

export interface SheetRollAction {
  id: string;
  inputs: Record<string, unknown>;
  request: DicePoolRollRequest;
  resolve: (dice: readonly number[]) => DiceExpressionResult & { changes?: z.JSONType | undefined };
  changes: z.JSONType;
}

export interface SheetButton {
  id: string;
  label: string;
  run: () => void | Promise<void>;
  disabled?: boolean | undefined;
  title?: string | undefined;
  /** Names the button for assistive technology when its label is short. */
  name?: string | undefined;
  detail?: string | undefined;
  pressed?: boolean | undefined;
  importance?: "primary" | "secondary" | "danger" | undefined;
  icon?: IconName | undefined;
  menu?:
    | {
        label: string;
        disabled?: boolean | undefined;
        options: readonly Pick<SheetButton, "id" | "label" | "detail" | "disabled" | "run">[];
      }
    | undefined;
}

export interface SheetCard {
  id: string;
  title: string;
  detail?: string | undefined;
  groupLabel?: string | undefined;
  /** Scrolls to the card once each time this value changes. */
  reveal?: string | undefined;
  status?: string | undefined;
  /** Highlights the card, such as a status that is turned on. */
  active?: boolean | undefined;
  lines?: readonly string[] | undefined;
  fields?: readonly FormField[] | undefined;
  primaryAction?: SheetButton | undefined;
  commands?: readonly SheetButton[] | undefined;
  tags?: readonly string[] | undefined;
  groups?: readonly SheetCard[] | undefined;
}

export type SheetContent =
  | {
      type: "commands";
      fields?: readonly FormField[] | undefined;
      commands: readonly SheetButton[];
      help?: string | undefined;
    }
  | {
      type: "cards";
      cards: readonly SheetCard[];
      layout?: "compact" | "columns" | "action-rows" | undefined;
      empty?: string | undefined;
    }
  | { type: "checks"; panel: SheetCheckPanel }
  | {
      type: "facts";
      layout?: "vitals" | undefined;
      values: readonly {
        label: string;
        value: string;
        inspect?: (() => void) | undefined;
        presentationClass?: string | undefined;
      }[];
      rolls?:
        | readonly { id: string; label: string; value: string; title: string; roll: () => void }[]
        | undefined;
    }
  | { type: "paragraphs"; lines: readonly string[] };

export interface SheetInspection {
  title: string;
  entries: readonly { label: string; value: string }[];
}

export interface SheetRuntime {
  /** What the player entered in the sheet's fields, by field ID. */
  values: Readonly<Record<string, string | number | boolean>>;
  value: (id: string) => string | number | boolean | undefined;
  change: (id: string, value: string | number | boolean) => void;
  save: (character: StoredCharacter, feedback: string, restoreControls?: () => void) => void;
  undo: () => void;
  canUndo: boolean;
  message: (text: string) => void;
  showRoll: (result: D20RollResult | DicePoolRollResult) => void;
  present: (id: string, block: SheetContent | undefined) => void;
  rollCheck: (request: D20RollRequest, initiative?: boolean) => Promise<D20RollResult>;
  rollPool: (request: DicePoolRollRequest) => Promise<DicePoolRollResult>;
  rollAction: (action: SheetRollAction) => Promise<void>;
  /** Changes the character's state; a campaign carries it out as the command `sheet.<id>`. */
  applyUpdate: (id: string, changes: z.JSONType, inputs?: Record<string, unknown>) => Promise<void>;
  rollAlternativePools: (
    name: string,
    request: DicePoolRollRequest,
    count: number,
  ) => Promise<void>;
  externalEffects: readonly string[];
  previousRoll: D20RollResult | DicePoolRollResult | undefined;
  inspect: (inspection: SheetInspection) => void;
  openForm: (session: CreationSession) => void;
  /** Initiative benefits the player selected for the next campaign roll. */
  rollBenefits:
    { encounterId: string; grants: readonly { id: string; label: string }[] } | undefined;
  targetedActions: readonly TargetedAction[];
  /** Sheet actions the running encounter carries out itself, such as rolling initiative. */
  hiddenActions: readonly string[];
  /** Encounter benefits this character can add to its next check or save. */
  availableBenefits: readonly { id: string; label: string }[];
  chooseBenefits: (ids: readonly string[]) => void;
  /** Rolls a check with the chosen benefits; the campaign server rolls the dice. */
  rollWithBenefits: (check: string, advantage: number) => Promise<void>;
  openTargetedAction: (data: TargetedAction, preferredValue: number) => void;
}
