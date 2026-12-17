/** A panel's content, which the sheet program draws for a block of the same name. */
export interface SheetViewBlock {
  type: "projection";
  source: string;
  presentation?: undefined | { listClass?: string | undefined; rowClass?: string | undefined };
}

/** A section of a character sheet and the panels it shows. */
export interface SheetView {
  id: string;
  label: string;
  columns?: "two" | "three" | undefined;
  panels: readonly {
    id: string;
    title: string;
    wide?: boolean | undefined;
    blocks: readonly SheetViewBlock[];
  }[];
}
