/** Freezes a value and everything inside it, so a figure held in code cannot be changed at run time (D24). */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}
