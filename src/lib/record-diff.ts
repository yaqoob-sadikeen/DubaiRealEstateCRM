// Pure helper (no server imports) so it can be unit tested.

/** Field-by-field differences between two records (only the listed fields). */
export function diff<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
  fields: readonly (keyof T)[],
): Record<string, [unknown, unknown]> {
  const normalise = (value: unknown) =>
    value instanceof Date ? value.toISOString() : value === undefined ? null : value
  const changes: Record<string, [unknown, unknown]> = {}
  for (const field of fields) {
    if (!(field in after)) continue
    const a = normalise(before[field])
    const b = normalise(after[field])
    if (JSON.stringify(a) !== JSON.stringify(b)) changes[String(field)] = [a, b]
  }
  return changes
}
