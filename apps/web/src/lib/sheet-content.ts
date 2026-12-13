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
  resolve: (dice: readonly number[]) => DiceExpressionResult;
  changes: Record<string, number>;
}

export interface SheetButton {
  id: string;
  label: string;
  run: () => void | Promise<void>;
  disabled?: boolean | undefined;
  title?: string | undefined;
  detail?: string | undefined;
  pressed?: boolean | undefined;
  importance?: "primary" | "secondary" | "danger";
  menu?: {
    label: string;
    disabled?: boolean;
    options: readonly Pick<SheetButton, "id" | "label" | "detail" | "disabled" | "run">[];
  };
}

export interface SheetCard {
  id: string;
  title: string;
  detail?: string | undefined;
  groupLabel?: string | undefined;
  status?: string | undefined;
  lines?: readonly string[];
  fields?: readonly FormField[];
  primaryAction?: SheetButton;
  commands?: readonly SheetButton[];
  tags?: readonly string[];
  groups?: readonly SheetCard[];
}

export type SheetContent =
  | {
      type: "commands";
      fields?: readonly FormField[];
      commands: readonly SheetButton[];
      help?: string;
    }
  | {
      type: "cards";
      cards: readonly SheetCard[];
      layout?: "compact" | "columns" | "action-rows";
      empty?: string;
    }
  | { type: "checks"; panel: SheetCheckPanel }
  | {
      type: "facts";
      layout?: "vitals";
      values: readonly {
        label: string;
        value: string;
        inspect?: () => void;
        presentationClass?: string;
      }[];
    }
  | { type: "paragraphs"; lines: readonly string[] };

export interface SheetInspection {
  title: string;
  entries: readonly { label: string; value: string }[];
}

export interface SheetRuntime {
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
  openTargetedAction: (data: TargetedAction, preferredValue: number) => void;
}
