import { encode } from "uqr";

/** Builds an SVG path for the QR code of `text`, drawn in the browser so the setup key never leaves the page. */
export function qrPath(text: string): { path: string; size: number } {
  const rows = encode(text, { ecc: "M", border: 0 }).data;
  let path = "";
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) { x++; continue; }
      const start = x;
      while (x < row.length && row[x]) x++;
      path += `M${start} ${y}h${x - start}v1h${-(x - start)}z`;
    }
  });
  return { path, size: rows.length };
}
