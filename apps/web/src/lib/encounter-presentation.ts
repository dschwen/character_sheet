import type { FormField, FormOption } from "./creation-form";
import type { SheetButton } from "./sheet-content";

export interface EncounterFormField {
  id: string;
  label: string;
  type: "text" | "number" | "select" | "checkbox";
  value?: string | number | undefined;
  min?: number;
  max?: number;
  maxLength?: number;
  required?: boolean;
  options?: readonly FormOption[];
  change?: (value: string) => void;
}

export type EncounterBlock =
  | { type: "text"; id: string; text: string }
  | { type: "actions"; id: string; actions: readonly SheetButton[] }
  | { type: "fields"; id: string; fields: readonly FormField[] }
  | {
      type: "group";
      id: string;
      label: string;
      blocks: readonly EncounterBlock[];
    }
  | {
      type: "form";
      id: string;
      fields: readonly EncounterFormField[];
      label: string;
      primary?: boolean;
      disabled?: boolean;
      submit: (values: FormData) => void;
      actions?: readonly SheetButton[];
      blocks?: readonly EncounterBlock[];
    }
  | {
      type: "list";
      id: string;
      label: string;
      ordered?: boolean;
      items: readonly {
        id: string;
        label: string;
        detail?: string | undefined;
        current?: boolean;
        blocks?: readonly EncounterBlock[];
      }[];
    };

export interface EncounterPresentation {
  title: string;
  status: string;
  blocks: readonly EncounterBlock[];
  error?: string;
  anchor?: string | undefined;
  locked?: boolean;
}

export interface EncounterAnnouncement {
  detail: string;
  actions?: readonly SheetButton[];
  link?: { label: string; href: string };
}

export function encounterAction(
  id: string,
  label: string,
  run: SheetButton["run"],
  options: Pick<SheetButton, "disabled" | "importance"> = {},
): SheetButton {
  return { id, label, run, ...options };
}

export function encounterCheckbox(
  id: string,
  label: string,
  checked: boolean,
  change: (checked: boolean) => void,
): FormField {
  return { id, label, checked, change, type: "checkbox" };
}
