import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  BrandMark,
  DocsIcon,
  ErrorIcon,
  ExternalLinkIcon,
  InfoIcon,
  RefreshIcon,
  WarningIcon,
} from './index';

describe('icons', () => {
  it('InfoIcon renders an SVG with default 16px size', () => {
    const { container } = render(<InfoIcon />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('width')).toBe('16');
    expect(svg?.getAttribute('height')).toBe('16');
  });

  it('icons accept a size prop', () => {
    const { container } = render(<WarningIcon size={24} />);
    expect(container.querySelector('svg')?.getAttribute('width')).toBe('24');
  });

  it('all function icons render with aria-hidden (decorative)', () => {
    for (const Icon of [InfoIcon, WarningIcon, ErrorIcon, DocsIcon, ExternalLinkIcon, RefreshIcon]) {
      const { container } = render(<Icon />);
      expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('BrandMark renders a named SVG with role="img" and aria-label', () => {
    const { container } = render(<BrandMark />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('dev-metrics');
  });

  it('icons use currentColor so callsite CSS drives the hue', () => {
    const { container } = render(<InfoIcon />);
    expect(container.querySelector('svg')?.getAttribute('stroke')).toBe('currentColor');
  });
});
