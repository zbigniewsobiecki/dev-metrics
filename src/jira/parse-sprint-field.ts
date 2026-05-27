export interface SprintRef {
  id: number;
  name: string;
  state?: string;
}

/**
 * Jira's Sprint custom field has two historical shapes:
 *  - Legacy: array of Java-toString'd strings like:
 *      'com.atlassian.greenhopper.service.sprint.Sprint@abc[id=5,...,name=Sprint 1,...]'
 *  - Modern: array of objects: [{ id, name, state, ... }]
 *
 * Defensive parser handles both.
 */
export function parseSprintField(value: unknown): SprintRef[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) return [];
  const out: SprintRef[] = [];
  for (const item of value) {
    if (item && typeof item === 'object' && 'id' in item) {
      const o = item as { id: number; name: string; state?: string };
      if (typeof o.id === 'number' && typeof o.name === 'string') {
        out.push({ id: o.id, name: o.name, state: o.state });
      }
      continue;
    }
    if (typeof item === 'string') {
      const idM = item.match(/id=(\d+)/);
      const nameM = item.match(/name=([^,\]]+)/);
      const stateM = item.match(/state=([A-Z]+)/);
      if (idM?.[1] && nameM?.[1]) {
        out.push({
          id: Number(idM[1]),
          name: nameM[1],
          state: stateM?.[1]?.toLowerCase(),
        });
      }
    }
  }
  return out;
}
