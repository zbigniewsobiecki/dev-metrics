import type { SpaceDimension } from '../../../metrics/registry.js';

export function formatSpaceBadge(dims: SpaceDimension[]): string {
  return dims.join('·');
}
