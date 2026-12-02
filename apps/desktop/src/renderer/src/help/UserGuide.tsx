import { useMemo, useRef, useState } from 'react';
import { Dialog } from '../components/Dialog';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import { GUIDE, searchGuide } from './guide';
import styles from './Help.module.css';

/** Help > User Guide (F1): the bundled, searchable guide. */
export function UserGuide() {
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState(GUIDE[0]!.id);
  const found = useMemo(() => searchGuide(query), [query]);
  const body = useRef<HTMLDivElement>(null);
  const shown = found.find((s) => s.id === current) ?? found[0];
  return (
    <Dialog title={t('guide.title')} onClose={() => useUi.getState().closeDialog()} testId="user-guide">
      <div className={styles.guide}>
        <nav className={styles.toc} aria-label={t('guide.contents')}>
          <input type="search" data-autofocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('guide.search')} aria-label={t('guide.search')} data-testid="guide-search" />
          {found.length === 0 ? <div className={styles.none}>{t('guide.none')}</div> : null}
          {found.map((s) => (
            <button key={s.id} className={styles.tocItem} aria-current={shown?.id === s.id ? 'page' : undefined} onClick={() => { setCurrent(s.id); body.current?.scrollTo({ top: 0 }); }} data-guide={s.id}>
              {s.title}
            </button>
          ))}
        </nav>
        <div ref={body} className={styles.page} data-testid="guide-page" tabIndex={0} aria-label={shown?.title ?? t('guide.title')}>
          {shown ? (
            <article>
              <h2>{shown.title}</h2>
              {shown.image ? <img src={shown.image} alt={shown.title} className={styles.shot} /> : null}
              {shown.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
            </article>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
