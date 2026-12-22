import React from 'react';
import { formatConfidenceLabel } from '../../utils/formatters.js';
import styles from './ui.module.css';

export default function ConfidenceMeter({ score = 0, status = 'unclear', compact = false }) {
  const filledBars = score >= 85 ? 4 : score >= 60 ? 3 : score >= 30 ? 2 : 1;
  const activeColor =
    status === 'confirmed'
      ? 'var(--confirmed-accent)'
      : status === 'unclear'
      ? 'var(--unclear-accent)'
      : 'var(--missing-accent)';

  return (
    <div
      className={styles.confWrap}
      title={`Confidence: ${score}% (${formatConfidenceLabel(score)})`}
      aria-label={`Confidence ${score} percent`}
    >
      <div className={styles.confBars} aria-hidden="true">
        {[1, 2, 3, 4].map((bar) => (
          <span
            key={bar}
            className={styles.confBar}
            style={{
              backgroundColor: bar <= filledBars ? activeColor : undefined,
            }}
          />
        ))}
      </div>
      <span className={styles.confText}>
        {compact ? `${score}%` : `${score}% · ${formatConfidenceLabel(score)}`}
      </span>
    </div>
  );
}
