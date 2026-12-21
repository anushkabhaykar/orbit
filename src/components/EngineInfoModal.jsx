import React from 'react';
import { CheckCircle2, Database, Server, Sparkles } from 'lucide-react';
import Modal from './ui/Modal.jsx';
import Badge from './ui/Badge.jsx';

export default function EngineInfoModal({ open, health, onClose }) {
  const isGemini = health?.mode === 'gemini';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="ORBIT Engine & Persistence Status"
      subtitle="Live configuration reported by /api/health with automatic local fallback"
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
                {isGemini
                  ? health.geminiModel || 'gemini-2.5-flash'
                  : 'Deterministic Zero-Assumption Rule Engine'}
              </p>
            </div>
          </div>
          <Badge tone={isGemini ? 'confirmed' : 'orbit'} mono>
            {isGemini ? 'LIVE AI' : 'FALLBACK'}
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
                {health?.storage === 'mongodb'
                  ? 'MongoDB Cloud + LocalStorage cache'
                  : 'Browser LocalStorage (auto-persisted)'}
              </p>
            </div>
          </div>
          <Badge tone={health?.storage === 'mongodb' ? 'confirmed' : 'neutral'} mono>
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
              <p style={{ fontSize: 13.5, fontWeight: 600 }}>API Connectivity</p>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {health?.online
                  ? 'Connected to /api via Axios'
                  : 'Offline demo mode (zero interruption)'}
              </p>
            </div>
          </div>
          <CheckCircle2
            size={18}
            style={{
              color: health?.online ? 'var(--confirmed-accent)' : 'var(--unclear-accent)',
            }}
          />
        </div>
      </div>
    </Modal>
  );
}
