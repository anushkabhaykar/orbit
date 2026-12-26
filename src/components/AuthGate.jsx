import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { OrbitLogo } from './Navbar.jsx';
import Button from './ui/Button.jsx';
import ValidationBanner from './ui/ValidationBanner.jsx';
import styles from './AuthGate.module.css';

export default function AuthGate({
  health,
  darkMode,
  onToggleDark,
  onLogin,
  onRegister,
}) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const switchMode = (next) => {
    setMode(next);
    setError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (mode === 'register' && name.trim().length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (mode === 'register' && password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        await onRegister({ name: name.trim(), email: trimmedEmail, password });
      } else {
        await onLogin({ email: trimmedEmail, password });
      }
    } catch (err) {
      setError(err?.message || 'Authentication failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const pgOk = health?.postgres === 'connected';
  const pyOk = health?.python === 'connected';

  return (
    <div className={`${styles.shell} orbit-grid-bg`}>
      <header className={styles.topbar}>
        <div className={styles.brand}>
          <OrbitLogo className={styles.brandLogo} />
          <div>
            <div className={styles.brandName}>ORBIT</div>
            <div className={styles.brandSub}>Brief Clarity Engine</div>
          </div>
        </div>
        <Button
          variant="secondary"
          size="icon"
          icon={darkMode ? Sun : Moon}
          onClick={onToggleDark}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
        />
      </header>

      <main className={styles.main}>
        <section className={styles.card} aria-label="ORBIT authentication">
          <div className={styles.eyebrow}>
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Secure Workspace · PostgreSQL + Python</span>
          </div>

          <h1 className={styles.heading}>
            {mode === 'login' ? 'Sign in to ORBIT' : 'Create your workspace'}
          </h1>
          <p className={styles.sub}>
            {mode === 'login'
              ? 'Access your private project briefs stored securely in PostgreSQL.'
              : 'Every account gets an isolated brief workspace with starter examples.'}
          </p>

          <div className={styles.tabs} role="tablist" aria-label="Account mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`${styles.tabBtn} ${mode === 'login' ? styles.tabActive : ''}`}
              onClick={() => switchMode('login')}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`${styles.tabBtn} ${mode === 'register' ? styles.tabActive : ''}`}
              onClick={() => switchMode('register')}
            >
              Create Account
            </button>
          </div>

          {!health?.online && (
            <div style={{ marginTop: 14 }}>
              <ValidationBanner
                tone="info"
                title="Backend Services Checking / Offline"
                message={`PostgreSQL: ${health?.postgres || 'unavailable'} · Python Engine: ${health?.python || 'unavailable'}. Ensure both backend servers are running before signing in.`}
              />
            </div>
          )}

          {error && (
            <div style={{ marginTop: 14 }}>
              <ValidationBanner
                tone="error"
                title="Unable to continue"
                message={error}
                onDismiss={() => setError(null)}
              />
            </div>
          )}

          <form onSubmit={handleSubmit} className={styles.form} noValidate>
            {mode === 'register' && (
              <div className={styles.field}>
                <label htmlFor="auth-name" className={styles.label}>
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Sharma"
                  maxLength={120}
                  className={styles.input}
                  required
                />
              </div>
            )}

            <div className={styles.field}>
              <label htmlFor="auth-email" className={styles.label}>
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@studio.com"
                maxLength={254}
                className={styles.input}
                required
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="auth-password" className={styles.label}>
                Password
              </label>
              <div className={styles.inputWrap}>
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter password'}
                  minLength={mode === 'register' ? 8 : 1}
                  maxLength={128}
                  className={`${styles.input} ${styles.inputWithBtn}`}
                  required
                />
                <button
                  type="button"
                  className={styles.eyeBtn}
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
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
              icon={Lock}
              className={styles.submitBtn}
            >
              {mode === 'login' ? 'Sign In' : 'Create Account'}
            </Button>
          </form>

          <div className={styles.statusStrip} aria-label="Backend service health">
            <span className={styles.statusItem}>
              <span className={`${styles.dot} ${pgOk ? styles.dotOk : styles.dotBad}`} />
              Postgres {pgOk ? 'OK' : 'Off'}
            </span>
            <span className={styles.statusItem}>
              <span className={`${styles.dot} ${pyOk ? styles.dotOk : styles.dotBad}`} />
              Python {pyOk ? 'OK' : 'Off'}
            </span>
            <span className={styles.statusItem}>HttpOnly Session</span>
          </div>
        </section>
      </main>
    </div>
  );
}
