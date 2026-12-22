import React from 'react';
import { History, Moon, Plus, Sun } from 'lucide-react';

export function OrbitLogo({ className = 'h-7 w-7' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="10" className="fill-[#111318] dark:fill-orbit-500" />
      <circle cx="18" cy="18" r="4.8" className="fill-orbit-500 dark:fill-white" />
      <ellipse
        cx="18"
        cy="18"
        rx="11.5"
        ry="5.8"
        transform="rotate(-32 18 18)"
        stroke="#FFFFFF"
        strokeWidth="2"
      />
      <circle cx="27.6" cy="11.8" r="2.3" className="fill-[#7FA4FF] dark:fill-[#DBEAFE]" />
    </svg>
  );
}

export default function Navbar({
  health,
  savedCount,
  darkMode,
  onToggleDark,
  onOpenHistory,
  onOpenEngineInfo,
  onNewRequest,
  showNewButton,
}) {
  const isGemini = health?.mode === 'gemini';

  return (
    <header className="no-print sticky top-0 z-30 border-b border-hairline/90 bg-paper/85 backdrop-blur-md dark:border-[#232834] dark:bg-[#0B0D12]/85">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <button
          type="button"
          onClick={onNewRequest}
          className="group flex items-center gap-3 text-left focus:outline-none"
        >
          <OrbitLogo className="h-8 w-8 transition-transform duration-200 group-hover:scale-105" />

          <div className="flex flex-col leading-none">
            <div className="flex items-center gap-2">
              <span className="font-display text-lg font-bold tracking-tight text-ink dark:text-white">
                ORBIT
              </span>

              <span className="rounded border border-hairline bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:border-[#2A3040] dark:bg-[#141821] dark:text-neutral-400">
                BuildX
              </span>
            </div>

            <span className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
              Brief Clarity Engine
            </span>
          </div>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenEngineInfo}
            title="View analysis engine & deployment settings"
            className="hidden items-center gap-2 rounded-full border border-hairline bg-white px-3 py-1.5 font-mono text-[11px] font-medium text-neutral-600 transition hover:border-orbit-300 hover:text-ink sm:inline-flex dark:border-[#232834] dark:bg-[#13161E] dark:text-neutral-300 dark:hover:border-orbit-500/60"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isGemini
                  ? 'bg-emerald-500 animate-pulse-soft'
                  : 'bg-orbit-500'
              }`}
            />
            <span>{isGemini ? 'GEMINI LIVE' : 'RULE ENGINE'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 transition hover:border-neutral-400 hover:text-ink dark:border-[#232834] dark:bg-[#13161E] dark:text-neutral-300 dark:hover:border-neutral-600 dark:hover:text-white"
          >
            <History className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Saved</span>
            <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
              {savedCount}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleDark}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-white text-neutral-600 transition hover:border-neutral-400 hover:text-ink dark:border-[#232834] dark:bg-[#13161E] dark:text-neutral-300 dark:hover:border-neutral-600 dark:hover:text-white"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {showNewButton && (
            <button
              type="button"
              onClick={onNewRequest}
              className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-white transition hover:bg-orbit-600 dark:bg-orbit-500 dark:hover:bg-orbit-400"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New Request</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}