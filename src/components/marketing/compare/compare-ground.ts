import type { CSSProperties } from "react";

/** The drafting sheet the compare tops sit on: the hero's 12px and 96px grid. */
export const PAPER: CSSProperties = {
  backgroundColor: "#eceae3",
  backgroundImage: [
    "linear-gradient(rgba(9,9,9,0.065) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.065) 1px, transparent 1px)",
    "linear-gradient(rgba(9,9,9,0.025) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.025) 1px, transparent 1px)",
  ].join(","),
  backgroundSize: "96px 96px, 96px 96px, 12px 12px, 12px 12px",
  backgroundPosition: "center top",
};
export const INK: CSSProperties = { backgroundColor: "#090909" };
