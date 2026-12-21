import React from 'react';
import styles from './ui.module.css';

export default function SkeletonLoader({ variant = 'cards', count = 4 }) {
  if (variant === 'dashboard') {
    return (
      <div aria-busy="true" aria-label="Loading workspace">
        <div className={styles.skeleton} style={{ height: 34, width: '42%', marginBottom: 12 }} />
        <div className={styles.skeleton} style={{ height: 18, width: '68%', marginBottom: 24 }} />
        <div className={styles.skeletonGrid}>
          {Array.from({ length: count }).map((_, i) => (
            <div key={i} className={styles.skeletonCard}>
              <div className={styles.skeleton} style={{ height: 14, width: '38%' }} />
              <div className={styles.skeleton} style={{ height: 22, width: '78%' }} />
              <div className={styles.skeleton} style={{ height: 12, width: '92%' }} />
              <div className={styles.skeleton} style={{ height: 12, width: '64%' }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'editor') {
    return (
      <div aria-busy="true" aria-label="Loading brief editor" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className={styles.skeleton} style={{ height: 44, width: '100%' }} />
        <div className={styles.skeletonCard}>
          <div className={styles.skeleton} style={{ height: 20, width: '35%' }} />
          <div className={styles.skeleton} style={{ height: 14, width: '95%' }} />
          <div className={styles.skeleton} style={{ height: 14, width: '88%' }} />
          <div className={styles.skeleton} style={{ height: 14, width: '76%' }} />
        </div>
        <div className={styles.skeletonCard}>
          <div className={styles.skeleton} style={{ height: 20, width: '40%' }} />
          <div className={styles.skeleton} style={{ height: 14, width: '92%' }} />
          <div className={styles.skeleton} style={{ height: 14, width: '84%' }} />
        </div>
      </div>
    );
  }

  return (
    <div className={styles.skeletonGrid} aria-busy="true" aria-label="Loading items">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={styles.skeletonCard}>
          <div className={styles.skeleton} style={{ height: 12, width: '32%' }} />
          <div className={styles.skeleton} style={{ height: 18, width: '80%' }} />
          <div className={styles.skeleton} style={{ height: 12, width: '100%' }} />
          <div className={styles.skeleton} style={{ height: 8, width: '60%', marginTop: 6 }} />
        </div>
      ))}
    </div>
  );
}
