import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { PIPELINE_STAGES } from '../data/constants.js';
import ProgressBar from './ui/ProgressBar.jsx';
import ValidationBanner from './ui/ValidationBanner.jsx';
import Button from './ui/Button.jsx';
import styles from './PipelineLoader.module.css';

export default function PipelineLoader({
  activeStage = 0,
  channel = 'WhatsApp',
  error = null,
  onRetry,
  onCancel,
}) {
  const pct = Math.min(100, Math.round(((activeStage + 1) / PIPELINE_STAGES.length) * 100));
  const currentStageMeta = PIPELINE_STAGES[Math.min(activeStage, PIPELINE_STAGES.length - 1)];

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
                : `Stage ${currentStageMeta.code}: ${currentStageMeta.title}`}
            </p>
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
            const done = !error && idx < activeStage;
            const current = !error && idx === activeStage;
            const failed = Boolean(error) && idx === activeStage;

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

        {error ? (
          <>
            <div style={{ marginTop: 18 }}>
              <ValidationBanner
                tone="error"
                title="Unable to complete pipeline"
                message={error}
              />
            </div>
            <div className={styles.errorActions}>
              <Button variant="secondary" icon={ArrowLeft} onClick={onCancel}>
                Back to Intake
              </Button>
              <Button variant="primary" icon={RefreshCw} onClick={onRetry}>
                Retry Analysis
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
