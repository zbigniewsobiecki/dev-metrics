export function formatJson(envelope: unknown): string {
  return JSON.stringify(envelope, null, 2);
}
