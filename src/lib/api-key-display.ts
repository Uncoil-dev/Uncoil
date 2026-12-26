interface StoredKeyParts {
  apiKeyPrefix?: string | null;
  apiKeyLast4?: string | null;
}

/** Masked ingest key for display; projects without stored key parts get a plain label instead of "undefined". */
export function maskApiKey({ apiKeyPrefix, apiKeyLast4 }: StoredKeyParts) {
  if (!apiKeyPrefix || !apiKeyLast4) return "No key issued";
  return `${apiKeyPrefix}************${apiKeyLast4}`;
}
