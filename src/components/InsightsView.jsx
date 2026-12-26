import React, { useMemo } from 'react';
import {
  Chart as ChartJS,
  ArcElement,
  BarElement,
  CategoryScale,
  Legend,
  LinearScale,
  Title,
  Tooltip,
} from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  FileCheck2,
  Info,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

ChartJS.register(
  ArcElement,
  BarElement,
  CategoryScale,
  LinearScale,
  Title,
  Tooltip,
  Legend
);

const STATUS_META = {
  CONFIRMED: {
    label: 'Confirmed',
    scoreValue: 100,
    color: '#10B981',
    borderColor: '#059669',
    badgeClass:
      'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300',
  },
  UNCLEAR: {
    label: 'Unclear',
    scoreValue: 50,
    color: '#F59E0B',
    borderColor: '#D97706',
    badgeClass:
      'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300',
  },
  MISSING: {
    label: 'Missing',
    scoreValue: 12,
    color: '#F43F5E',
    borderColor: '#E11D48',
    badgeClass:
      'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300',
  },
};

const RISK_BADGE_CLASSES = {
  HIGH: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300',
  MEDIUM: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300',
  LOW: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300',
};

function getReadinessColor(score) {
  if (score >= 75) return 'text-emerald-600 dark:text-emerald-400';
  if (score >= 45) return 'text-amber-600 dark:text-amber-400';
  return 'text-rose-600 dark:text-rose-400';
}

