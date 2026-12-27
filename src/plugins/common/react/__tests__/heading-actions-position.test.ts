import { afterEach, describe, expect, it, vi } from 'vitest';

import { HEADING_FOLDED_ATTRIBUTE } from '../../service/i-heading-service';
import { getHeadingActionsPosition } from '../HeadingActions/utils';

const rect = (left: number, top: number, width: number, height: number) =>
  ({ bottom: top + height, height, left, right: left + width, top, width }) as DOMRect;

describe('getHeadingActionsPosition', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (Range.prototype as Partial<Range>).getClientRects;
    document.body.innerHTML = '';
  });

  const setup = () => {
    const container = document.createElement('div');
    const heading = document.createElement('h2');
    heading.textContent = 'Summary';
    container.append(heading);
    document.body.append(container);

    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 800, 600));
    vi.spyOn(heading, 'getBoundingClientRect').mockReturnValue(rect(0, 40, 800, 32));
    // The heading text ends at x = 100 on a line from y = 40 to y = 72.
    const lines = [rect(0, 40, 100, 32)];
    Range.prototype.getClientRects = function () {
      return Object.assign(lines, { item: (index: number) => lines[index] ?? null }) as never;
    };
    return { container, heading };
  };

  it('sits right after the text of an unfolded heading', () => {
    const { container, heading } = setup();

    expect(getHeadingActionsPosition(heading, container)).toEqual({ left: 100, top: 56 });
  });

  // Regression: a folded heading ends with an ellipsis drawn by ::after. The actions
  // were placed at the end of the text, on top of that ellipsis, so the fold toggle
  // covered its middle dot.
  it('sits after the folded marker of a folded heading', () => {
    const { container, heading } = setup();
    heading.setAttribute(HEADING_FOLDED_ATTRIBUTE, 'true');

    const getComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      if (element === heading && pseudo === '::after') {
        // Chrome leaves the `font` shorthand empty for a pseudo-element.
        return {
          content: '"…"',
          font: '',
          fontFamily: 'sans-serif',
          fontSize: '24px',
          fontStyle: 'normal',
          fontWeight: '600',
          marginInlineStart: '6px',
        } as CSSStyleDeclaration;
      }
      return getComputedStyle(element, pseudo);
    });
    const context = { font: '', measureText: vi.fn(() => ({ width: 24 }) as TextMetrics) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);

    expect(getHeadingActionsPosition(heading, container)).toEqual({ left: 130, top: 56 });
    expect(context.measureText).toHaveBeenCalledWith('…');
    expect(context.font).toBe('normal 600 24px sans-serif');
  });
});
