/**
 * Gives a wrapper the name, the parameter count and the own properties of the function it stands for. Frameworks read these: a tool can
 * be known by its function's name, or carry its description on it.
 */
export function lookLike<T extends Function>(wrapper: T, original: Function): T {
  try {
    const { prototype: _prototype, arguments: _arguments, caller: _caller, ...own } = Object.getOwnPropertyDescriptors(original) as Record<PropertyKey, PropertyDescriptor>;
    Object.defineProperties(wrapper, own as PropertyDescriptorMap);
  } catch { /* a proxy that does not show its properties */ }
  return wrapper;
}
