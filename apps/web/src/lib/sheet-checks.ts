export interface SheetCheck {
  id: string;
  label: string;
  modifier?: number | undefined;
  detail?: string | undefined;
  marker?: string | undefined;
  accessibleName?: string | undefined;
  accessibleDescription?: string | undefined;
  disabled?: boolean;
  roll: () => void;
  inspect?: () => void;
}

export interface SheetCheckPanel {
  id: string;
  title: string;
  eyebrow?: string;
  layout: "cards" | "rows";
  entries: readonly SheetCheck[];
  responsive?: boolean;
  help?: string[];
  controls?: readonly {
    id: string;
    label: string;
    pressed?: boolean;
    activate: () => void;
  }[];
}
