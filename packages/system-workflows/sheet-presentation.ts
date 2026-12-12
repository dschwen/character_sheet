export interface SheetRollBlock {
  type: "roll-cards" | "roll-rows";
  entries: readonly { id: string; label?: string; detail?: string }[];
  masteryPath?: string;
}

export type SheetViewBlock =
  | SheetRollBlock
  | { type: "projection"; source: string; presentation?: { listClass?: string; rowClass?: string } }
  | { type: "text"; text: string; when?: never }
  | { type: "resources"; ids: readonly string[] };

export interface SheetView {
  id: string;
  label: string;
  columns?: "two" | "three";
  panels: readonly (
    | string
    | {
        id: string;
        title: string;
        wide?: boolean;
        blocks: readonly SheetViewBlock[];
      }
  )[];
}
