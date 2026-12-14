export interface LabelLayout {
  lines: string[];
  font: number;
  lineHeight: number;
  scale: number;
}

export function layoutLabel(text: string, measure: (text: string) => number): LabelLayout;
