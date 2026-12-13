export interface SheetCheck {
  id: string;
  label: string;
  modifier?: number | undefined;
  detail?: string | undefined;
  marker?: string | undefined;
  accessibleName?: string | undefined;
  accessibleDescription?: string | undefined;
  disabled?: boolean | undefined;
  roll: () => void;
  inspect?: (() => void) | undefined;
}

export interface SheetCheckPanel {
  id: string;
  title: string;
  eyebrow?: string | undefined;
  layout: "cards" | "rows";
  entries: readonly SheetCheck[];
  responsive?: boolean | undefined;
  help?: string[] | undefined;
  controls?:
    | readonly {
        id: string;
        label: string;
        pressed?: boolean | undefined;
        activate: () => void;
      }[]
    | undefined;
}
