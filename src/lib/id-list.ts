/** The ids in a pasted list, one per line. A comma or a space can be part of an id, so splitting on those could hit someone else. */
export const idsIn = (text: string) => [...new Set(text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
