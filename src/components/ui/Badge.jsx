import React from 'react';
import styles from './ui.module.css';

const TONE_MAP = {
  neutral: styles.toneNeutral,
  orbit: styles.toneOrbit,
  confirmed: styles.toneConfirmed,
  unclear: styles.toneUnclear,
  missing: styles.toneMissing,
};

export default function Badge({
  tone = 'neutral',
  mono = false,
  dot = false,
  className = '',
  children,
}) {
  return (
    <span
      className={`${styles.badge} ${TONE_MAP[tone] || styles.toneNeutral} ${
        mono ? styles.badgeMono : ''
      } ${className}`}
    >
      {dot && <span className={styles.badgeDot} aria-hidden="true" />}
      {children}
    </span>
  );
}
