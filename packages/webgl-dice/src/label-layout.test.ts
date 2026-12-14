import { describe, expect, it } from "vitest";
import { layoutLabel } from "./label-layout.js";

// Every letter is 0.6 font sizes wide.
const measure = (text: string) => text.length * 0.6;
const layout = (text: string) => layoutLabel(text, measure);

describe("die label layout", () => {
  it.each(["1", "20", "00"])("keeps the number %s at the normal size", (text) => {
    expect(layout(text)).toMatchObject({ lines: [text], font: 0.45, scale: 1 });
  });

  it("breaks between words when that makes the letters larger", () => {
    expect(layout("CRITICAL HIT").lines).toEqual(["CRITICAL", "HIT"]);
    expect(layout("You hit it hard").lines.length).toBeGreaterThan(1);
    expect(layout("  a \n b ").lines).toEqual(["a b"]);
  });

  it("shrinks one long word instead of breaking it", () => {
    const { lines, font, scale } = layout("Extraordinary");
    expect(lines).toEqual(["Extraordinary"]);
    expect(font).toBeLessThan(0.2);
    expect(scale).toBeCloseTo(1.4);
  });

  it.each(["CRITICAL HIT", "Extraordinary", "a b c d e f g h i j k l", "Oh no not again please"])(
    "keeps every line of %s inside the face",
    (text) => {
      const { lines, font, lineHeight } = layout(text);
      expect(lines.join(" ")).toBe(text);
      lines.forEach((line, index) => {
        const height = Math.abs(index - (lines.length - 1) / 2) * lineHeight + font * 0.36;
        expect(Math.hypot((measure(line) * font) / 2, height)).toBeLessThanOrEqual(0.4501);
      });
    },
  );
});
