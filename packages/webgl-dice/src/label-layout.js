// Lengths are shares of the side of a label's texture at its normal size.
const NORMAL_FONT = 0.45;
const NORMAL_RADIUS = 0.45;
const LINE_HEIGHT = 1.05;
const HALF_GLYPH = 0.36;
/** How far a label may grow before it leaves the inscribed circle of a d20 face. */
const LARGEST_SCALE = 1.4;

/** Fills lines with words up to a width. */
function wrap(words, width, measure) {
  const lines = [];
  for (const word of words) {
    const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && measure(longer) <= width) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

/** The radius of the circle around centered lines, in font sizes. */
function radiusOf(lines, measure) {
  const middle = (lines.length - 1) / 2;
  return Math.max(
    ...lines.map((line, index) =>
      Math.hypot(measure(line) / 2, Math.abs(index - middle) * LINE_HEIGHT + HALF_GLYPH),
    ),
  );
}

/**
 * Breaks a label between words so that its letters are as large as possible on the face.
 * `measure` gives the width of a text in font sizes. `font` and `lineHeight` are shares of the
 * texture, and `scale` enlarges the plane of a label that does not fit at the normal size.
 */
export function layoutLabel(text, measure) {
  const words = String(text).trim().split(/\s+/);
  const widths = words.flatMap((_, start) =>
    words.slice(start).map((_, length) => measure(words.slice(start, start + length + 1).join(' '))),
  );
  let best;
  for (const width of [...new Set(widths)].sort((a, b) => b - a)) {
    const lines = wrap(words, width, measure);
    const radius = radiusOf(lines, measure);
    const font = Math.min(NORMAL_FONT, (NORMAL_RADIUS * LARGEST_SCALE) / radius);
    if (!best || font > best.font) best = { lines, font, radius };
  }
  const scale = Math.max(1, (best.font * best.radius) / NORMAL_RADIUS);
  const font = best.font / scale;
  return { lines: best.lines, font, lineHeight: font * LINE_HEIGHT, scale };
}
