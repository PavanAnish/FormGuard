export interface Point2D {
  x: number;
  y: number;
  visibility?: number;
  presence?: number;
}

export interface AngleOptions {
  minConfidence?: number;
  /** Width divided by height, used to turn normalized coordinates into pixel proportions. */
  aspectRatio?: number;
}

export function landmarkConfidence(point: Point2D | undefined): number {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return 0;
  const confidenceValues = [point.visibility, point.presence]
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
    .map((value) => Math.min(1, Math.max(0, value)));
  return confidenceValues.length ? Math.min(...confidenceValues) : 0;
}

/** Returns the angle at B for A-B-C, or null when coordinates/confidence are unusable. */
export function calculateAngle(
  a: Point2D | undefined,
  b: Point2D | undefined,
  c: Point2D | undefined,
  options: AngleOptions = {},
): number | null {
  const minConfidence = options.minConfidence ?? 0.5;
  const aspectRatio = options.aspectRatio ?? 1;
  if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) return null;
  if ([a, b, c].some((point) => landmarkConfidence(point) < minConfidence)) return null;
  if (!a || !b || !c) return null;

  const ax = (a.x - b.x) * aspectRatio;
  const ay = a.y - b.y;
  const cx = (c.x - b.x) * aspectRatio;
  const cy = c.y - b.y;
  const aLength = Math.hypot(ax, ay);
  const cLength = Math.hypot(cx, cy);
  const denominator = aLength * cLength;
  if (!Number.isFinite(denominator) || denominator <= Number.EPSILON) return null;

  const cosine = (ax * cx + ay * cy) / denominator;
  if (!Number.isFinite(cosine)) return null;
  const clampedCosine = Math.min(1, Math.max(-1, cosine));
  return Math.acos(clampedCosine) * (180 / Math.PI);
}
