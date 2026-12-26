import React from 'react';
import { CheckCircle2, Database, Lock, Server, Sparkles, XCircle } from 'lucide-react';
import Modal from './ui/Modal.jsx';
import Badge from './ui/Badge.jsx';

export default function EngineInfoModal({ open, health, onClose }) {
  const pgOk = health?.postgres === 'connected';
  const pyOk = health?.python === 'connected';
  const apiOk = Boolean(health?.online);
  const isGemini = health?.mode === 'gemini';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="ORBIT Engine & Persistence Status"
      subtitle="Live connectivity for Python FastAPI, Node.js API, and PostgreSQL"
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
              <p style={{ fontSize: 13.5, fontWeight: 600 }}>Python Analysis Engine</p>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {isGemini ? 'Gemini AI + Quote Verification' : 'Zero-Assumption Rule Engine (FastAPI)'}
              </p>
            </div>
          </div>
          <Badge tone={pyOk ? 'confirmed' : 'missing'} mono>
            {pyOk ? (isGemini ? 'GEMINI' : 'CONNECTED') : 'OFFLINE'}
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
              <p style={{ fontSize: 13.5, fontWeight: 600 }}>PostgreSQL Database</p>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Parameterized SQL · Normalized 7-table schema
              </p>
            </div>
          </div>
          <Badge tone={pgOk ? 'confirmed' : 'missing'} mono>
            {pgOk ? 'CONNECTED' : 'OFFLINE'}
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
              <p style={{ fontSize: 13.5, fontWeight: 600 }}>Node.js API Gateway</p>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Express · Helmet · Rate Limit · CSRF guard
              </p>
            </div>
          </div>
          {apiOk ? (
            <CheckCircle2 size={18} style={{ color: 'var(--confirmed-accent)' }} />
          ) : (
            <XCircle size={18} style={{ color: 'var(--missing-accent)' }} />
          )}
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
            <Lock size={18} style={{ color: 'var(--orbit-500)' }} />
            <div>
              <p style={{ fontSize: 13.5, fontWeight: 600 }}>Session Security</p>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                scrypt hashing · HttpOnly SameSite=Lax cookie
              </p>
            </div>
          </div>
          <Badge tone="orbit" mono>
            ISOLATED
          </Badge>
        </div>
      </div>
    </Modal>
  );
}
