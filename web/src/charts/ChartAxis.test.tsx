import { describe, expect, it } from 'vitest';
import { axisTickStyle, AXIS_LINE_STYLE, GRID_STROKE_DASHARRAY } from './ChartAxis';

describe('ChartAxis shared style contract', () => {
  it('axisTickStyle returns a style object with muted text token', () => {
    const style = axisTickStyle();
    expect(style.fill).toContain('--color-text-muted');
  });

  it('axisTickStyle uses the mono font family token', () => {
    const style = axisTickStyle();
    expect(style.fontFamily).toContain('--font-mono');
  });

  it('axisTickStyle uses the xs font size', () => {
    const style = axisTickStyle();
    expect(style.fontSize).toContain('--font-size-xs');
  });

  it('AXIS_LINE_STYLE uses the border token', () => {
    expect(AXIS_LINE_STYLE.stroke).toContain('--color-border');
  });

  it('GRID_STROKE_DASHARRAY is a short dash pattern', () => {
    expect(GRID_STROKE_DASHARRAY).toMatch(/^\d+\s+\d+$/);
  });
});
