type Contact = { name: string; email: string };

// The contact browser test generates a different reserved address on each run.
export function isBrowserProbe({ name, email }: Contact) {
  return name === "Browser Test" && /^lead-\d{13}@example\.com$/i.test(email);
}

export async function inboxRows<T extends Contact>(source: AsyncIterable<T>, limit: number) {
  const rows: T[] = [];
  for await (const row of source) {
    if (isBrowserProbe(row)) continue;
    rows.push(row);
    if (rows.length === limit) break;
  }
  return rows;
}
