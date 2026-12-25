'use client';

import { ActionIcon, Flexbox, Icon, Input } from '@lobehub/ui';
import { ChevronDownIcon, ChevronUpIcon, SearchIcon, XIcon } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, memo, type Ref, useEffect, useRef } from 'react';

import { useTranslation } from '@/editor-kernel/react/useTranslation';

import { resolveFindKey } from './keys';
import { styles } from './style';

export interface DocumentFindBarProps {
  /** Index of the current match, -1 when none. */
  current: number;
  /** Bumped by every Mod+F so a repeat press selects the query again. */
  focusRequest: number;
  onChange: (value: string) => void;
  onClose: () => void;
  onStep: (by: 1 | -1) => void;
  ref?: Ref<HTMLDivElement>;
  style?: CSSProperties;
  total: number;
  value: string;
}

/** A compact floating find bar: query, "current/total", previous, next and close. */
const DocumentFindBar = memo<DocumentFindBarProps>(
  ({ current, focusRequest, onChange, onClose, onStep, ref, style, total, value }) => {
    const t = useTranslation();
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, [focusRequest]);

    const canStep = total > 0;
    const status = !value
      ? null
      : canStep
        ? `${Math.max(current, 0) + 1}/${total}`
        : t('find.noResults');

    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
      const action = resolveFindKey(event.key, event.shiftKey);
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      if (action === 'close') onClose();
      else if (canStep) onStep(action === 'next' ? 1 : -1);
    };

    return (
      <div className={styles.bar} data-document-find="" ref={ref} role="search" style={style}>
        <Input
          aria-label={t('find.placeholder')}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t('find.placeholder')}
          prefix={<Icon icon={SearchIcon} size={14} />}
          ref={inputRef}
          size="small"
          suffix={
            <Flexbox align="center" className={styles.actions} gap={2} horizontal>
              <span aria-live="polite" className={styles.status}>
                {status}
              </span>
              <ActionIcon
                disabled={!canStep}
                icon={ChevronUpIcon}
                onClick={() => onStep(-1)}
                size="small"
                title={t('find.prev')}
              />
              <ActionIcon
                disabled={!canStep}
                icon={ChevronDownIcon}
                onClick={() => onStep(1)}
                size="small"
                title={t('find.next')}
              />
              <ActionIcon icon={XIcon} onClick={onClose} size="small" title={t('find.close')} />
            </Flexbox>
          }
          value={value}
          variant="borderless"
        />
      </div>
    );
  },
);

DocumentFindBar.displayName = 'DocumentFindBar';

export default DocumentFindBar;
