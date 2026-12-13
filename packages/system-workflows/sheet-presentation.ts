export interface SheetRollBlock {
  type: "roll-cards" | "roll-rows";
  entries: readonly { id: string; label?: string | undefined; detail?: string | undefined }[];
  masteryPath?: string | undefined;
  expertisePath?: string | undefined;
}

export type SheetViewBlock =
  | SheetRollBlock
  | {
      type: "projection";
      source: string;
      presentation?: undefined | { listClass?: string | undefined; rowClass?: string | undefined };
    }
  | { type: "text"; text: string; when?: never }
  | { type: "resources"; ids: readonly string[] };

export interface SheetView {
  id: string;
  label: string;
  columns?: "two" | "three" | undefined;
  panels: readonly (
    | string
    | {
        id: string;
        title: string;
        wide?: boolean | undefined;
        blocks: readonly SheetViewBlock[];
      }
  )[];
}
