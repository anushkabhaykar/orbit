import React from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';

const STAGES = [
  {
    id: 0,
    code: '01',
    label: 'Validating input & preserving raw source text',
  },
  {
    id: 1,
    code: '02',
    label: 'Extracting explicit requirements across 10 dimensions',
  },
  {
    id: 2,
    code: '03',
    label: 'Flagging vague terms & missing scope decisions',
  },
  {
    id: 3,
    code: '04',
    label: 'Verifying verbatim source quotes with Zod schema',
  },
  {
    id: 4,
    code: '05',
    label: 'Drafting brief, checklist & prioritized questions',
  },
];

export default function PipelineLoader({
  activeStage = 0,
  channel = 'WhatsApp',
}) {
  return (
    <div className="orbit-grid-bg flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-16">
      <div className="w-full max-w-lg rounded-2xl border border-hairline bg-white p-7 shadow-elevated dark:border-[#232834] dark:bg-[#13161E]">

        <div className="mb-6 flex items-center justify-between">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-orbit-500">
              ORBIT Pipeline Active · {channel}
            </p>

            <h2 className="mt-1 font-display text-xl font-bold text-ink dark:text-white">
              Analyzing your project request…
            </h2>
          </div>

          <Loader2 className="h-6 w-6 animate-spin text-orbit-500" />
        </div>

        <ol className="space-y-3">
          {STAGES.map((stage, idx) => {
            const done = idx < activeStage;
            const current = idx === activeStage;

            return (
              <li
                key={stage.code}
                className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm transition ${
                  done
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                    : current
                    ? 'border-orbit-300 bg-orbit-50/70 text-ink dark:border-orbit-500/60 dark:bg-orbit-950/30 dark:text-white'
                    : 'border-hairline bg-paper/40 text-neutral-400 dark:border-[#232834] dark:bg-[#0D1017]/50 dark:text-neutral-500'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : current ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-orbit-500" />
                ) : (
                  <span className="h-4 w-4 shrink-0 rounded-full border border-neutral-300 dark:border-neutral-600" />
                )}

                <span className="font-mono text-[11px] opacity-75">
                  {stage.code}
                </span>

                <span className="font-medium">{stage.label}</span>
              </li>
            );
          })}
        </ol>

        <div className="mt-6 h-1.5 w-full overflow-hidden rounded-full bg-paper dark:bg-[#0D1017]">
          <div
            className="h-full rounded-full bg-orbit-500 transition-all duration-300"
            style={{
              width: `${Math.min(
                100,
                ((activeStage + 1) / STAGES.length) * 100
              )}%`,
            }}
          />
        </div>

      </div>
    </div>
  );
}