export default function InsightsView({
  analysis = null,
  loading = false,
  error = null,
  onRetry,
  onJumpToDimension,
}) {
  const dimensions = useMemo(
    () => (Array.isArray(analysis?.dimensions) ? analysis.dimensions : []),
    [analysis]
  );

  const vagueTerms = useMemo(
    () => (Array.isArray(analysis?.vagueTerms) ? analysis.vagueTerms : []),
    [analysis]
  );

  const counts = useMemo(() => {
    if (analysis?.readinessBreakdown) {
      return {
        confirmed: analysis.readinessBreakdown.confirmedCount ?? 0,
        unclear: analysis.readinessBreakdown.unclearCount ?? 0,
        missing: analysis.readinessBreakdown.missingCount ?? 0,
      };
    }
    return dimensions.reduce(
      (acc, dim) => {
        if (dim.status === 'CONFIRMED') acc.confirmed += 1;
        else if (dim.status === 'UNCLEAR') acc.unclear += 1;
        else acc.missing += 1;
        return acc;
      },
      { confirmed: 0, unclear: 0, missing: 0 }
    );
  }, [analysis, dimensions]);

  const verificationEntries = useMemo(() => {
    if (Array.isArray(analysis?.verificationLog) && analysis.verificationLog.length > 0) {
      return analysis.verificationLog;
    }
    return dimensions.map((dim) => ({
      dimensionKey: dim.key,
      dimensionLabel: dim.label,
      originalStatus: dim.downgradedFrom || dim.status,
      finalStatus: dim.status,
      quote: dim.evidence || '',
      verified: Boolean(dim.evidenceVerified),
      action: dim.downgradedFrom
        ? 'DOWNGRADED'
        : dim.evidenceVerified
        ? 'VERIFIED'
        : 'UNCHANGED_MISSING',
      reason:
        dim.downgradeReason ||
        (dim.evidenceVerified
          ? 'Verbatim quotation verified against original client request.'
          : 'No verbatim evidence present.'),
    }));
  }, [analysis, dimensions]);

  const verifiedCount = verificationEntries.filter((e) => e.action === 'VERIFIED').length;
  const downgradedCount = verificationEntries.filter((e) => e.action === 'DOWNGRADED').length;

  const readinessScore =
    typeof analysis?.readinessScore === 'number'
      ? Math.max(0, Math.min(100, Math.round(analysis.readinessScore)))
      : analysis?.readinessBreakdown?.score ?? 0;

  const readinessLabel =
    analysis?.readinessBreakdown?.label ||
    (readinessScore >= 75
      ? 'Ready to Quote'
      : readinessScore >= 45
      ? 'Needs Clarification'
      : 'High Risk / Incomplete');

  const doughnutData = useMemo(
    () => ({
      labels: ['Confirmed', 'Unclear', 'Missing'],
      datasets: [
        {
          data: [counts.confirmed, counts.unclear, counts.missing],
          backgroundColor: ['#10B981', '#F59E0B', '#F43F5E'],
          borderColor: ['#059669', '#D97706', '#E11D48'],
          borderWidth: 1.5,
          hoverOffset: 4,
        },
      ],
    }),
    [counts]
  );

  const doughnutOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      cutout: '72%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            color: '#9CA3AF',
            padding: 16,
            usePointStyle: true,
            pointStyle: 'circle',
            font: {
              family: 'Inter, system-ui, sans-serif',
              size: 12,
            },
          },
        },
        tooltip: {
          backgroundColor: '#111318',
          titleColor: '#F9FAFB',
          bodyColor: '#E5E7EB',
          borderColor: '#232834',
          borderWidth: 1,
          padding: 10,
          callbacks: {
            label: (ctx) => {
              const total = counts.confirmed + counts.unclear + counts.missing || 1;
              const pct = Math.round((ctx.raw / total) * 100);
              return ` ${ctx.label}: ${ctx.raw} of ${total} (${pct}%)`;
            },
          },
        },
      },
    }),
    [counts]
  );

  const barData = useMemo(
    () => ({
      labels: dimensions.map((d) => d.label),
      datasets: [
        {
          label: 'Dimension Readiness',
          data: dimensions.map((d) => STATUS_META[d.status]?.scoreValue ?? 12),
          backgroundColor: dimensions.map((d) => STATUS_META[d.status]?.color ?? '#F43F5E'),
          borderColor: dimensions.map((d) => STATUS_META[d.status]?.borderColor ?? '#E11D48'),
          borderWidth: 1,
          borderRadius: 6,
          barPercentage: 0.65,
        },
      ],
    }),
    [dimensions]
  );

  const barOptions = useMemo(
    () => ({
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      scales: {
        x: {
          min: 0,
          max: 100,
          grid: {
            color: 'rgba(148, 163, 184, 0.12)',
          },
          ticks: {
            color: '#9CA3AF',
            stepSize: 50,
            callback: (val) => {
              if (val === 100) return 'Confirmed';
              if (val === 50) return 'Unclear';
              if (val === 0) return 'Missing';
              return '';
            },
            font: {
              family: 'JetBrains Mono, monospace',
              size: 11,
            },
          },
        },
        y: {
          grid: {
            display: false,
          },
          ticks: {
            color: '#CBD5E1',
            font: {
              family: 'Inter, system-ui, sans-serif',
              size: 12,
            },
          },
        },
      },
      plugins: {
        legend: {
          display: false,
        },
        tooltip: {
          backgroundColor: '#111318',
          titleColor: '#F9FAFB',
          bodyColor: '#E5E7EB',
          borderColor: '#232834',
          borderWidth: 1,
          padding: 10,
          callbacks: {
            label: (ctx) => {
              const dim = dimensions[ctx.dataIndex];
              if (!dim) return '';
              const verifiedTag = dim.evidenceVerified ? 'Verified quote' : 'Unverified / Missing';
              return ` Status: ${dim.status} (${verifiedTag})`;
            },
            afterLabel: (ctx) => {
              const dim = dimensions[ctx.dataIndex];
              return dim?.summary ? ` ${dim.summary.slice(0, 90)}` : '';
            },
          },
        },
      },
    }),
    [dimensions]
  );

  if (loading) {
    return (
      <section
        aria-label="Analytics Loading"
        className="rounded-2xl border border-hairline bg-white p-10 text-center dark:border-[#232834] dark:bg-[#13161E]"
      >
        <Loader2 className="mx-auto h-7 w-7 animate-spin text-orbit-500" />
        <p className="mt-3 font-display text-base font-semibold text-ink dark:text-white">
          Computing requirement analytics…
        </p>
        <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Verifying quotations and evaluating all 10 project dimensions.
        </p>
      </section>
    );
  }

  if (error) {
    return (
      <section
        role="alert"
        className="rounded-2xl border border-rose-200 bg-rose-50/70 p-6 dark:border-rose-900/60 dark:bg-rose-950/30"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
            <div>
              <h3 className="font-display text-base font-semibold text-rose-900 dark:text-rose-200">
                Unable to render insights
              </h3>
              <p className="mt-1 text-sm text-rose-700 dark:text-rose-300">{error}</p>
            </div>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-lg border border-rose-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 dark:border-rose-800 dark:bg-[#13161E] dark:text-rose-300"
            >
              Retry
            </button>
          )}
        </div>
      </section>
    );
  }

  if (!analysis || dimensions.length === 0) {
    return (
      <section
        aria-label="No Analytics Available"
        className="rounded-2xl border border-hairline bg-white p-10 text-center dark:border-[#232834] dark:bg-[#13161E]"
      >
        <BarChart3 className="mx-auto h-8 w-8 text-neutral-400 dark:text-neutral-500" />
        <h3 className="mt-3 font-display text-lg font-semibold text-ink dark:text-white">
          No analysis data available
        </h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-neutral-500 dark:text-neutral-400">
          Submit a client request to view readiness scores, 10-dimension coverage, vague-term risk
          audits, and verbatim evidence verification logs.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top KPI summary row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-hairline bg-white p-4 shadow-card dark:border-[#232834] dark:bg-[#13161E]">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">
            Readiness Score
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className={`font-display text-3xl font-bold ${getReadinessColor(readinessScore)}`}>
              {readinessScore}
            </span>
            <span className="font-mono text-xs text-neutral-400">/ 100</span>
          </div>
          <p className="mt-1 text-xs font-medium text-neutral-600 dark:text-neutral-300">
            {readinessLabel}
          </p>
        </div>

        <div className="rounded-2xl border border-hairline bg-white p-4 shadow-card dark:border-[#232834] dark:bg-[#13161E]">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">
            Dimension Coverage
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold text-emerald-600 dark:text-emerald-400">
              {counts.confirmed}
            </span>
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              confirmed · {counts.unclear} unclear · {counts.missing} missing
            </span>
          </div>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Across 10 canonical dimensions
          </p>
        </div>

        <div className="rounded-2xl border border-hairline bg-white p-4 shadow-card dark:border-[#232834] dark:bg-[#13161E]">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">
            Vague-Term Risk
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold text-amber-600 dark:text-amber-400">
              {vagueTerms.length}
            </span>
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              flagged phrases
            </span>
          </div>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            {vagueTerms.filter((v) => v.riskLevel === 'HIGH').length} high-risk ambiguities
          </p>
        </div>

        <div className="rounded-2xl border border-hairline bg-white p-4 shadow-card dark:border-[#232834] dark:bg-[#13161E]">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">
            Evidence Integrity
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold text-orbit-500 dark:text-orbit-400">
              {verifiedCount}
            </span>
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              verified · {downgradedCount} downgraded
            </span>
          </div>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Zero-Assumption quotation guard
          </p>
        </div>
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* A. Readiness Doughnut Chart */}
        <section
          aria-label="Project Readiness Breakdown"
          className="rounded-2xl border border-hairline bg-white p-5 shadow-card lg:col-span-5 dark:border-[#232834] dark:bg-[#13161E]"
        >
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-ink dark:text-white">
                Readiness Breakdown
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Confirmed vs. unclear vs. missing requirements
              </p>
            </div>
            <span className="rounded-full border border-hairline px-2.5 py-0.5 font-mono text-[11px] text-neutral-600 dark:border-[#232834] dark:text-neutral-300">
              {analysis.engine === 'gemini' ? 'Gemini + Guard' : 'Rule Engine'}
            </span>
          </div>

          <div className="relative mx-auto h-64 w-full max-w-[280px]">
            <Doughnut data={doughnutData} options={doughnutOptions} />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pb-8">
              <span className={`font-display text-4xl font-bold ${getReadinessColor(readinessScore)}`}>
                {readinessScore}%
              </span>
              <span className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-neutral-400">
                Readiness
              </span>
            </div>
          </div>
        </section>

        {/* B. Ten-Dimension Bar Chart */}
        <section
          aria-label="Ten Requirement Dimensions Status"
          className="rounded-2xl border border-hairline bg-white p-5 shadow-card lg:col-span-7 dark:border-[#232834] dark:bg-[#13161E]"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-ink dark:text-white">
                10-Dimension Scope Audit
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Requirement clarity across all 10 canonical brief dimensions
              </p>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Confirmed
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Unclear
              </span>
              <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                Missing
              </span>
            </div>
          </div>

          <div className="h-72 w-full">
            <Bar data={barData} options={barOptions} />
          </div>
        </section>
      </div>

      {/* Bottom Audit Panels */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* C. Vague-Term Risk Audit */}
        <section
          aria-label="Vague-Term Risk Audit"
          className="rounded-2xl border border-hairline bg-white p-5 shadow-card dark:border-[#232834] dark:bg-[#13161E]"
        >
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <h3 className="font-display text-base font-semibold text-ink dark:text-white">
                Vague-Term Risk Audit
              </h3>
            </div>
            <span className="font-mono text-xs text-neutral-500 dark:text-neutral-400">
              {vagueTerms.length} detected
            </span>
          </div>

          {vagueTerms.length === 0 ? (
            <div className="rounded-xl border border-dashed border-hairline p-6 text-center dark:border-[#232834]">
              <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-500" />
              <p className="mt-2 text-sm font-medium text-ink dark:text-white">
                No common vague buzzwords detected
              </p>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                The client request uses concrete terminology.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {vagueTerms.map((item, idx) => (
                <li
                  key={`${item.term}-${idx}`}
                  className="rounded-xl border border-hairline bg-paper/50 p-3.5 dark:border-[#232834] dark:bg-[#0D1017]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-ink dark:text-white">
                        “{item.matchedText || item.term}”
                      </span>
                      {item.occurrences > 1 && (
                        <span className="font-mono text-[11px] text-neutral-500">
                          ×{item.occurrences}
                        </span>
                      )}
                    </div>
                    <span
                      className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        RISK_BADGE_CLASSES[item.riskLevel] || RISK_BADGE_CLASSES.MEDIUM
                      }`}
                    >
                      {item.riskLevel} Risk
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                    {item.explanation}
                  </p>
                  <p className="mt-2 flex items-start gap-1.5 text-xs text-orbit-600 dark:text-orbit-400">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{item.suggestedClarification}</span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* D. Verification Log */}
        <section
          aria-label="Evidence Verification Log"
          className="rounded-2xl border border-hairline bg-white p-5 shadow-card dark:border-[#232834] dark:bg-[#13161E]"
        >
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-orbit-500" />
              <h3 className="font-display text-base font-semibold text-ink dark:text-white">
                Evidence Verification Log
              </h3>
            </div>
            <span className="font-mono text-xs text-neutral-500 dark:text-neutral-400">
              {verifiedCount} verified · {downgradedCount} downgraded
            </span>
          </div>

          <ul className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
            {verificationEntries.map((entry) => {
              const isVerified = entry.action === 'VERIFIED';
              const isDowngraded = entry.action === 'DOWNGRADED';

              return (
                <li
                  key={entry.dimensionKey}
                  onClick={() => onJumpToDimension?.(entry.dimensionKey)}
                  className={`rounded-xl border p-3 transition ${
                    onJumpToDimension ? 'cursor-pointer hover:border-orbit-400/60' : ''
                  } ${
                    isDowngraded
                      ? 'border-rose-200 bg-rose-50/50 dark:border-rose-900/50 dark:bg-rose-950/20'
                      : isVerified
                      ? 'border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/40 dark:bg-emerald-950/15'
                      : 'border-hairline bg-paper/40 dark:border-[#232834] dark:bg-[#0D1017]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isVerified ? (
                        <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      ) : isDowngraded ? (
                        <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                      ) : (
                        <span className="h-2 w-2 rounded-full bg-neutral-400" />
                      )}
                      <span className="text-sm font-semibold text-ink dark:text-white">
                        {entry.dimensionLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 font-mono text-[10px]">
                      {isDowngraded && (
                        <span className="text-neutral-500 line-through">
                          {entry.originalStatus}
                        </span>
                      )}
                      <span
                        className={`rounded-full border px-2 py-0.5 font-semibold ${
                          STATUS_META[entry.finalStatus]?.badgeClass || STATUS_META.MISSING.badgeClass
                        }`}
                      >
                        {entry.finalStatus}
                      </span>
                    </div>
                  </div>

                  {entry.quote ? (
                    <blockquote
                      className={`mt-2 rounded-lg border-l-2 px-2.5 py-1.5 font-mono text-xs ${
                        isVerified
                          ? 'border-emerald-500 bg-white/70 text-neutral-700 dark:bg-[#13161E] dark:text-neutral-300'
                          : 'border-rose-500 bg-white/70 text-rose-700 line-through dark:bg-[#13161E] dark:text-rose-300'
                      }`}
                    >
                      “{entry.quote}”
                    </blockquote>
                  ) : null}

                  <p className="mt-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                    {entry.reason}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
