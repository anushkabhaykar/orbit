import React from 'react';
import { Loader2 } from 'lucide-react';
import styles from './ui.module.css';

const VARIANT_MAP = {
  primary: styles.btnPrimary,
  ink: styles.btnInk,
  secondary: styles.btnSecondary,
  ghost: styles.btnGhost,
  danger: styles.btnDanger,
};

const SIZE_MAP = {
  sm: styles.btnSm,
  md: styles.btnMd,
  lg: styles.btnLg,
  icon: styles.btnIcon,
};

export default function Button({
  variant = 'secondary',
  size = 'md',
  type = 'button',
  loading = false,
  disabled = false,
  icon: Icon,
  className = '',
  children,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`${styles.btn} ${VARIANT_MAP[variant] || styles.btnSecondary} ${
        SIZE_MAP[size] || styles.btnMd
      } ${className}`}
      {...props}
    >
      {loading ? (
        <Loader2 size={15} className="animate-spin" aria-hidden="true" />
      ) : Icon ? (
        <Icon size={size === 'sm' ? 14 : 15} aria-hidden="true" />
      ) : null}
      {children}
    </button>
  );
}
