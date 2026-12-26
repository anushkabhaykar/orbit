import React from 'react';
import { Inbox } from 'lucide-react';
import Button from './Button.jsx';
import styles from './ui.module.css';

export default function EmptyState({
  icon: Icon = Inbox,
  title = 'Nothing here yet',
  description,
  actionLabel,
  onAction,
  className = '',
}) {
  return (
    <div className={`${styles.empty} ${className}`}>
      <div className={styles.emptyIcon} aria-hidden="true">
        <Icon size={22} />
      </div>
      <h3 className={styles.emptyTitle}>{title}</h3>
      {description && <p className={styles.emptyDesc}>{description}</p>}
      {actionLabel && onAction && (
        <div className={styles.emptyAction}>
          <Button variant="primary" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
