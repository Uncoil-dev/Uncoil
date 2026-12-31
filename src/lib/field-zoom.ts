const LIMIT = "maximum-scale=1";

/** iPhones and iPads. An iPad says it is a Mac, but no Mac has a touch screen. */
export function isAppleTouch(userAgent: string, touchPoints: number) {
  return /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes("Macintosh") && touchPoints > 1);
}

/** The viewport text while a field is being tapped (limited), or as the page shipped it. */
export function viewportContent(content: string, limited: boolean) {
  const parts = content.split(",").map((part) => part.trim()).filter((part) => part && !part.startsWith("maximum-scale"));
  return [...parts, ...(limited ? [LIMIT] : [])].join(", ");
}
