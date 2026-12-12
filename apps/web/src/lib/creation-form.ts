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
  disabled?: boolean;
  appearance?: "card";
  change: (value: string) => void;
}

export interface ChoiceField extends Field {
  type: "choices";
  selected: readonly string[];
  options: readonly FormOption[];
  max?: number | undefined;
  single?: boolean;
  replaceAtLimit?: boolean;
  layout?: "cards" | "buttons" | "checks" | "rows";
  badge?: string | undefined;
  showLabel?: boolean;
  searchable?: boolean;
  className?: string;
  change: (selected: string[], clicked: string) => void;
}

export type FormField =
  | SelectField
  | (Field & {
      type: "checkbox";
      checked: boolean;
      disabled?: boolean;
      change: (checked: boolean) => void;
    })
  | ChoiceField
  | (Field & {
      type: "text";
      value: string;
      multiline?: boolean | undefined;
      maxLength?: number | undefined;
      required?: boolean;
      change: (value: string) => void;
    })
  | (Field & {
      type: "integer";
      readOnly?: boolean;
      value: number;
      appearance?: "card";
      min: number;
      max: number;
      change: (value: number) => void;
    })
  | (Field & {
      type: "group";
      fields: readonly FormField[];
      layout?: "stack" | "grid";
      appearance?: "fieldset" | "collapsible" | "plain";
      className?: string;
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
  closeLabel?: string;
  submitLabel?: string;
  continueLabel?: string;
  submitDisabled?: boolean;
  busy?: boolean;
  lockFields?: boolean;
  status?: string | undefined;
  issuesLabel?: string;
  steps: readonly FormStep[];
  issues: readonly string[];
}
