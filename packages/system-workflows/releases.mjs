import { isRecord } from "./expression.mjs";

/**
 * Applies one release's changes to the definition built by earlier releases. Objects merge, null
 * removes, and anything else replaces. An expression or item of another `kind` replaces the whole
 * value. An object changes a list by entry ID, field path or position. A new entry goes last
 * unless `$after` names the entry before it.
 * @param {unknown} base @param {unknown} patch @returns {unknown}
 */
export function applyPatch(base, patch) {
  if (!isRecord(patch)) return patch;
  if (Array.isArray(base)) return patchList(base, patch);
  if (!isRecord(base) || (patch.kind !== undefined && patch.kind !== base.kind)) return patch;
  /** @type {[string, unknown][]} */
  const changed = Object.entries(patch).map(([key, change]) => [
    key,
    change === null ? null : applyPatch(base[key], change),
  ]);
  return Object.fromEntries(
    Object.entries({ ...base, ...Object.fromEntries(changed) }).filter(
      ([, value]) => value !== null,
    ),
  );
}

/** @param {readonly unknown[]} base @param {Record<string, unknown>} patch */
function patchList(base, patch) {
  const next = [...base];
  /** @param {unknown} key */
  const find = (key) =>
    next.findIndex((entry) => isRecord(entry) && (entry.id === key || entry.path === key));
  for (const [key, change] of Object.entries(patch)) {
    const index = /^\d+$/.test(key) && find(key) < 0 ? Number(key) : find(key);
    if (index >= 0 && index < next.length) {
      if (change === null) next.splice(index, 1);
      else next[index] = applyPatch(next[index], change);
      continue;
    }
    if (index === next.length) {
      next.push(change);
      continue;
    }
    const { $after, ...entry } = isRecord(change) ? change : {};
    if (index >= 0 || (entry.id !== key && entry.path !== key))
      throw new Error(`A release changes the unknown entry ${key}.`);
    const previous = $after === undefined ? next.length - 1 : find($after);
    if ($after !== undefined && previous < 0)
      throw new Error(`A release places ${key} after an unknown entry.`);
    next.splice(previous + 1, 0, entry);
  }
  return next;
}

/** The complete definition after each release, oldest first.
 * @param {readonly { version: string, files: readonly string[] }[]} releases
 * @param {(file: string) => unknown} read */
export function composeReleases(releases, read) {
  /** @type {unknown} */
  let definition = {};
  return releases.map(({ version, files }) => {
    for (const file of files) definition = applyPatch(definition, read(file));
    return { version, definition };
  });
}
