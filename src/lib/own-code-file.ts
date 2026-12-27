// Frames of packages, the runtime, the standard library and bundler output, in a JavaScript or a Python stack trace.
const FOREIGN = /node_modules|\bnode:|site-packages|dist-packages|[\\/]lib[\\/]python\d|[\\/]Lib[\\/]|<[^>]*>|webpack|turbopack|[\\/]\.next[\\/]|[\\/]\.vercel[\\/]|\[native code\]|\[eval\]|[\\/]chunks?[\\/]/;
const MAX_NAME = 60;

/**
 * The name of the file in the agent's own code where a step failed, without its folder. JavaScript lists the newest
 * call first and Python lists it last. Empty when no frame is clearly the agent's own.
 */
export function ownCodeFile(stackTrace: string | undefined): string {
  const text = (stackTrace ?? "").slice(0, 20_000);
  const python = [...text.matchAll(/^[ \t]*File "([^"\n]{1,400})", line \d+/gm)].map((match) => match[1]).reverse();
  const frames = python.length ? python : [...text.matchAll(/^[ \t]*at (?:[^\n]{0,200}?\()?([^\n()]{1,400}?):\d+(?::\d+)?\)?[ \t\r]*$/gm)].map((match) => match[1]);
  const file = frames.find((frame) => !FOREIGN.test(frame))?.split(/[\\/]/).at(-1)?.split("?")[0] ?? "";
  return /^[\w.@+-]+\.\w{1,5}$/.test(file) && file.length <= MAX_NAME ? file : "";
}
