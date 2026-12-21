import React, { useRef } from 'react';
import {
  AlertCircle, ArrowRight, CheckCircle2, FileSearch, ImagePlus,
  MessageSquare, ShieldCheck, Sparkles, X,
} from 'lucide-react';
import { SAMPLE_REQUESTS } from '../data/samples.js';

const CHANNELS = ['WhatsApp', 'Email', 'Slack', 'Teams', 'Notes'];

const TEN_DIMENSIONS = [
  'Channel', 'Pages / Screens', 'Required Features', 'Design Expectations',
  'Content Provider', 'Budget Range', 'Deadline', 'Hosting & Domain',
  'Revisions', 'Acceptance Criteria',
];

export default function IntakeView({
  rawText = '',
  channel = 'WhatsApp',
  projectHint = '',
  imagePreview = null,
  validationError,
  apiError,
  geminiConfigured = false,
  onChangeRawText,
  onChangeChannel,
  onChangeProjectHint,
  onSelectImage,
  onClearImage,
  onSelectSample,
  onSubmit,
}) {
  const fileInputRef = useRef(null);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      return;
    }

    const reader = new FileReader();

    reader.onload = () =>
      onSelectImage?.({
        name: file.name,
        mimeType: file.type,
        dataUrl: reader.result,
      });

    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleKeyDown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      onSubmit?.();
    }
  };

  return (
    <main className="orbit-grid-bg min-h-[calc(100vh-4rem)]">
      <div className="mx-auto max-w-4xl px-4 pb-20 pt-10 sm:px-6 sm:pt-14">

        <div className="mb-8 text-center animate-fade-up">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-hairline bg-white px-3.5 py-1 font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-600 shadow-card dark:border-[#232834] dark:bg-[#13161E] dark:text-neutral-300">
            <span className="h-1.5 w-1.5 rounded-full bg-orbit-500" />
            <span>01 / Zero-Assumption Brief Engine</span>
          </div>

          <h1 className="mx-auto max-w-2xl font-display text-4xl font-bold leading-[1.06] tracking-[-0.035em] text-ink sm:text-[3.25rem] dark:text-white">
            Turn vague requests into{' '}
            <span className="text-orbit-500 dark:text-orbit-400">
              clear briefs.
            </span>
          </h1>

          <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-neutral-600 sm:text-[1.05rem] dark:text-neutral-400">
            Paste a messy WhatsApp chat, email, or Slack note. ORBIT separates{' '}
            <strong className="font-semibold text-emerald-700 dark:text-emerald-400">
              confirmed facts
            </strong>
            ,{' '}
            <strong className="font-semibold text-amber-700 dark:text-amber-400">
              unclear wording
            </strong>
            , and{' '}
            <strong className="font-semibold text-rose-700 dark:text-rose-400">
              missing details
            </strong>{' '}
            — with ready-to-send client questions.
          </p>
        </div>

        <section
          aria-label="Client Request Input"
          className="rounded-2xl border border-hairline bg-white shadow-elevated transition dark:border-[#232834] dark:bg-[#13161E]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-3 sm:px-5 dark:border-[#232834]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400">
                Source
              </span>

              {CHANNELS.map((ch) => {
                const active = channel === ch;

                return (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => onChangeChannel?.(ch)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? 'bg-ink text-white dark:bg-orbit-500'
                        : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-[#1E2330]'
                    }`}
                  >
                    {ch}
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              value={projectHint}
              onChange={(e) => onChangeProjectHint?.(e.target.value)}
              placeholder="Project name (optional)"
              maxLength={100}
              className="w-full rounded-md border border-transparent bg-paper px-2.5 py-1 text-xs text-ink placeholder:text-neutral-400 focus:border-orbit-400 focus:bg-white focus:outline-none sm:w-48 dark:bg-[#0D1017] dark:text-white"
            />
          </div>

          <div className="p-4 sm:p-5">
            <textarea
              value={rawText}
              onChange={(e) => onChangeRawText?.(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={6}
              maxLength={15000}
              placeholder={'Paste a client request here — e.g. "Build a modern website quickly for our studio. Clean design, mobile-friendly, contact form, etc."'}
              className="w-full resize-y rounded-xl border border-transparent bg-transparent text-[15px] leading-relaxed text-ink placeholder:text-neutral-400 focus:outline-none dark:text-white dark:placeholder:text-neutral-500"
            />

            {imagePreview && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-hairline bg-paper p-2.5 dark:border-[#232834] dark:bg-[#0D1017]">
                <div className="flex items-center gap-3">
                  <img
                    src={imagePreview.dataUrl}
                    alt="Uploaded client message screenshot"
                    className="h-12 w-12 rounded-lg border border-hairline object-cover"
                  />

                  <div>
                    <p className="text-xs font-medium text-ink dark:text-white">
                      {imagePreview.name}
                    </p>

                    <p className="font-mono text-[10px] text-neutral-500">
                      {geminiConfigured
                        ? 'Ready for Gemini Vision extraction'
                        : 'Requires GEMINI_API_KEY for screenshot OCR'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClearImage}
                  aria-label="Remove uploaded screenshot"
                  className="rounded-md p-1 text-neutral-500 hover:bg-neutral-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {(validationError || apiError) && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{validationError || apiError}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-2xl border-t border-hairline bg-paper/60 px-4 py-3 sm:px-5 dark:border-[#232834] dark:bg-[#0E1118]/70">
            <div className="flex items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleFileChange}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-700 dark:border-[#232834] dark:bg-[#13161E] dark:text-neutral-300"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span>Attach Screenshot</span>
              </button>

              <span className="font-mono text-[11px] text-neutral-400">
                {rawText.length.toLocaleString()} / 15,000
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="hidden font-mono text-[10px] text-neutral-400 md:inline">
                Ctrl + Enter
              </span>

              <button
                type="button"
                onClick={onSubmit}
                className="group inline-flex items-center gap-2 rounded-xl bg-orbit-500 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-orbit-600"
              >
                <span>Analyze Request</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </button>
            </div>
          </div>
        </section>

        <div className="mt-6">
          <p className="mb-3 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
            Or try a real client request in one click
          </p>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {SAMPLE_REQUESTS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => onSelectSample?.(sample)}
                className="group rounded-xl border border-hairline bg-white p-3.5 text-left shadow-card transition hover:-translate-y-0.5 hover:border-orbit-300 hover:shadow-elevated dark:border-[#232834] dark:bg-[#13161E]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    {sample.channel}
                  </span>

                  <span className="rounded bg-paper px-1.5 py-0.5 font-mono text-[9px] font-medium text-neutral-600 dark:bg-[#0D1017] dark:text-neutral-400">
                    {sample.tag}
                  </span>
                </div>

                <p className="mt-2 font-display text-sm font-semibold text-ink group-hover:text-orbit-600 dark:text-white">
                  {sample.label}
                </p>

                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                  {sample.text.replace(/^Subject:.*\n+/i, '')}
                </p>
              </button>
            ))}
          </div>
        </div>

        <section className="mt-14 grid grid-cols-1 gap-4 border-t border-hairline pt-10 md:grid-cols-3 dark:border-[#232834]">
          {[
            {
              index: '01',
              icon: MessageSquare,
              title: 'Paste or upload',
              desc: 'Drop raw messages from WhatsApp, Email, Slack, or Teams — no formatting needed.',
            },
            {
              index: '02',
              icon: ShieldCheck,
              title: 'Zero-assumption check',
              desc: 'Every extracted fact links to a verbatim quote. Unstated items stay "To Be Confirmed."',
            },
            {
              index: '03',
              icon: FileSearch,
              title: 'Edit, ask & share',
              desc: 'Copy prioritized client questions, resolve replies live, and export a ready brief.',
            },
          ].map((step) => {
            const Icon = step.icon;

            return (
              <div
                key={step.index}
                className="rounded-xl border border-hairline bg-white/80 p-5 dark:border-[#232834] dark:bg-[#13161E]/80"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-orbit-500">
                    {step.index} /
                  </span>
                  <Icon className="h-4 w-4 text-neutral-400" />
                </div>

                <h2 className="mt-3 font-display text-base font-semibold text-ink dark:text-white">
                  {step.title}
                </h2>

                <p className="mt-1 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {step.desc}
                </p>
              </div>
            );
          })}
        </section>

        <section className="mt-8 rounded-xl border border-hairline bg-white/60 p-5 dark:border-[#232834] dark:bg-[#13161E]/60">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">
              <Sparkles className="h-3.5 w-3.5 text-orbit-500" />
              <span>10 Dimensions Checked On Every Request</span>
            </div>

            <span className="font-mono text-[10px] text-neutral-400">
              ZOD + VERBATIM QUOTE VERIFIED
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {TEN_DIMENSIONS.map((dim) => (
              <span
                key={dim}
                className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-white px-2.5 py-1 text-xs text-neutral-700 dark:border-[#232834] dark:bg-[#0D1017] dark:text-neutral-300"
              >
                <CheckCircle2 className="h-3 w-3 text-orbit-500" />
                {dim}
              </span>
            ))}
          </div>
        </section>

      </div>
    </main>
  );
}