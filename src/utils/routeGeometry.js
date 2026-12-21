/**
 * Geometry helpers for cleanly straightened, uniformly spaced navigation paths.
 */

/**
 * Snap a polyline's near-horizontal and near-vertical segments to exact 90-degree
 * orthogonal lines so corridor routes never look slanted or wobbly.
 *
 * @param {Array<{x: number, y: number}>} points
 * @param {number} [maxDrift=35] Maximum perpendicular drift (in map units) to snap
 * @returns {Array<{x: number, y: number}>}
 */
export function snapOrthogonalPath(points, maxDrift = 35) {
  if (!Array.isArray(points) || points.length < 2) {
    return Array.isArray(points) ? points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })) : [];
  }

  const snapped = [{ x: Math.round(points[0].x), y: Math.round(points[0].y) }];

  for (let i = 1; i < points.length; i++) {
    const prev = snapped[snapped.length - 1];
    const curr = { x: Math.round(points[i].x), y: Math.round(points[i].y) };
    const dx = Math.abs(curr.x - prev.x);
    const dy = Math.abs(curr.y - prev.y);

    // Skip zero-length duplicate points
    if (dx === 0 && dy === 0) continue;

    if (dy <= dx && dy <= maxDrift) {
      // Nearly horizontal -> lock Y to previous point
      snapped.push({ x: curr.x, y: prev.y });
    } else if (dx < dy && dx <= maxDrift) {
      // Nearly vertical -> lock X to previous point
      snapped.push({ x: prev.x, y: curr.y });
    } else {
      snapped.push(curr);
    }
  }

  // Collapse consecutive collinear points (e.g. A -> B -> C all on same X or Y)
  const simplified = [snapped[0]];
  for (let i = 1; i < snapped.length - 1; i++) {
    const a = simplified[simplified.length - 1];
    const b = snapped[i];
    const c = snapped[i + 1];
    const sameX = a.x === b.x && b.x === c.x;
    const sameY = a.y === b.y && b.y === c.y;
    if (!sameX && !sameY) {
      simplified.push(b);
    }
  }
  if (snapped.length > 1) {
    simplified.push(snapped[snapped.length - 1]);
  }

  return simplified;
}

/**
 * Snap single-path or multi-path route_points data.
 *
 * @param {Array} routePoints
 * @param {number} [maxDrift=35]
 */
export function snapRoutes(routePoints, maxDrift = 35) {
  if (!Array.isArray(routePoints) || routePoints.length === 0) return routePoints;
  if (Array.isArray(routePoints[0])) {
    return routePoints.map((path) => snapOrthogonalPath(path, maxDrift));
  }
  return snapOrthogonalPath(routePoints, maxDrift);
}

/**
 * Sample evenly spaced points along a 2D polyline so navigation dots have
 * uniform spacing and never double up at corners.
 *
 * @param {Array<{x: number, y: number}>} points
 * @param {number} [step=18] Distance between consecutive dots in map units
 * @returns {Array<{x: number, y: number}>}
 */
export function sampleUniformPath(points, step = 18) {
  if (!Array.isArray(points) || points.length === 0) return [];
  if (points.length === 1) return [{ x: points[0].x, y: points[0].y }];

  const result = [{ x: points[0].x, y: points[0].y }];
  let carry = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen === 0) continue;

    let dist = step - carry;
    while (dist <= segLen) {
      const t = dist / segLen;
      result.push({
        x: start.x + dx * t,
        y: start.y + dy * t,
      });
      dist += step;
    }
    carry = segLen - (dist - step);
  }

  // Always include the exact final endpoint if it's not already right next to the last dot
  const last = result[result.length - 1];
  const end = points[points.length - 1];
  if (Math.hypot(end.x - last.x, end.y - last.y) > step * 0.4) {
    result.push({ x: end.x, y: end.y });
  }

  return result;
}

/**
 * Smoothly round 90-degree corners of a 2D polyline using quadratic Bezier fillets
 * so 3D wayfinding ribbons curve gracefully around corridor turns.
 *
 * @param {Array<{x: number, y: number}>} points
 * @param {number} [radius=18] Desired corner fillet radius in map units
 * @param {number} [arcSteps=6] Number of curve subdivisions per corner
 * @returns {Array<{x: number, y: number}>}
 */
export function roundPathCorners(points, radius = 18, arcSteps = 6) {
  if (!Array.isArray(points) || points.length < 3) {
    return Array.isArray(points) ? points.slice() : [];
  }

  const out = [{ x: points[0].x, y: points[0].y }];

  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const len1 = Math.hypot(dx1, dy1);

    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len2 = Math.hypot(dx2, dy2);

    const r = Math.min(radius, len1 * 0.42, len2 * 0.42);
    if (r < 2) {
      out.push({ x: curr.x, y: curr.y });
      continue;
    }

    const sx = curr.x - (dx1 / len1) * r;
    const sy = curr.y - (dy1 / len1) * r;
    const ex = curr.x + (dx2 / len2) * r;
    const ey = curr.y + (dy2 / len2) * r;

    for (let step = 0; step <= arcSteps; step++) {
      const t = step / arcSteps;
      const inv = 1 - t;
      out.push({
        x: inv * inv * sx + 2 * inv * t * curr.x + t * t * ex,
        y: inv * inv * sy + 2 * inv * t * curr.y + t * t * ey,
      });
    }
  }

  const last = points[points.length - 1];
  out.push({ x: last.x, y: last.y });
  return out;
}

/**
 * Compute total Euclidean length of a 2D polyline in map units.
 *
 * @param {Array<{x: number, y: number}>} points
 * @returns {number}
 */
export function computePathLength(points) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}


