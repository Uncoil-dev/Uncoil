/** A module that is part of Node.js. An app bundled into an ES module has no `require`, so Node.js itself is asked first. `load` is for versions and runtimes that cannot tell. */
export function builtin<T>(name: string, load: () => T): T {
  return ((typeof process !== "undefined" ? process.getBuiltinModule?.(name) : undefined) as T | undefined) ?? load();
}
