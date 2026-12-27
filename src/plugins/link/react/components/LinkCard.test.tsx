import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { DefaultLinkCard } from './LinkCard';

const renderCard = (isLoading: boolean) =>
  renderToStaticMarkup(
    <DefaultLinkCard
      description="Description"
      icon="https://example.com/favicon.ico"
      isLoading={isLoading}
      isSelected={false}
      layout="block"
      onClickCapture={vi.fn()}
      onMouseDownCapture={vi.fn()}
      openTarget="_blank"
      title="Example"
      url="https://example.com"
    />,
  );

describe('DefaultLinkCard', () => {
  it('shows a loading state while metadata is pending', () => {
    const markup = renderCard(true);

    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain('Loading link preview');
    expect(markup).toContain('Loading preview...');
  });

  it('keeps the icon column for a block card without an icon', () => {
    const markup = renderToStaticMarkup(
      <DefaultLinkCard
        description="Description"
        icon=""
        isLoading={false}
        isSelected={false}
        layout="block"
        onClickCapture={vi.fn()}
        onMouseDownCapture={vi.fn()}
        openTarget="_blank"
        title="Example"
        url="https://example.com"
      />,
    );
    const anchor = new DOMParser().parseFromString(markup, 'text/html').querySelector('a')!;

    // The grid has a 40px icon column: without a tile there, the title would fall into it.
    expect(anchor.children).toHaveLength(2);
    expect(anchor.children[0].getAttribute('data-link-card-icon')).toBe('fallback');
    expect(anchor.children[0].textContent).toBe('E');
    expect(anchor.children[1].textContent).toContain('Example');
  });

  it('shows resolved metadata after loading', () => {
    const markup = renderCard(false);

    expect(markup).toContain('Description');
    expect(markup).not.toContain('Loading preview...');
  });
});
