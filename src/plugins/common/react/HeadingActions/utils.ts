import { HEADING_FOLDED_ATTRIBUTE } from '../../service/i-heading-service';

export const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';

export interface HeadingActionsPosition {
  left: number;
  top: number;
}

export function getDefaultHeadingLink(slug: string): string {
  if (typeof window === 'undefined') return `#${slug}`;
  const { origin, pathname, search } = window.location;
  return `${origin}${pathname}${search}#${slug}`;
}

let measureCanvas: HTMLCanvasElement | undefined;

/**
 * Width of the marker a folded heading draws after its text (`::after`), with
 * the space before it, so the actions can sit past it. 0 when unfolded or when
 * the browser cannot measure text.
 */
function getFoldMarkerWidth(heading: HTMLElement): number {
  if (heading.getAttribute(HEADING_FOLDED_ATTRIBUTE) !== 'true') return 0;

  const style = heading.ownerDocument.defaultView?.getComputedStyle(heading, '::after');
  const content = style?.content.replace(/^(["'])(.*)\1$/, '$2');
  if (!style || !content || content === 'none' || content === 'normal') return 0;

  measureCanvas ??= heading.ownerDocument.createElement('canvas');
  const context = measureCanvas.getContext('2d');
  if (!context) return 0;
  // Chrome leaves the `font` shorthand empty for a pseudo-element; build it from its parts.
  context.font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(' ');

  return (Number.parseFloat(style.marginInlineStart) || 0) + context.measureText(content).width;
}

export function getHeadingActionsPosition(
  heading: HTMLElement,
  container: HTMLElement,
): HeadingActionsPosition {
  const containerRect = container.getBoundingClientRect();
  const headingRect = heading.getBoundingClientRect();
  const range = heading.ownerDocument.createRange();
  range.selectNodeContents(heading);
  const rects = typeof range.getClientRects === 'function' ? range.getClientRects() : null;
  const lastLine = rects && rects.length > 0 ? rects.item(rects.length - 1) : null;

  if (!lastLine) {
    return {
      left: headingRect.left - containerRect.left,
      top: headingRect.top - containerRect.top + headingRect.height / 2,
    };
  }

  return {
    left: lastLine.right + getFoldMarkerWidth(heading) - containerRect.left,
    top: lastLine.top - containerRect.top + lastLine.height / 2,
  };
}

export async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    document.body.append(textarea);
    textarea.select();
    document.execCommand('copy');
    textarea.remove();
  }
}
