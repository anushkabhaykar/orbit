import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';
import Button from '../components/ui/Button.jsx';

export default function NotFoundPage() {
  const navigate = useNavigate();

  return (
    <main
      className="orbit-grid-bg"
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <div
        style={{
          maxWidth: 460,
          width: '100%',
          textAlign: 'center',
          padding: '40px 28px',
          borderRadius: 'var(--radius-xl)',
          border: '1px solid var(--border-default)',
          background: 'var(--bg-surface)',
          boxShadow: 'var(--shadow-elevated)',
        }}
      >
        <div
          style={{
            width: 54,
            height: 54,
            borderRadius: 16,
            background: 'var(--info-bg)',
            color: 'var(--orbit-500)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 16,
          }}
        >
          <Compass size={26} />
        </div>
        <p
          className="font-mono"
          style={{
            fontSize: 11,
            letterSpacing: '0.16em',
            color: 'var(--orbit-500)',
            marginBottom: 8,
          }}
        >
          404 / ROUTE NOT FOUND
        </p>
        <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 8 }}>
          Lost in orbit
        </h1>
        <p
          style={{
            fontSize: 13.5,
            color: 'var(--text-muted)',
            lineHeight: 1.55,
            marginBottom: 22,
          }}
        >
          The page you’re looking for doesn’t exist or may have moved. Head back to
          your workspace to continue analyzing briefs.
        </p>
        <Button
          variant="primary"
          size="lg"
          icon={ArrowLeft}
          onClick={() => navigate('/')}
        >
          Return to Workspace
        </Button>
      </div>
    </main>
  );
}
