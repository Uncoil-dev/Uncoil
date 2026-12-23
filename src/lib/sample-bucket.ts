/**
 * The number from 0 to 1 that the SDKs compute from a run id. An SDK with a sample rate keeps a run only when this
 * number is below the rate. Must stay equal to `sampleBucket` in the TypeScript SDK and `sample_bucket` in Python.
 */
export function sampleBucket(runId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < runId.length; i++) hash = Math.imul(hash ^ runId.charCodeAt(i), 16777619);
  return (hash >>> 0) / 4294967296;
}
