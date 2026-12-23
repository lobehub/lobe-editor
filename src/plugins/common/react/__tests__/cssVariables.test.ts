import { describe, expect, it } from 'vitest';

import { getCSSVariables } from '@/renderer/style';

import { getCommonCSSVariables } from '../cssVariables';

describe('getCommonCSSVariables', () => {
  it('keeps the chat defaults byte-for-byte', () => {
    expect(getCommonCSSVariables('chat')).toEqual({
      '--common-font-size': '14px',
      '--common-header-multiple': '0.25',
      '--common-line-height': '1.4',
      '--common-margin-multiple': '1',
    });
  });

  it('lets the chat variant take theme overrides', () => {
    expect(getCommonCSSVariables('chat', { fontSize: 13, lineHeight: 1.5 })).toMatchObject({
      '--common-font-size': '13px',
      '--common-line-height': '1.5',
    });
  });

  it('leaves font size and line height to the container query for document layouts', () => {
    const vars = getCommonCSSVariables('default');
    expect(vars).not.toHaveProperty('--common-font-size');
    expect(vars).not.toHaveProperty('--common-line-height');
    expect(vars).toEqual({
      '--common-header-multiple': '0.6',
      '--common-margin-multiple': '2',
    });
  });

  it('treats an undefined variant as a document layout', () => {
    expect(getCommonCSSVariables(undefined)).toEqual(getCommonCSSVariables('default'));
  });

  it('pins font size and line height on document layouts when the host passes them', () => {
    expect(getCommonCSSVariables('default', { fontSize: 15, lineHeight: 1.6 })).toEqual({
      '--common-font-size': '15px',
      '--common-header-multiple': '0.6',
      '--common-line-height': '1.6',
      '--common-margin-multiple': '2',
    });
  });
});

describe('renderer getCSSVariables', () => {
  it('matches the editor variables plus the table bleed', () => {
    expect(getCSSVariables('chat')).toEqual({
      ...getCommonCSSVariables('chat'),
      '--lobe-table-bleed': '0px',
    });
    expect(getCSSVariables('default')).toEqual({
      ...getCommonCSSVariables('default'),
      '--lobe-table-bleed': '14px',
    });
  });
});
