export type EffectMagnitude = "negligible" | "small" | "medium" | "large";

export interface ComparisonInference {
  readonly diff: number;
  readonly se: number;
  readonly tStat: number | null;
  readonly df: number;
  readonly pValue: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly hedgesG: number | null;
  readonly magnitude: EffectMagnitude | null;
  readonly nBaseline: number;
  readonly nCondition: number;
  readonly smallSample: boolean;
}

const LANCZOS_G = 7;
const LANCZOS_COEFFS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
] as const;

function logGamma(z: number): number {
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm = z - 1;
  let x = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) {
    x += (LANCZOS_COEFFS[i] ?? 0) / (zm + i);
  }
  const t = zm + LANCZOS_G + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

function betacf(a: number, b: number, x: number): number {
  const maxIter = 200;
  const eps = 1e-12;
  const fpMin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

function betainc(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

function twoTailedP(absT: number, df: number): number {
  if (!Number.isFinite(absT) || !Number.isFinite(df) || df <= 0) return 1;
  if (absT === 0) return 1;
  const x = df / (df + absT * absT);
  const p = betainc(df / 2, 0.5, x);
  return Math.min(1, Math.max(0, p));
}

function tCritical95(df: number): number {
  let lo = 0;
  let hi = 2;
  while (hi < 1e6 && twoTailedP(hi, df) > 0.05) {
    hi *= 2;
  }
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (twoTailedP(mid, df) > 0.05) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function magnitudeOf(g: number | null): EffectMagnitude | null {
  if (g === null || !Number.isFinite(g)) return null;
  const abs = Math.abs(g);
  if (abs < 0.2) return "negligible";
  if (abs < 0.5) return "small";
  if (abs < 0.8) return "medium";
  return "large";
}

/**
 * Computes two-tailed Welch's t-test, 95% confidence interval for (condition - baseline),
 * and bias-corrected Hedges' g effect size from summary statistics.
 */
export function computeWelchComparison(
  baseline: { readonly mean: number; readonly stdDev: number | null; readonly n: number },
  condition: { readonly mean: number; readonly stdDev: number | null; readonly n: number },
): ComparisonInference | null {
  const n1 = Math.floor(baseline.n);
  const n2 = Math.floor(condition.n);
  if (!Number.isSafeInteger(n1) || !Number.isSafeInteger(n2) || n1 < 2 || n2 < 2) return null;
  if (baseline.stdDev === null || condition.stdDev === null) return null;
  if (
    !Number.isFinite(baseline.mean) ||
    !Number.isFinite(condition.mean) ||
    !Number.isFinite(baseline.stdDev) ||
    !Number.isFinite(condition.stdDev) ||
    baseline.stdDev < 0 ||
    condition.stdDev < 0
  )
    return null;

  const s1 = baseline.stdDev;
  const s2 = condition.stdDev;
  const diff = condition.mean - baseline.mean;
  const v1 = (s1 * s1) / n1;
  const v2 = (s2 * s2) / n2;
  const vSum = v1 + v2;
  const se = Math.sqrt(vSum);
  if (!Number.isFinite(diff) || !Number.isFinite(se)) return null;
  const smallSample = Math.min(n1, n2) < 5;

  // Averaging a constant can leave a spread of a few ulps, which is not sampling variance.
  const scale = Math.max(Math.abs(baseline.mean), Math.abs(condition.mean));
  const rounding = 10 * Number.EPSILON * scale;
  if (se <= rounding) {
    const identical = Math.abs(diff) <= rounding;
    return {
      diff: identical ? 0 : diff,
      se: 0,
      tStat: identical ? 0 : null,
      df: n1 + n2 - 2,
      pValue: identical ? 1 : 0,
      ciLow: identical ? 0 : diff,
      ciHigh: identical ? 0 : diff,
      hedgesG: identical ? 0 : null,
      magnitude: identical ? "negligible" : null,
      nBaseline: n1,
      nCondition: n2,
      smallSample,
    };
  }

  // Variance shares instead of squared variances, which overflow or underflow at extreme scales.
  const share = v1 / vSum;
  const df = 1 / (share ** 2 / (n1 - 1) + (1 - share) ** 2 / (n2 - 1));
  const tStat = diff / se;
  const pValue = twoTailedP(Math.abs(tStat), df);
  const tCrit = tCritical95(df);
  const ciLow = diff - tCrit * se;
  const ciHigh = diff + tCrit * se;

  const pooledDf = n1 + n2 - 2;
  const sPooled = Math.sqrt(((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / pooledDf);
  const jFactor = pooledDf > 0 ? 1 - 3 / (4 * pooledDf - 1) : 1;
  const hedgesG = sPooled > 0 ? (diff / sPooled) * jFactor : null;

  return {
    diff,
    se,
    tStat,
    df,
    pValue,
    ciLow,
    ciHigh,
    hedgesG,
    magnitude: magnitudeOf(hedgesG),
    nBaseline: n1,
    nCondition: n2,
    smallSample,
  };
}

export function formatPValue(p: number): string {
  if (!(p >= 0 && p <= 1)) return "-";
  if (p < 0.001) return "< 0.001";
  if (p < 0.01) return p.toFixed(3);
  return p.toFixed(2);
}

export function formatWelchP(p: number): string {
  const value = formatPValue(p);
  return value.startsWith("<") ? `Welch p ${value}` : `Welch p = ${value}`;
}
