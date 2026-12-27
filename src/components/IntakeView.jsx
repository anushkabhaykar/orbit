import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileSearch,
  ImagePlus,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { CHANNELS, MAX_REQUEST_CHARS, TEN_DIMENSIONS } from '../data/constants.js';
import { SAMPLE_REQUESTS } from '../data/samples.js';
import { validateDocumentFile, validateRequestInput } from '../utils/validators.js';
import Badge from './ui/Badge.jsx';
import Button from './ui/Button.jsx';
import ValidationBanner from './ui/ValidationBanner.jsx';
import styles from './IntakeView.module.css';

export default function IntakeView({
  geminiConfigured = false,
  initialDraft = null,
  isSubmitting = false,
  onSubmitAnalysis,
  onSubmitIngestion,
}) {
  const [rawText, setRawText] = useState(() => initialDraft?.rawText || '');
  const [channel, setChannel] = useState(() => initialDraft?.channel || 'WhatsApp');
  const [projectHint, setProjectHint] = useState(() => initialDraft?.projectHint || '');
  const [imagePreview, setImagePreview] = useState(() =>
    initialDraft?.imageBase64
      ? {
          name: initialDraft.imageFilename || 'uploaded-screenshot',
          mimeType: initialDraft.imageMimeType || 'image/png',
          dataUrl: initialDraft.imageBase64,
        }
      : null
  );
  const [attachedFiles, setAttachedFiles] = useState(() =>
    Array.isArray(initialDraft?.files) ? initialDraft.files : []
  );
  const [validationError, setValidationError] = useState(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef(null);

  const processFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;

    if (attachedFiles.length + incoming.length > 10) {
      setValidationError('You can attach at most 10 files per brief.');
      return;
    }

    for (const file of incoming) {
      const err = validateDocumentFile(file);
      if (err) {
        setValidationError(err);
        return;
      }
    }

    setValidationError(null);

    // If a single image was dropped with no prior files, keep visual preview too
    if (
      incoming.length === 1 &&
      attachedFiles.length === 0 &&
      (incoming[0].type.startsWith('image/') ||
        /\.(png|jpe?g|webp|gif|svg)$/i.test(incoming[0].name || ''))
    ) {
      const file = incoming[0];
      const lower = String(file.name || '').toLowerCase();
      const inferredMime =
        file.type ||
        (lower.endsWith('.svg')
          ? 'image/svg+xml'
          : lower.endsWith('.webp')
          ? 'image/webp'
          : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
          ? 'image/jpeg'
          : lower.endsWith('.gif')
          ? 'image/gif'
          : 'image/png');
      const reader = new FileReader();
      reader.onload = () => {
        setImagePreview({
          name: file.name,
          mimeType: inferredMime,
          dataUrl: reader.result,
        });
      };
      reader.onerror = () => setValidationError(`Could not read ${file.name}.`);
      reader.readAsDataURL(file);
      return;
    }

    // Read multi-modal batch (or PDF / DOCX / EML / multiple screenshots)
    Promise.all(
      incoming.map(
        (file) =>
          new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({
                filename: file.name,
                mimeType: file.type || '',
                size: file.size,
                contentBase64: String(reader.result || ''),
              });
            reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
            reader.readAsDataURL(file);
          })
      )
    )
      .then((encoded) => {
        if (imagePreview) {
          setImagePreview(null);
        }
        setAttachedFiles((prev) => [...prev, ...encoded].slice(0, 10));
      })
      .catch((err) => setValidationError(err?.message || 'File read failed.'));
  };

  const handleFileChange = (e) => {
    if (e.target.files?.length) processFiles(e.target.files);
    e.target.value = '';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) processFiles(e.dataTransfer.files);
  };

  const handleSelectSample = (sample) => {
    setRawText(sample.text);
    setChannel(sample.channel);
    setProjectHint(sample.projectHint);
    setValidationError(null);
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    if (attachedFiles.length > 0 && onSubmitIngestion) {
      const ingestPayload = {
        rawText,
        channel,
        projectHint,
        files: attachedFiles,
      };
      const err = validateRequestInput(ingestPayload);
      if (err) {
        setValidationError(err);
        return;
      }
      setValidationError(null);
      await onSubmitIngestion(ingestPayload);
      return;
    }

    const payload = {
      rawText,
      channel,
      projectHint,
      imageBase64: imagePreview?.dataUrl || undefined,
      imageMimeType: imagePreview?.mimeType || undefined,
      imageFilename: imagePreview?.name || undefined,
    };

    const err = validateRequestInput(payload);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    await onSubmitAnalysis?.(payload);
  };

  const handleKeyDown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className={`${styles.wrap} orbit-grid-bg`}>
      <div className={styles.hero}>
        <h1 className={styles.heading}>
          Turn vague requests into{' '}
          <span className={styles.accent}>clear briefs.</span>
        </h1>
        <p className={styles.lead}>
          Paste a messy WhatsApp chat, email, or Slack note. ORBIT separates{' '}
          <strong style={{ color: 'var(--confirmed-accent)' }}>confirmed facts</strong>,{' '}
          <strong style={{ color: 'var(--unclear-accent)' }}>unclear wording</strong>, and{' '}
          <strong style={{ color: 'var(--missing-accent)' }}>missing details</strong>{' '}
          — with ready-to-send client questions.
        </p>
      </div>

      <section
        aria-label="Client request upload area"
        className={`${styles.composer} ${isDragging ? styles.composerDragging : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
      >
        <div className={styles.composerTop}>
          <div className={styles.channelGroup} role="radiogroup" aria-label="Source channel">
            <span className={styles.channelLabel}>Source</span>
            {CHANNELS.map((ch) => (
              <button
                key={ch}
                type="button"
                role="radio"
                aria-checked={channel === ch}
                onClick={() => setChannel(ch)}
                className={`${styles.channelBtn} ${channel === ch ? styles.channelActive : ''}`}
              >
                {ch}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={projectHint}
            onChange={(e) => setProjectHint(e.target.value)}
            placeholder="Project name (optional)"
            maxLength={100}
            aria-label="Optional project name"
            className={styles.hintInput}
          />
        </div>

        <div className={styles.textareaWrap}>
          <textarea
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              if (validationError) setValidationError(null);
            }}
            onKeyDown={handleKeyDown}
            rows={6}
            maxLength={MAX_REQUEST_CHARS}
            aria-label="Client request message"
            placeholder='Paste a client request here — or drag & drop a screenshot. e.g. "Build a modern website quickly for our studio. Clean design, mobile-friendly, contact form, etc."'
            className={styles.textarea}
          />

          {imagePreview && (
            <div className={styles.dropPreview}>
              <div className={styles.dropMeta}>
                <img
                  src={imagePreview.dataUrl}
                  alt="Uploaded client message screenshot"
                  className={styles.thumb}
                />
                <div>
                  <p style={{ fontSize: 13, fontWeight: 600 }}>{imagePreview.name}</p>
                  <p className="font-mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    {geminiConfigured
                      ? 'Ready for Hybrid OCR + Gemini Vision extraction'
                      : 'Ready for local OCR + Zero-Assumption analysis'}
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                icon={X}
                onClick={() => setImagePreview(null)}
                aria-label="Remove screenshot"
              />
            </div>
          )}

          {attachedFiles.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {attachedFiles.map((f, idx) => (
                <div
                  key={`${f.filename}-${idx}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-default)',
                    background: 'var(--bg-surface-subtle)',
                    fontSize: 12,
                  }}
                >
                  <span>
                    {f.filename} ({Math.max(1, Math.round((f.size || 0) / 1024))} KB)
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${f.filename}`}
                    onClick={() =>
                      setAttachedFiles((prev) => prev.filter((_, i) => i !== idx))
                    }
                    style={{
                      border: 'none',
                      background: 'transparent',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {validationError && (
            <div style={{ marginTop: 12 }}>
              <ValidationBanner
                tone="error"
                title="Check your input"
                message={validationError}
                onDismiss={() => setValidationError(null)}
              />
            </div>
          )}
        </div>

        <div className={styles.composerBottom}>
          <div className={styles.bottomLeft}>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.eml,.txt,.md,.svg,image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
              onChange={handleFileChange}
              style={{ display: 'none' }}
            />
            <Button
              variant="secondary"
              size="sm"
              icon={ImagePlus}
              onClick={() => fileInputRef.current?.click()}
            >
              Attach Files / Screenshots
            </Button>
            <span className={styles.counter}>
              {rawText.length.toLocaleString()} / {MAX_REQUEST_CHARS.toLocaleString()}
            </span>
          </div>

          <div className={styles.bottomRight}>
            <span className={styles.shortcut}>Ctrl + Enter</span>
            <Button
              variant="primary"
              size="lg"
              icon={ArrowRight}
              loading={isSubmitting}
              disabled={isSubmitting}
              onClick={handleSubmit}
            >
              Analyze Request
            </Button>
          </div>
        </div>
      </section>

      <section className={styles.samplesSection} aria-label="Sample client requests">
        <p className={styles.sectionEyebrow}>Or load a real client request in one click</p>
        <div className={styles.samplesGrid}>
          {SAMPLE_REQUESTS.map((sample) => (
            <button
              key={sample.id}
              type="button"
              className={styles.sampleCard}
              onClick={() => handleSelectSample(sample)}
            >
              <div className={styles.sampleTop}>
                <Badge tone="neutral" mono>
                  {sample.channel}
                </Badge>
                <Badge tone="orbit" mono>
                  {sample.tag}
                </Badge>
              </div>
              <p className={styles.sampleTitle}>{sample.label}</p>
              <p className={styles.sampleDesc}>
                {sample.text.replace(/^Subject:.*\n+/i, '')}
              </p>
            </button>
          ))}
        </div>
      </section>

      <section className={styles.stepsGrid} aria-label="How ORBIT works">
        {[
          {
            idx: '01 /',
            icon: MessageSquare,
            title: 'Paste or upload',
            desc: 'Drop raw messages from WhatsApp, Email, Slack, or Teams — zero formatting needed.',
          },
          {
            idx: '02 /',
            icon: ShieldCheck,
            title: 'Zero-assumption check',
            desc: 'Every extracted fact links to a verbatim quote. Unstated items stay "To Be Confirmed."',
          },
          {
            idx: '03 /',
            icon: FileSearch,
            title: 'Edit, resolve & export',
            desc: 'Copy prioritized client questions, resolve replies live, and download a clean PDF brief.',
          },
        ].map((step) => {
          const Icon = step.icon;
          return (
            <div key={step.idx} className={styles.stepCard}>
              <div className={styles.stepTop}>
                <span className={styles.stepNum}>{step.idx}</span>
                <Icon size={16} style={{ color: 'var(--text-subtle)' }} aria-hidden="true" />
              </div>
              <h2 className={styles.stepTitle}>{step.title}</h2>
              <p className={styles.stepDesc}>{step.desc}</p>
            </div>
          );
        })}
      </section>

      <section className={styles.dimBox} aria-label="Ten evaluated dimensions">
        <div className={styles.dimHeader}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Sparkles size={14} style={{ color: 'var(--orbit-500)' }} aria-hidden="true" />
            10 Dimensions Checked On Every Request
          </span>
          <span>VERBATIM QUOTE VERIFIED</span>
        </div>
        <div className={styles.dimChips}>
          {TEN_DIMENSIONS.map((dim) => (
            <span key={dim} className={styles.dimChip}>
              <CheckCircle2 size={13} style={{ color: 'var(--orbit-500)' }} aria-hidden="true" />
              {dim}
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}
