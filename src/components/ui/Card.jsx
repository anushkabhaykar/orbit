import React from 'react';
import styles from './ui.module.css';

const PAD_MAP = {
  none: styles.padNone,
  sm: styles.padSm,
  md: styles.padMd,
  lg: styles.padLg,
};

export default function Card({
  elevated = false,
  interactive = false,
  padding = 'md',
  className = '',
  children,
  ...props
}) {
  return (
    <div
      className={`${styles.card} ${elevated ? styles.cardElevated : ''} ${
        interactive ? styles.cardInteractive : ''
      } ${PAD_MAP[padding] || styles.padMd} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
