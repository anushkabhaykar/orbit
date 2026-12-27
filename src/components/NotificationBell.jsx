import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { formatDateTime } from '../utils/formatters.js';
import Button from './ui/Button.jsx';

export default function NotificationBell({
  notifications = [],
  unreadCount = 0,
  onMarkAllRead,
  onSelectBrief,
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <Button
        variant="secondary"
        size="icon"
        icon={Bell}
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Notifications (${unreadCount} unread)`}
        title="Client portal & contradiction notifications"
      />
      {unreadCount > 0 && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: -4,
            right: -4,
            minWidth: 18,
            height: 18,
            padding: '0 5px',
            borderRadius: 9999,
            background: 'var(--orbit-500)',
            color: '#fff',
            fontSize: 10,
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Project manager notifications"
          style={{
            position: 'absolute',
            right: 0,
            top: 'calc(100% + 8px)',
            width: 340,
            maxWidth: '90vw',
            maxHeight: 420,
            overflowY: 'auto',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            borderRadius: 'var(--radius-lg)',
            boxShadow: 'var(--shadow-elevated)',
            zIndex: 80,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 14px',
              borderBottom: '1px solid var(--border-default)',
            }}
          >
            <strong style={{ fontSize: 13 }}>Clarification Alerts</strong>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => onMarkAllRead?.()}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--orbit-500)',
                  fontSize: 12,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  cursor: 'pointer',
                }}
              >
                <CheckCheck size={14} /> Mark all read
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
            <p
              style={{
                padding: '24px 16px',
                fontSize: 13,
                color: 'var(--text-muted)',
                textAlign: 'center',
              }}
            >
              No client replies or contradiction alerts yet.
            </p>
          ) : (
            <div>
              {notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    onMarkAllRead?.(n.id);
                    if (n.briefId) onSelectBrief?.(n.briefId);
                    setOpen(false);
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '11px 14px',
                    border: 'none',
                    borderBottom: '1px solid var(--border-default)',
                    background: n.isRead ? 'var(--bg-surface)' : 'var(--info-bg)',
                    cursor: 'pointer',
                    display: 'block',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                      {n.title}
                    </span>
                    {!n.isRead && (
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: 99,
                          background: 'var(--orbit-500)',
                          marginTop: 5,
                          flexShrink: 0,
                        }}
                      />
                    )}
                  </div>
                  <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
                    {n.message}
                  </p>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                    {formatDateTime(n.createdAt)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
