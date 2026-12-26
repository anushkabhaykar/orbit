import React from 'react';
import {
  FileDown,
  History,
  LogOut,
  Menu,
  Moon,
  Plus,
  Printer,
  Shield,
  Sun,
} from 'lucide-react';
import Button from './ui/Button.jsx';
import Badge from './ui/Badge.jsx';
import { formatClarityBand } from '../utils/formatters.js';
import styles from './Navbar.module.css';

export function OrbitLogo({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="10" fill="var(--text-primary)" />
      <circle cx="18" cy="18" r="4.8" fill="var(--orbit-500)" />
      <ellipse
        cx="18"
        cy="18"
        rx="11.5"
        ry="5.8"
        transform="rotate(-32 18 18)"
        stroke="var(--text-inverse)"
        strokeWidth="2"
      />
      <circle cx="27.6" cy="11.8" r="2.3" fill="#7FA4FF" />
    </svg>
  );
}

export default function Navbar({
  health,
  user,
  activeBrief,
  savedCount = 0,
  darkMode = false,
  onToggleDark,
  onOpenHistory,
  onOpenEngineInfo,
  onOpenAdmin,
  onNewRequest,
  onExportPdf,
  onPrint,
  onLogout,
  onToggleMobileMenu,
  showSidebarToggle = false,
  showNewButton = true,
}) {
  const isGemini = health?.mode === 'gemini';
  const clarityBand = activeBrief ? formatClarityBand(activeBrief.clarityScore) : null;

  return (
    <header className={`${styles.header} no-print`}>
      <div className={styles.inner}>
        <div className={styles.left}>
          {showSidebarToggle && (
            <Button
              variant="ghost"
              size="icon"
              className={styles.mobileMenuBtn}
              icon={Menu}
              onClick={onToggleMobileMenu}
              aria-label="Toggle workspace navigation"
            />
          )}

          <button
            type="button"
            className={styles.brandBtn}
            onClick={onNewRequest}
            aria-label="ORBIT home — start a new request"
          >
            <OrbitLogo className={styles.brandLogo} />
            <div className={styles.brandText}>
              <div className={styles.brandTop}>
                <span className={styles.brandName}>ORBIT</span>
                <span className={styles.brandTag}>BuildX</span>
              </div>
              <span className={styles.brandSub}>Brief Clarity Engine</span>
            </div>
          </button>

          {activeBrief && (
            <>
              <div className={styles.divider} aria-hidden="true" />
              <div className={styles.crumb}>
                <span className={styles.crumbTitle} title={activeBrief.title}>
                  {activeBrief.title}
                </span>
                <Badge tone={clarityBand.tone} mono dot>
                  {activeBrief.clarityScore}%
                </Badge>
              </div>
            </>
          )}
        </div>

        <div className={styles.right}>
          <button
            type="button"
            onClick={onOpenEngineInfo}
            className={styles.enginePill}
            title="View analysis engine status and storage mode"
          >
            <span
              className={`${styles.statusDot} ${isGemini ? 'animate-pulse-soft' : ''}`}
              style={{
                background: isGemini ? 'var(--confirmed-accent)' : 'var(--orbit-500)',
              }}
            />
            <span>{isGemini ? 'GEMINI LIVE' : 'RULE ENGINE'}</span>
          </button>

          {activeBrief && (
            <>
              <Button
                variant="ghost"
                size="icon"
                icon={Printer}
                onClick={onPrint}
                title="Print / Save current tab as PDF"
                aria-label="Print current view as PDF"
              />
              <Button
                variant="secondary"
                size="sm"
                icon={FileDown}
                onClick={() => onExportPdf?.(activeBrief)}
                title="One-click export structured PDF via jsPDF"
              >
                <span className={styles.labelDesktop}>Export PDF</span>
              </Button>
            </>
          )}

          <Button
            variant="secondary"
            size="sm"
            icon={History}
            onClick={onOpenHistory}
            aria-label={`Open saved history (${savedCount} items)`}
          >
            <span className={styles.labelDesktop}>History</span>
            <span className={styles.countBadge}>{savedCount}</span>
          </Button>

          <Button
            variant="secondary"
            size="icon"
            icon={darkMode ? Sun : Moon}
            onClick={onToggleDark}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            title={darkMode ? 'Light mode' : 'Dark mode'}
          />

          {user?.role === 'admin' && onOpenAdmin && (
            <Button
              variant="secondary"
              size="sm"
              icon={Shield}
              onClick={onOpenAdmin}
              title="Open ORBIT Admin Portal"
            >
              <span className={styles.labelDesktop}>Admin</span>
            </Button>
          )}

          {showNewButton && (
            <Button
              variant="ink"
              size="sm"
              icon={Plus}
              onClick={onNewRequest}
            >
              <span className={styles.labelDesktop}>New Request</span>
            </Button>
          )}

          {user && (
            <Button
              variant="ghost"
              size="sm"
              icon={LogOut}
              onClick={onLogout}
              title={`Signed in as ${user.email}`}
              aria-label={`Sign out (${user.email})`}
            >
              <span className={styles.labelDesktop}>Sign Out</span>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
