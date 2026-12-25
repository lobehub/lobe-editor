import { createStaticStyles } from '@lobehub/ui';

/** lucide ChevronRight, drawn as a mask so it takes the indicator colour. */
const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m9 18 6-6-6-6'/%3E%3C/svg%3E")`;

/**
 * Matches lobe-ui's outlined Accordion with the indicator at the start: a secondary border and
 * large radius, a 12px / 16px title row, a chevron that turns 90deg when open, and content
 * indented 40px under the title. The block's own nodes stay editable, so the look is CSS on the
 * node's DOM instead of the Accordion component.
 */
export const styles = createStaticStyles(
  ({ css, cssVar }) => css`
    position: relative;

    overflow: hidden;

    margin-block: 12px;
    margin-inline: 0;
    padding-block: 0 14px;
    padding-inline: 40px 16px;
    border: 1px solid ${cssVar.colorBorderSecondary};
    border-radius: ${cssVar.borderRadiusLG};

    &[data-collapsible-collapsed='true'] {
      padding-block-end: 0;
    }

    [data-collapsible-toggle='true'] {
      cursor: pointer;

      position: absolute;
      inset-block-start: calc(12px + (1lh - 16px) / 2);
      inset-inline-start: 16px;

      width: 16px;
      height: 16px;
      padding: 0;
      border: 0;

      font: inherit;
      color: ${cssVar.colorTextDescription};

      background: transparent;

      transition: color 150ms ${cssVar.motionEaseOut};

      &:hover {
        color: ${cssVar.colorText};
      }

      &::before {
        content: '';

        display: block;

        width: 16px;
        height: 16px;

        background-color: currentcolor;

        transition: transform 200ms ${cssVar.motionEaseOut};

        mask: ${CHEVRON} center / 16px 16px no-repeat;
      }

      @media (prefers-reduced-motion: reduce) {
        &::before {
          transition: none;
        }
      }
    }

    &[data-collapsible-collapsed='false'] > [data-collapsible-toggle='true']::before {
      transform: rotate(90deg);
    }

    /* The first child is the title row. */
    [data-collapsible-content='true'] > *:first-child {
      margin-block: 0 !important;
      padding-block: 12px;
    }

    &[data-collapsible-collapsed='false'] > [data-collapsible-content='true'] > *:nth-child(2) {
      margin-block-start: 0;
    }

    [data-collapsible-content='true'] > *:last-child:not(:first-child) {
      margin-block-end: 0;
    }

    &[data-collapsible-collapsed='true'] > [data-collapsible-content='true'] > *:not(:first-child) {
      display: none !important;
    }
  `,
);
