import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { PIPELINE_STAGES } from '../data/constants.js';
import { normalizeApiError } from '../services/apiClient.js';
import ProgressBar from './ui/ProgressBar.jsx';
import ValidationBanner from './ui/ValidationBanner.jsx';
import Button from './ui/Button.jsx';
import styles from './PipelineLoader.module.css';

function mapUiStageStatus(idx, activeStage, error, job) {
  const stages = Array.isArray(job?.stages) ? job.stages : null;
  if (stages) {
    const keyGroups = [
      ['validate_inputs'],
      ['extract_and_ocr', 'analyze_requirements'],
      ['ambiguity_scan'],
      ['verify_evidence'],
      ['draft_brief', 'generate_questions', 'compute_readiness'],
    ];
    const group = stages.filter((s) => (keyGroups[idx] || []).includes(s.key));
    if (group.length > 0) {
      if (group.some((s) => s.status === 'failed')) return 'failed';
      if (group.some((s) => s.status === 'processing' || s.status === 'retrying')) return 'current';
      if (group.every((s) => s.status === 'completed')) return 'done';
      return 'pending';
    }
  }
  if (error) {
    if (idx < activeStage) return 'done';
    if (idx === activeStage) return 'failed';
    return 'pending';
  }
  if (idx < activeStage) return 'done';
  if (idx === activeStage) return 'current';
  return 'pending';
}

export default function PipelineLoader({
  activeStage = 0,
  channel = 'WhatsApp',
  error = null,
  job = null,
  onRetry,
  onCancel,
}) {
  const displayError = error
    ? normalizeApiError(error, 'Unable to complete analysis pipeline. Please try again.')
    : null;
  const pct =
    job && typeof job.progressPercent === 'number'
      ? Math.min(100, Math.max(5, Math.round(job.progressPercent)))
      : Math.min(100, Math.round(((activeStage + 1) / PIPELINE_STAGES.length) * 100));
  const currentStageMeta = PIPELINE_STAGES[Math.min(activeStage, PIPELINE_STAGES.length - 1)];
  const activeJobStage = Array.isArray(job?.stages)
    ? job.stages.find((s) => s.status === 'failed') ||
      job.stages.find((s) => s.status === 'processing' || s.status === 'retrying') ||
      job.stages.find((s) => s.key === job.currentStage)
    : null;
  const hasCheckpoint = Boolean(job?.checkpoints?.extracted);

  return (
    <section
      className={`${styles.wrapper} orbit-grid-bg`}
      aria-live="polite"
      aria-busy={!error}
    >
      <div className={styles.card}>
        <div className={styles.header}>
          <div>
            <p className={styles.eyebrow}>
              {error ? 'Pipeline Interrupted' : `ORBIT Pipeline Active · ${channel}`}
            </p>
            <h2 className={styles.title}>
              {error ? 'Analysis paused' : 'Analyzing your project request…'}
            </h2>
            <p className={styles.subtitle}>
              {error
                ? 'Review the message below and retry or return to the request form.'
                : activeJobStage?.label
                ? `${activeJobStage.label}${job.currentDocument ? ` — ${job.currentDocument}` : ''}`
                : `Stage ${currentStageMeta.code}: ${currentStageMeta.title}`}
            </p>
            {job && (
              <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, fontFamily: 'var(--font-mono)' }}>
                Status: {(job.status || 'processing').toUpperCase()}
                {job.pagesProcessed > 0 ? ` · ${job.pagesProcessed} page(s)` : ''}
                {job.screenshotsProcessed > 0 ? ` · ${job.screenshotsProcessed} screenshot(s)` : ''}
                {activeJobStage?.detail ? ` · ${activeJobStage.detail}` : ''}
              </p>
            )}
          </div>
          <div className={`${styles.spinnerBox} ${error ? styles.errorBox : ''}`}>
            {error ? (
              <AlertTriangle size={22} />
            ) : (
              <Loader2 size={22} className="animate-spin" />
            )}
          </div>
        </div>

        <ol className={styles.stageList}>
          {PIPELINE_STAGES.map((stage, idx) => {
            const state = mapUiStageStatus(idx, activeStage, displayError, job);
            const done = state === 'done';
            const current = state === 'current';
            const failed = state === 'failed';

            const cls = failed
              ? styles.stageError
              : done
              ? styles.stageDone
              : current
              ? styles.stageCurrent
              : '';

            return (
              <li key={stage.code} className={`${styles.stageItem} ${cls}`}>
                {done ? (
                  <CheckCircle2 size={16} aria-hidden="true" />
                ) : current ? (
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                ) : failed ? (
                  <AlertTriangle size={16} aria-hidden="true" />
                ) : (
                  <span className={styles.stageDot} aria-hidden="true" />
                )}
                <span className={styles.stageCode}>{stage.code}</span>
                <span className={styles.stageLabel}>{stage.label}</span>
              </li>
            );
          })}
        </ol>

        {displayError ? (
          <>
            <div style={{ marginTop: 18 }}>
              <ValidationBanner
                tone="error"
                title="Unable to complete pipeline"
                message={displayError}
              />
            </div>
            <div className={styles.errorActions}>
              <Button variant="secondary" icon={ArrowLeft} onClick={onCancel}>
                Back to Intake
              </Button>
              <Button variant="primary" icon={RefreshCw} onClick={onRetry}>
                {hasCheckpoint ? 'Resume from Checkpoint' : 'Retry Analysis'}
              </Button>
            </div>
          </>
        ) : (
          <div className={styles.progressSection}>
            <ProgressBar
              value={pct}
              tone="orbit"
              size="md"
              label="Pipeline progress"
              showPercent
            />
            <div className={styles.footerNote}>
              <span>Zero-assumption verification enabled</span>
              <span>
                Step {Math.min(activeStage + 1, PIPELINE_STAGES.length)} / {PIPELINE_STAGES.length}
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
