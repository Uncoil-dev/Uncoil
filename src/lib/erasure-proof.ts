export type ErasureRecord = { projectId: string; kind: string; subjectHash: string; runs: number; steps: number };

/** The text the web server signs after a deletion has finished, so Convex can tell its audit entry from one an admin sent by hand. */
export function erasureProofText({ projectId, kind, subjectHash, runs, steps }: ErasureRecord) {
  return JSON.stringify(["erasure-record", projectId, kind, subjectHash, runs, steps]);
}
