// Statistical helpers for Chart Studio (pure functions, unit-tested).

export function toNumber(value) {
  if (value === null || value === undefined || value === "") return NaN;
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  const text = String(value).trim().replace(/[,$%\s]/g, "");
  if (!text) return NaN;
  const num = Number(text);
  return Number.isFinite(num) ? num : NaN;
}

export function numericValues(values) {
  return (values || []).map(toNumber).filter((n) => Number.isFinite(n));
}

export function sum(values) {
  return numericValues(values).reduce((total, value) => total + value, 0);
}

export function mean(values) {
  const nums = numericValues(values);
  if (!nums.length) return null;
  return nums.reduce((total, value) => total + value, 0) / nums.length;
}

export function median(values) {
  const nums = numericValues(values).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

export function mode(values) {
  const map = new Map();
  let best = null;
  let bestCount = 0;
  for (const value of values || []) {
    if (value === null || value === undefined || value === "") continue;
    const key = String(value);
    const count = (map.get(key) || 0) + 1;
    map.set(key, count);
    if (count > bestCount) {
      bestCount = count;
      best = key;
    }
  }
  return bestCount > 1 ? best : null;
}

export function min(values) {
  const nums = numericValues(values);
  return nums.length ? Math.min(...nums) : null;
}

export function max(values) {
  const nums = numericValues(values);
  return nums.length ? Math.max(...nums) : null;
}

export function range(values) {
  const lo = min(values);
  const hi = max(values);
  return lo === null || hi === null ? null : hi - lo;
}

export function variance(values, sample = true) {
  const nums = numericValues(values);
  if (nums.length < (sample ? 2 : 1)) return null;
  const avg = nums.reduce((t, v) => t + v, 0) / nums.length;
  const total = nums.reduce((t, v) => t + (v - avg) ** 2, 0);
  return total / (sample ? nums.length - 1 : nums.length);
}

export function stddev(values, sample = true) {
  const v = variance(values, sample);
  return v === null ? null : Math.sqrt(v);
}

export function quantile(values, p) {
  const nums = numericValues(values).sort((a, b) => a - b);
  if (!nums.length) return null;
  const position = Math.max(0, Math.min(1, Number(p)));
  const index = (nums.length - 1) * position;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return nums[lower];
  return nums[lower] + (nums[upper] - nums[lower]) * (index - lower);
}

export function quartiles(values) {
  return { q1: quantile(values, 0.25), q2: quantile(values, 0.5), q3: quantile(values, 0.75) };
}

function pairNumbers(xs, ys) {
  const pairs = [];
  const length = Math.min((xs || []).length, (ys || []).length);
  for (let i = 0; i < length; i += 1) {
    const x = toNumber(xs[i]);
    const y = toNumber(ys[i]);
    if (Number.isFinite(x) && Number.isFinite(y)) pairs.push([x, y]);
  }
  return pairs;
}

export function covariance(xs, ys, sample = true) {
  const pairs = pairNumbers(xs, ys);
  if (pairs.length < (sample ? 2 : 1)) return null;
  const avgX = pairs.reduce((t, [x]) => t + x, 0) / pairs.length;
  const avgY = pairs.reduce((t, [, y]) => t + y, 0) / pairs.length;
  const total = pairs.reduce((t, [x, y]) => t + (x - avgX) * (y - avgY), 0);
  return total / (sample ? pairs.length - 1 : pairs.length);
}

export function correlation(xs, ys) {
  const pairs = pairNumbers(xs, ys);
  if (pairs.length < 2) return null;
  const xValues = pairs.map(([x]) => x);
  const yValues = pairs.map(([, y]) => y);
  const cov = covariance(xValues, yValues, true);
  const sx = stddev(xValues, true);
  const sy = stddev(yValues, true);
  if (!sx || !sy) return null;
  return cov / (sx * sy);
}

export function linearRegression(xs, ys) {
  const pairs = pairNumbers(xs, ys);
  if (pairs.length < 2) return null;
  const n = pairs.length;
  const avgX = pairs.reduce((t, [x]) => t + x, 0) / n;
  const avgY = pairs.reduce((t, [, y]) => t + y, 0) / n;
  let num = 0;
  let den = 0;
  for (const [x, y] of pairs) {
    num += (x - avgX) * (y - avgY);
    den += (x - avgX) ** 2;
  }
  if (den === 0) return null;
  const slope = num / den;
  const intercept = avgY - slope * avgX;
  let ssTotal = 0;
  let ssRes = 0;
  for (const [x, y] of pairs) {
    const predicted = slope * x + intercept;
    ssTotal += (y - avgY) ** 2;
    ssRes += (y - predicted) ** 2;
  }
  const r2 = ssTotal === 0 ? 1 : 1 - ssRes / ssTotal;
  return { slope, intercept, r2, n, predict: (x) => slope * x + intercept };
}

export function histogram(values, bins = 10) {
  const nums = numericValues(values);
  if (!nums.length) return { bins: [], min: 0, max: 0, width: 0 };
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const count = Math.max(1, Math.min(200, Math.trunc(bins) || 10));
  const width = hi === lo ? 1 : (hi - lo) / count;
  const buckets = Array.from({ length: count }, (_, index) => ({
    from: lo + index * width,
    to: lo + (index + 1) * width,
    count: 0
  }));
  for (const value of nums) {
    const index = Math.min(count - 1, Math.floor((value - lo) / width));
    buckets[index].count += 1;
  }
  return { bins: buckets, min: lo, max: hi, width };
}

export function aggregateValues(values, fn) {
  switch (fn) {
    case "sum":
      return sum(values);
    case "avg":
    case "mean":
      return mean(values);
    case "median":
      return median(values);
    case "min":
      return min(values);
    case "max":
      return max(values);
    case "count":
      return (values || []).filter((value) => value !== null && value !== undefined && value !== "").length;
    case "distinct":
    case "distinctCount":
      return new Set((values || []).filter((value) => value !== null && value !== undefined && value !== "").map(String)).size;
    case "stddev":
      return stddev(values);
    case "variance":
      return variance(values);
    default:
      return null;
  }
}

export function formatNumber(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  const num = Number(value);
  if (Math.abs(num) >= 1e12) return `${(num / 1e12).toFixed(2)}T`;
  if (Math.abs(num) >= 1e9) return `${(num / 1e9).toFixed(2)}B`;
  if (Math.abs(num) >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  return num.toLocaleString(undefined, { maximumFractionDigits: Math.max(0, digits) });
}

