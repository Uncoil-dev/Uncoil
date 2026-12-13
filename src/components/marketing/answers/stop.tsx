/** The yellow full stop with a hard ink shadow that ends every pixel headline on the site. */
export function Stop({ mark = "." }: { mark?: string }) {
  return <span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">{mark}</span>;
}
