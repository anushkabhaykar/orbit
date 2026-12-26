import React from 'react';
import { DatabaseZap, X } from 'lucide-react';
import Button from './ui/Button.jsx';

export default function LocalMigrationBanner({
  count = 0,
  importing = false,
  onImport,
  onDismiss,
}) {
  if (!count || count <= 0) return null;

  return (
    <div
      role="status"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        padding: '12px 16px',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--info-border)',
        background: 'var(--info-bg)',
        color: 'var(--info-text)',
        marginBottom: 16,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <DatabaseZap size={18} aria-hidden="true" />
        <div>
          <p style={{ fontSize: 13.5, fontWeight: 600 }}>
            Found {count} saved brief{count === 1 ? '' : 's'} in browser storage
          </p>
          <p style={{ fontSize: 12, opacity: 0.9 }}>
            Safely import them into your PostgreSQL workspace without losing dimensions, sections, or questions.
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Button
          size="sm"
          variant="primary"
          loading={importing}
          onClick={onImport}
        >
          Import Local Briefs
        </Button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss local import notice"
          style={{
            background: 'transparent',
            border: 'none',
            color: 'inherit',
            cursor: 'pointer',
            padding: 4,
            display: 'inline-flex',
          }}
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
