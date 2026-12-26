import React from 'react';
import styles from './ui.module.css';

const FILL_MAP = {
  orbit: styles.fillOrbit,
  confirmed: styles.fillConfirmed,
  unclear: styles.fillUnclear,
  missing: styles.fillMissing,
};

const TRACK_MAP = {
  sm: styles.trackSm,
  md: styles.trackMd,
  lg: styles.trackLg,
};

export default function ProgressBar({
  value = 0,
  max = 100,
  tone = 'orbit',
  size = 'md',
  label,
  showPercent = false,
  className = '',
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;

  return (
    <div className={`${styles.progressWrap} ${className}`}>
      {(label || showPercent) && (
        <div className={styles.progressMeta}>
          {label && <span className={styles.progressLabel}>{label}</span>}
          {showPercent && <span className={styles.progressValue}>{pct}%</span>}
        </div>
      )}
      <div
        className={`${styles.progressTrack} ${TRACK_MAP[size] || styles.trackMd}`}
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label || 'Progress'}
      >
        <div
          className={`${styles.progressFill} ${FILL_MAP[tone] || styles.fillOrbit}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
