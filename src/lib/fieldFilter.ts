export function filterFields<T extends Record<string, unknown>>(
  data: T,
  allowedFields: string[] | null | undefined,
): Partial<T> {
  if (!allowedFields) return data;
  const filtered: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in data) {
      filtered[field] = data[field];
    }
  }
  // Always include id
  if ("id" in data) filtered.id = data.id;
  return filtered as Partial<T>;
}
