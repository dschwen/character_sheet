export interface FormOption {
  id: string;
  label: string;
  detail?: string | undefined;
  unavailable?: string | undefined;
}

interface Field {
  id: string;
  label: string;
  help?: readonly string[] | undefined;
}

export interface SelectField extends Field {
  type: "select";
  value: string;
  options: readonly FormOption[];
  disabled?: boolean | undefined;
  appearance?: "card" | undefined;
  change: (value: string) => void;
}

export interface ChoiceField extends Field {
  type: "choices";
  selected: readonly string[];
  options: readonly FormOption[];
  max?: number | undefined;
  single?: boolean | undefined;
  replaceAtLimit?: boolean | undefined;
  layout?: "cards" | "buttons" | "checks" | "rows" | undefined;
  badge?: string | undefined;
  showLabel?: boolean | undefined;
  searchable?: boolean | undefined;
  className?: string | undefined;
  change: (selected: string[], clicked: string) => void;
}

export type FormField =
  | SelectField
  | (Field & {
      type: "checkbox";
      checked: boolean;
      disabled?: boolean | undefined;
      change: (checked: boolean) => void;
    })
  | ChoiceField
  | (Field & {
      type: "text";
      value: string;
      multiline?: boolean | undefined;
      maxLength?: number | undefined;
      required?: boolean | undefined;
      change: (value: string) => void;
    })
  | (Field & {
      type: "integer";
      readOnly?: boolean | undefined;
      value: number;
      appearance?: "card" | undefined;
      min: number;
      max: number;
      change: (value: number) => void;
    })
  | (Field & {
      type: "group";
      fields: readonly FormField[];
      layout?: "stack" | "grid" | undefined;
      appearance?: "fieldset" | "collapsible" | "plain" | undefined;
      className?: string | undefined;
    })
  | (Field & {
      type: "summary";
      entries: readonly { label: string; value: string }[];
    });

export interface FormStep {
  id: string;
  label: string;
  fields: readonly FormField[];
}

export interface CreationFormModel {
  title: string;
  subtitle?: string | undefined;
  closeLabel?: string | undefined;
  submitLabel?: string | undefined;
  continueLabel?: string | undefined;
  submitDisabled?: boolean | undefined;
  busy?: boolean | undefined;
  lockFields?: boolean | undefined;
  status?: string | undefined;
  issuesLabel?: string | undefined;
  steps: readonly FormStep[];
  issues: readonly string[];
}
