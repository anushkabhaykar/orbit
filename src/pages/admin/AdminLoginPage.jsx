import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, KeyRound, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext.jsx';
import { fetchAdminDemoStatus } from '../../services/apiClient.js';
import { OrbitLogo } from '../../components/Navbar.jsx';
import Button from '../../components/ui/Button.jsx';
import ValidationBanner from '../../components/ui/ValidationBanner.jsx';

/* global __ORBIT_DEMO_CONFIG__ */
const DEV_DEMO_CONFIG =
  typeof __ORBIT_DEMO_CONFIG__ !== 'undefined' && __ORBIT_DEMO_CONFIG__?.enabled
    ? __ORBIT_DEMO_CONFIG__
    : { enabled: false, email: '', password: '' };

export default function AdminLoginPage() {
  const navigate = useNavigate();
  const { darkMode, toggleDarkMode, loginAdminSession, loginDemoAdminSession } = useWorkspace();
  const [demoAvailable, setDemoAvailable] = useState(
    Boolean(!import.meta.env.PROD && DEV_DEMO_CONFIG.enabled)
  );
  const [email, setEmail] = useState(() =>
    !import.meta.env.PROD && DEV_DEMO_CONFIG.enabled ? DEV_DEMO_CONFIG.email || '' : ''
  );
  const [password, setPassword] = useState(() =>
    !import.meta.env.PROD && DEV_DEMO_CONFIG.enabled ? DEV_DEMO_CONFIG.password || '' : ''
  );
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [demoSubmitting, setDemoSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (import.meta.env.PROD) {
      setDemoAvailable(false);
      return undefined;
    }
    let active = true;
    fetchAdminDemoStatus().then((status) => {
      if (!active) return;
      const enabled = Boolean(status?.demoEnabled);
      setDemoAvailable(enabled);
      if (enabled && DEV_DEMO_CONFIG.enabled) {
        setEmail((prev) => prev || DEV_DEMO_CONFIG.email || 'admin@gmail.com');
        setPassword((prev) => prev || DEV_DEMO_CONFIG.password || '');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleDemoLogin = async () => {
    setError(null);
    setDemoSubmitting(true);
    try {
      await loginDemoAdminSession();
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err?.message || 'Demo administrator sign-in failed.');
    } finally {
      setDemoSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Enter a valid administrator email address.');
      return;
    }
    if (!password) {
      setError('Enter your administrator password.');
      return;
    }

    setSubmitting(true);
    try {
      await loginAdminSession({ email: trimmedEmail, password });
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err?.message || 'Administrator sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="orbit-grid-bg"
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--bg-page)',
        color: 'var(--text-primary)',
      }}
    >
      <header
        style={{
          height: 'var(--navbar-height)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 24px',
          borderBottom: '1px solid var(--border-default)',
          background: 'var(--bg-header)',
          backdropFilter: 'blur(12px)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <OrbitLogo className="w-8 h-8" style={{ width: 32, height: 32 }} />
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 17, fontWeight: 700 }}>
              ORBIT
            </div>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 9.5,
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                color: 'var(--orbit-500)',
              }}
            >
              Admin Console
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Button
            variant="secondary"
            size="sm"
            icon={ArrowLeft}
            onClick={() => navigate('/')}
          >
            Back to Workspace
          </Button>
          <Button
            variant="secondary"
            size="icon"
            icon={darkMode ? Sun : Moon}
            onClick={toggleDarkMode}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          />
        </div>
      </header>

      <main
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '36px 20px 64px',
        }}
      >
        <section
          aria-label="Administrator sign in"
          style={{
            width: '100%',
            maxWidth: 420,
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            borderRadius: 'var(--radius-xl)',
            boxShadow: 'var(--shadow-elevated)',
            padding: 28,
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontFamily: 'var(--font-mono)',
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--orbit-500)',
              marginBottom: 10,
            }}
          >
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Protected Admin Portal</span>
          </div>

          <h1
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: 25,
              lineHeight: 1.15,
              letterSpacing: '-0.02em',
              color: 'var(--text-primary)',
            }}
          >
            Administrator Sign In
          </h1>
          <p style={{ marginTop: 8, fontSize: 13.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
            Sign in with an administrator account to manage ORBIT users, briefs, AI telemetry, and system settings.
          </p>

          {demoAvailable && !import.meta.env.PROD && (
            <div
              aria-label="Demo administrator credentials"
              style={{
                marginTop: 16,
                padding: '12px 14px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-surface-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 10.5,
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: 'var(--orbit-500)',
                  }}
                >
                  Demo Admin Credentials
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEmail(DEV_DEMO_CONFIG.email || 'admin@gmail.com');
                    setPassword(DEV_DEMO_CONFIG.password || '');
                    setError(null);
                  }}
                  style={{
                    border: '1px solid var(--border-default)',
                    background: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '3px 8px',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Autofill
                </button>
              </div>
              <div
                style={{
                  display: 'grid',
                  gap: 4,
                  fontFamily: 'var(--font-mono)',
                  fontSize: 12,
                  color: 'var(--text-primary)',
                }}
              >
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Email: </span>
                  <strong>{DEV_DEMO_CONFIG.email || 'admin@gmail.com'}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Password: </span>
                  <strong>{DEV_DEMO_CONFIG.password || 'Configured in .env'}</strong>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div style={{ marginTop: 14 }}>
              <ValidationBanner
                tone="error"
                title="Access denied"
                message={error}
                onDismiss={() => setError(null)}
              />
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
            noValidate
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label htmlFor="admin-email" style={{ fontSize: 13, fontWeight: 600 }}>
                Administrator email
              </label>
              <input
                id="admin-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@gmail.com"
                maxLength={254}
                required
                style={{
                  height: 40,
                  padding: '0 12px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-default)',
                  background: 'var(--bg-surface-subtle)',
                  fontSize: 13.5,
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label htmlFor="admin-password" style={{ fontSize: 13, fontWeight: 600 }}>
                Password
              </label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter administrator password"
                  maxLength={128}
                  required
                  style={{
                    width: '100%',
                    height: 40,
                    padding: '0 40px 0 12px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-default)',
                    background: 'var(--bg-surface-subtle)',
                    fontSize: 13.5,
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  style={{
                    position: 'absolute',
                    right: 8,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 28,
                    height: 28,
                    border: 'none',
                    borderRadius: 'var(--radius-sm)',
                    background: 'transparent',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                  }}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={submitting}
              disabled={demoSubmitting}
              icon={Lock}
              style={{ width: '100%', marginTop: 4, justifyContent: 'center' }}
            >
              Sign In to Admin Portal
            </Button>

            {demoAvailable && !import.meta.env.PROD && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                loading={demoSubmitting}
                disabled={submitting}
                icon={KeyRound}
                onClick={handleDemoLogin}
                style={{ width: '100%', justifyContent: 'center' }}
              >
                Sign in as Demo Admin
              </Button>
            )}
          </form>
        </section>
      </main>
    </div>
  );
}
