import React from 'react';
import { CheckCircle2, Database, Server, Sparkles } from 'lucide-react';
import Modal from './ui/Modal.jsx';
import Badge from './ui/Badge.jsx';

export default function EngineInfoModal({ open, health, onClose }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="ORBIT Engine & Persistence Status"
      subtitle="Client-side Zero-Assumption analysis and browser storage status"
      size="sm"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div
          style={{
            padding: 14,
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-default)',
            background: 'var(--bg-surface-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Sparkles size={18} style={{ color: 'var(--orbit-500)' }} />
            <div>
              <p style={{ fontSize: 13.5, fontWeight: 600 }}>Analysis Engine</p>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Deterministic Zero-Assumption Rule Engine
              </p>
            </div>
          </div>
          <Badge tone="orbit" mono>
            CLIENT-SIDE
          </Badge>
        </div>

        <div
          style={{
            padding: 14,
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-default)',
            background: 'var(--bg-surface-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Database size={18} style={{ color: 'var(--orbit-500)' }} />
            <div>
              <p style={{ fontSize: 13.5, fontWeight: 600 }}>Storage Mode</p>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Browser LocalStorage (auto-persisted)
              </p>
            </div>
          </div>
          <Badge tone="confirmed" mono>
            {(health?.storage || 'local').toUpperCase()}
          </Badge>
        </div>

        <div
          style={{
            padding: 14,
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-default)',
            background: 'var(--bg-surface-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Server size={18} style={{ color: 'var(--orbit-500)' }} />
            <div>
              <p style={{ fontSize: 13.5, fontWeight: 600 }}>Execution Mode</p>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Standalone frontend (no backend required)
              </p>
            </div>
          </div>
          <CheckCircle2
            size={18}
            style={{ color: 'var(--confirmed-accent)' }}
          />
        </div>
      </div>
    </Modal>
  );
}
