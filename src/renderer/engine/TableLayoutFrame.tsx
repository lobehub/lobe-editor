'use client';

import { type FC, type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';

import locale from '@/locale';
import { createTableLayoutController } from '@/plugins/table/layout';

import { getTableWrapperClassName } from '../style';

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const TableLayoutFrame: FC<{ children: ReactNode }> = ({ children }) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const toggleHostRef = useRef<HTMLSpanElement>(null);

  useIsomorphicLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const toggleHost = toggleHostRef.current;
    if (!wrapper || !toggleHost) return;

    const controller = createTableLayoutController(wrapper, {
      labels: { list: locale.table.layoutList, table: locale.table.layoutTable },
      toggleHost,
    });
    return () => controller.destroy();
  }, []);

  return (
    <div className={getTableWrapperClassName()} ref={wrapperRef}>
      {children}
      <span ref={toggleHostRef} />
    </div>
  );
};

export default TableLayoutFrame;
