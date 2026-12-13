import { useLayoutEffect, useState } from "react";
import { useLocation } from "react-router-dom";

// Store presentation state only, keyed by history entry. Never cache API payloads.
const entries = new Map<string, unknown>();
export function useEntryState<T>(field: string, initial: T) {
  const { key } = useLocation();
  const id = key + ":" + field;
  const [value, set] = useState<T>(() => (entries.has(id) ? (entries.get(id) as T) : initial));
  useLayoutEffect(() => {
    entries.set(id, value);
    if (entries.size > 120) entries.delete(entries.keys().next().value!);
  }, [id, value]);
  return [value, set] as const;
}
