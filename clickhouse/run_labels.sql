-- Table layout for the run_labels table in ClickHouse: one failure label per finished run.
-- A newer row for the same run (a rule change or a later pass) replaces the older one on merge,
-- so reads use FINAL or argMax(..., updatedAt).
-- `steps` is how many stored steps the label was made from; a run with more than that is labelled again.
CREATE TABLE IF NOT EXISTS run_labels
(
    `projectId` String,
    `runId` String,
    `createdAt` DateTime,
    `environment` String DEFAULT '',
    `release` String DEFAULT '',
    `endUserId` String DEFAULT '',
    `sessionId` String DEFAULT '',
    `status` LowCardinality(String),
    `failureType` LowCardinality(String) DEFAULT '',
    `failureSource` LowCardinality(String) DEFAULT 'rules',
    `evidenceSpanId` String DEFAULT '',
    `evidence` String DEFAULT '',
    `frustrated` UInt8 DEFAULT 0,
    `replied` UInt8 DEFAULT 0,
    `costUsd` Float64 DEFAULT 0,
    `wastedAfterFailureUsd` Float64 DEFAULT 0,
    `timeToFailMs` UInt32 DEFAULT 0,
    `classifierVersion` UInt16 DEFAULT 1,
    `steps` UInt32 DEFAULT 0,
    `updatedAt` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(updatedAt)
PARTITION BY toYYYYMM(createdAt)
ORDER BY (projectId, runId)
TTL createdAt + toIntervalDay(365);
