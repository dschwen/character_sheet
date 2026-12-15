import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

interface Layout {
  type: string;
  labels: string[];
  opposite: number[];
  rotated: string[][][];
}

// Run the untyped module with its real Three geometry in its own package, like the polyhedra test.
const layouts = JSON.parse(
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
  import { DICE_TYPES, defaultLabels, getDieDefinition } from './src/polyhedra.js';
  import { opposedLabels, rotatedLabels } from './src/relabel.js';
  const tens = Array.from({ length: 10 }, (_, d) => String(d * 10).padStart(2, '0'));
  const layouts = [];
  for (const [type, given] of [...DICE_TYPES.map(t => [t, defaultLabels(t)]), ['d10', tens]]) {
    const { faces, vertices } = getDieDefinition(type, 1);
    const points = (type === 'd4' ? vertices : faces.map(f => f.normal)).slice(0, given.length);
    const labels = type === 'd4' ? given : opposedLabels(points, given);
    const unit = p => p.clone().normalize();
    const opposite = points.map(p => points.findIndex(q => unit(p).dot(unit(q)) < -0.9999));
    const rotated = points.map((_, index) => labels.map(label => rotatedLabels(points, labels, index, label)));
    layouts.push({ type, labels, opposite, rotated });
  }
  console.log(JSON.stringify(layouts));
`,
    ],
    { cwd: new URL("..", import.meta.url), encoding: "utf8" },
  ),
) as Layout[];

const value = (label: string) => Number(label);

describe("relabeling a die by rotation", () => {
  it.each(layouts.map((layout) => [layout.type + " " + layout.labels.join(","), layout] as const))(
    "%s puts every value on every face and keeps the layout",
    (_, { type, labels, opposite, rotated }) => {
      const pairSums = (layout: string[]) =>
        layout.flatMap((label, i) => {
          const other = opposite[i];
          return other === undefined || other < 0
            ? []
            : [value(label) + value(layout[other] ?? "")];
        });
      const original = new Set(pairSums(labels));
      // Opposite faces add up to the lowest plus the highest value: 7 on a d6, 21 on a d20.
      const values = labels.map(value);
      if (type !== "d4")
        expect(original).toEqual(new Set([Math.min(...values) + Math.max(...values)]));
      rotated.forEach((byLabel, index) => {
        byLabel.forEach((layout, labelIndex) => {
          expect(layout[index]).toBe(labels[labelIndex]);
          expect([...layout].sort()).toEqual([...labels].sort());
          expect(new Set(pairSums(layout))).toEqual(original);
        });
      });
    },
  );
});
