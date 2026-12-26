import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import Button from './Button.jsx';
import styles from './ui.module.css';

const SIZE_MAP = {
  sm: styles.modalSm,
  md: styles.modalMd,
  lg: styles.modalLg,
};

export default function Modal({
  open = false,
  title,
  subtitle,
  size = 'md',
  onClose,
  children,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={styles.modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="orbit-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className={`${styles.modalDialog} ${SIZE_MAP[size] || styles.modalMd}`}>
        <div className={styles.modalHeader}>
          <div>
            <h2 id="orbit-modal-title" className={styles.modalTitle}>
              {title}
            </h2>
            {subtitle && <p className={styles.modalSubtitle}>{subtitle}</p>}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close modal"
            icon={X}
          />
        </div>
        <div className={styles.modalBody}>{children}</div>
      </div>
    </div>
  );
}
