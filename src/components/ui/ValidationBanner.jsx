import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import Button from './Button.jsx';
import styles from './ui.module.css';

const TONE_CONFIG = {
  error: {
    cls: styles.toneMissing,
    Icon: AlertCircle,
    role: 'alert',
  },
  warning: {
    cls: styles.toneUnclear,
    Icon: AlertTriangle,
    role: 'status',
  },
  success: {
    cls: styles.toneConfirmed,
    Icon: CheckCircle2,
    role: 'status',
  },
  info: {
    cls: styles.toneOrbit,
    Icon: Info,
    role: 'status',
  },
};

export default function ValidationBanner({
  tone = 'info',
  title,
  message,
  actionLabel,
  onAction,
  onDismiss,
  className = '',
}) {
  if (!message && !title) return null;
  const { cls, Icon, role } = TONE_CONFIG[tone] || TONE_CONFIG.info;

  return (
    <div className={`${styles.banner} ${cls} ${className}`} role={role}>
      <div className={styles.bannerLeft}>
        <Icon size={17} className={styles.bannerIcon} aria-hidden="true" />
        <div>
          {title && <p className={styles.bannerTitle}>{title}</p>}
          {message && <p className={styles.bannerMsg}>{message}</p>}
        </div>
      </div>

      <div className={styles.bannerActions}>
        {actionLabel && onAction && (
          <Button size="sm" variant="secondary" onClick={onAction}>
            {actionLabel}
          </Button>
        )}
        {onDismiss && (
          <button
            type="button"
            className={styles.bannerDismiss}
            onClick={onDismiss}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
