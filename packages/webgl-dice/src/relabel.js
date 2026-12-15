const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const scale = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const sum = (...vs) => vs.reduce((a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }));
const unit = a => scale(a, 1 / Math.sqrt(dot(a, a)));
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** An orthonormal frame whose first axis is u and whose second lies in the plane of u and v. */
function frame(u, v) {
  const second = unit(sum(v, scale(u, -dot(u, v))));
  return [u, second, cross(u, second)];
}

/**
 * Turns the whole label layout of a die by one of its rotational symmetries, so that the face
 * (or, on a d4, the vertex) at `index` shows `label`. Every label moves together, so opposite faces
 * keep their sums and neighbors stay neighbors. `points` are the face normals, or the d4 vertices.
 */
export function rotatedLabels(points, labels, index, label) {
  const from = labels.indexOf(label);
  if (from < 0) throw new Error(`The die has no face labeled ${label}`);
  const directions = points.map(unit);
  const source = directions[from];
  const target = directions[index];
  const reference = directions.findIndex(d => Math.abs(dot(d, source)) < 0.999);
  const angle = dot(source, directions[reference]);
  const sourceFrame = frame(source, directions[reference]);
  for (const candidate of directions) {
    if (Math.abs(dot(target, candidate) - angle) > 1e-4) continue;
    const targetFrame = frame(target, candidate);
    const rotate = p => sum(...sourceFrame.map((axis, i) => scale(targetFrame[i], dot(axis, p))));
    const result = new Array(labels.length);
    const symmetric = directions.every((direction, k) => {
      const turned = rotate(direction);
      const m = directions.findIndex(d => dot(d, turned) > 0.9999);
      if (m < 0 || result[m] !== undefined) return false;
      result[m] = labels[k];
      return true;
    });
    if (symmetric) return result;
  }
  throw new Error(`No rotation of the die puts ${label} on face ${index}`);
}

/**
 * Places ascending labels so that opposite faces add up to the same total, as on real dice:
 * each pair of opposite faces takes the lowest and the highest label still unused.
 * Dice without opposite faces, such as the d4, keep their labels.
 */
export function opposedLabels(points, labels) {
  const directions = points.map(unit);
  const result = new Array(labels.length);
  let pair = 0;
  for (let i = 0; i < directions.length; i++) {
    if (result[i] !== undefined) continue;
    const j = directions.findIndex(d => dot(d, directions[i]) < -0.9999);
    if (j < 0 || result[j] !== undefined) return [...labels];
    result[i] = labels[pair];
    result[j] = labels[labels.length - 1 - pair];
    pair += 1;
  }
  return result;
}
