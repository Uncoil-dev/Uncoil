/** Checkbox filters travel as comma-separated, individually URI-encoded values: `modelId=a,b%2Cc`. */
export function facetValues(raw: string | null) {
  if (!raw) return undefined;
  const values = raw.split(",").map((part) => { try { return decodeURIComponent(part).slice(0, 200); } catch { return ""; } }).filter(Boolean);
  return values.length ? [...new Set(values)].slice(0, 50) : undefined;
}
