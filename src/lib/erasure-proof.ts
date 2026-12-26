export type ErasureRecord = { projectId: string; kind: string; subjectHash: string; runs: number; steps: number; started?: boolean };

/** The text the web server signs when a deletion starts and again when it is done, so Convex can mark the audit entry as confirmed. */
export function erasureProofText({ projectId, kind, subjectHash, runs, steps, started }: ErasureRecord) {
  return JSON.stringify(["erasure-record", projectId, kind, subjectHash, runs, steps, started ? "started" : "done"]);
}
