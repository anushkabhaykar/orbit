import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'react-toastify';
import { DEFAULT_THEME, MAX_SAVED_BRIEFS, PIPELINE_STAGES, STORAGE_KEYS } from '../data/constants.js';
import { applyTheme, getStartupTheme } from '../utils/theme.js';
import {
  deleteBriefApi,
  enqueueAnalysisJobApi,
  fetchAdminMe,
  fetchApiHealth,
  fetchBriefsApi,
  fetchJobStatusApi,
  fetchNotificationsApi,
  importLocalBriefsApi,
  loginAdmin,
  loginDemoAdmin,
  logoutAdmin,
  markNotificationsReadApi,
  normalizeApiError,
  patchBriefApi,
  resolveQuestionApi,
  retryJobApi,
} from '../services/apiClient.js';
import { validateRequestInput } from '../utils/validators.js';
import { exportBriefToPdf, exportSowPdf, triggerPrintView } from '../utils/pdfExporter.js';

const WorkspaceContext = createContext(null);

function getInitialDarkMode() {
  return getStartupTheme() === 'dark';
}

function readPendingLocalBriefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.BRIEFS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) =>
        item &&
        typeof item === 'object' &&
        typeof item.title === 'string' &&
        item.title.trim().length > 0 &&
        Array.isArray(item.dimensions)
    );
  } catch {
    return [];
  }
}

export function WorkspaceProvider({ children }) {
  const [darkMode, setDarkMode] = useState(getInitialDarkMode);
  const [adminUser, setAdminUser] = useState(null);
  const [adminAuthLoading, setAdminAuthLoading] = useState(true);
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [briefs, setBriefs] = useState([]);
  const [activeBriefId, setActiveBriefId] = useState(null);
  const [pendingLocalBriefs, setPendingLocalBriefs] = useState([]);
  const [localMigrationDismissed, setLocalMigrationDismissed] = useState(false);
  const [isImportingLocal, setIsImportingLocal] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [health, setHealth] = useState({
    ok: false,
    online: false,
    storage: 'postgres',
    postgres: 'unavailable',
    python: 'unavailable',
    geminiConfigured: false,
    mode: 'rule-based',
  });

  // Pipeline state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [pipelineStage, setPipelineStage] = useState(0);
  const [pipelineChannel, setPipelineChannel] = useState('WhatsApp');
  const [pipelineError, setPipelineError] = useState(null);
  const [analysisJob, setAnalysisJob] = useState(null);
  const [lastPayload, setLastPayload] = useState(null);

  // UI overlays
  const [historyOpen, setHistoryOpen] = useState(false);
  const [engineInfoOpen, setEngineInfoOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.SIDEBAR_COLLAPSED) === 'true';
    } catch {
      return false;
    }
  });

  // Auto-save indicator
  const [saveState, setSaveState] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
  const saveTimerRef = useRef(null);
  const stageTimersRef = useRef([]);
  const jobStreamRef = useRef(null);
  const jobPollRef = useRef(null);
  const activeRequestSeqRef = useRef(0);

  // Always initialize storage to Light Mode on startup so refreshes/restarts open in Light Mode
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, DEFAULT_THEME);
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Sync active theme onto <html> (in-session toggle stays scoped to current session)
  useEffect(() => {
    applyTheme(darkMode ? 'dark' : DEFAULT_THEME);
  }, [darkMode]);

  const clearAdminState = useCallback(() => {
    setAdminUser(null);
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const res = await fetchNotificationsApi(30);
      setNotifications(res.items || []);
      setUnreadNotifications(Number(res.unreadCount || 0));
    } catch {
      // Ignore transient polling failures
    }
  }, []);

  const markNotificationsRead = useCallback(
    async (id = null) => {
      try {
        await markNotificationsReadApi(id);
        await refreshNotifications();
      } catch {
        // Ignore
      }
    },
    [refreshNotifications]
  );

  // Real-time PM notifications via SSE with clean polling fallback
  useEffect(() => {
    if (workspaceLoading) return undefined;
    refreshNotifications();

    let source = null;
    if (typeof EventSource !== 'undefined') {
      try {
        source = new EventSource('/api/notifications/stream', { withCredentials: true });
        source.addEventListener('notification', (ev) => {
          try {
            const note = JSON.parse(ev.data);
            setNotifications((prev) => [note, ...prev.filter((p) => p.id !== note.id)].slice(0, 30));
            setUnreadNotifications((c) => c + 1);
            if (
              ['client_answer', 'question_resolved', 'clarification_insufficient'].includes(
                note?.eventType
              )
            ) {
              fetchBriefsApi(MAX_SAVED_BRIEFS)
                .then((items) => setBriefs(items))
                .catch(() => {});
            }
          } catch {
            // Ignore malformed SSE payload
          }
        });
      } catch {
        source = null;
      }
    }

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshNotifications();
      }
    }, 25_000);

    return () => {
      clearInterval(interval);
      if (source) source.close();
    };
  }, [workspaceLoading, refreshNotifications]);

  const handlePossibleAuthError = useCallback(
    (err) => {
      if (err?.status === 401 && String(err?.message || '').toLowerCase().includes('admin')) {
        clearAdminState();
        toast.info('Your administrator session expired. Please sign in again.');
        return true;
      }
      return false;
    },
    [clearAdminState]
  );

  const loadWorkspaceBriefs = useCallback(async () => {
    const items = await fetchBriefsApi(MAX_SAVED_BRIEFS);
    setBriefs(items);
    setActiveBriefId((prev) =>
      prev && items.some((b) => b.id === prev) ? prev : items[0]?.id || null
    );
    return items;
  }, []);

  // Boot: load open workspace immediately (NO user login/signup) and check admin session separately
  useEffect(() => {
    let mounted = true;

    (async () => {
      const [status, currentAdmin, items] = await Promise.all([
        fetchApiHealth(),
        fetchAdminMe().catch(() => null),
        fetchBriefsApi(MAX_SAVED_BRIEFS).catch(() => []),
      ]);
      if (!mounted) return;
      setHealth(status);
      setAdminUser(currentAdmin);
      setPendingLocalBriefs(readPendingLocalBriefs());
      setBriefs(items);
      setActiveBriefId(null);
      setAdminAuthLoading(false);
      setWorkspaceLoading(false);
    })();

    return () => {
      mounted = false;
      stageTimersRef.current.forEach(clearTimeout);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (jobStreamRef.current) jobStreamRef.current.close();
      if (jobPollRef.current) clearInterval(jobPollRef.current);
    };
  }, []);

  const activeBrief = useMemo(
    () => briefs.find((b) => b.id === activeBriefId) || null,
    [briefs, activeBriefId]
  );

  const loginAdminSession = useCallback(async ({ email, password }) => {
    const signedInAdmin = await loginAdmin({ email, password });
    setAdminUser(signedInAdmin);
    toast.success(`Signed in as Administrator (${signedInAdmin.email}).`);
    return signedInAdmin;
  }, []);

  const loginDemoAdminSession = useCallback(async () => {
    const signedInAdmin = await loginDemoAdmin();
    setAdminUser(signedInAdmin);
    toast.success(`Signed in as Demo Administrator (${signedInAdmin.email}).`);
    return signedInAdmin;
  }, []);

  const logoutAdminSession = useCallback(async () => {
    try {
      await logoutAdmin();
    } catch {
      // Clear local admin state even if server is temporarily unreachable
    } finally {
      clearAdminState();
      toast.info('Signed out of Admin Portal.');
    }
  }, [clearAdminState]);

  const importLocalBriefs = useCallback(async () => {
    const localItems = readPendingLocalBriefs();
    if (localItems.length === 0) {
      setPendingLocalBriefs([]);
      return { importedCount: 0, skippedCount: 0 };
    }
    setIsImportingLocal(true);
    try {
      const res = await importLocalBriefsApi(localItems);
      await loadWorkspaceBriefs();
      try {
        localStorage.removeItem(STORAGE_KEYS.BRIEFS);
        localStorage.removeItem(STORAGE_KEYS.ACTIVE_ID);
      } catch {
        // Ignore
      }
      setPendingLocalBriefs([]);
      if (res.importedCount > 0) {
        toast.success(
          `Imported ${res.importedCount} local brief(s) into PostgreSQL${
            res.skippedCount > 0 ? ` (${res.skippedCount} duplicate skipped)` : ''
          }.`
        );
      } else {
        toast.info(
          `All ${res.skippedCount} local brief(s) already existed in your workspace.`
        );
      }
      return res;
    } catch (err) {
      toast.error(err?.message || 'Failed to import local briefs.');
      throw err;
    } finally {
      setIsImportingLocal(false);
    }
  }, [loadWorkspaceBriefs]);

  const dismissLocalMigration = useCallback(() => {
    setLocalMigrationDismissed(true);
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEYS.SIDEBAR_COLLAPSED, String(next));
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const clearPipelineTimers = useCallback(() => {
    stageTimersRef.current.forEach(clearTimeout);
    stageTimersRef.current = [];
    if (jobStreamRef.current) {
      jobStreamRef.current.close();
      jobStreamRef.current = null;
    }
    if (jobPollRef.current) {
      clearInterval(jobPollRef.current);
      jobPollRef.current = null;
    }
  }, []);

  const mapJobToUiStage = useCallback((job) => {
    if (!job) return 0;
    if (job.status === 'completed') return PIPELINE_STAGES.length;
    const stageKey = String(job.currentStage || '');
    if (stageKey === 'validate_inputs') return 0;
    if (stageKey === 'extract_and_ocr' || stageKey === 'analyze_requirements') return 1;
    if (stageKey === 'ambiguity_scan') return 2;
    if (stageKey === 'verify_evidence') return 3;
    if (stageKey === 'draft_brief' || stageKey === 'generate_questions' || stageKey === 'compute_readiness') return 4;
    const p = Number(job.progressPercent ?? job.progress ?? 0);
    if (p < 20) return 0;
    if (p < 42) return 1;
    if (p < 65) return 2;
    if (p < 85) return 3;
    return 4;
  }, []);

  const trackBackgroundJob = useCallback(
    (initialJob, { isDocumentBatch = false, requestSeq } = {}) =>
      new Promise((resolve) => {
        let settled = false;

        const finishWithJob = async (job) => {
          if (settled || !job) return;
          if (requestSeq !== undefined && requestSeq !== activeRequestSeqRef.current) {
            settled = true;
            clearPipelineTimers();
            resolve({ ok: false, cancelled: true });
            return;
          }
          setAnalysisJob(job);
          setPipelineStage(mapJobToUiStage(job));

          if (job.status === 'completed') {
            settled = true;
            clearPipelineTimers();
            const items = await fetchBriefsApi(MAX_SAVED_BRIEFS).catch(() => []);
            if (requestSeq !== undefined && requestSeq !== activeRequestSeqRef.current) {
              resolve({ ok: false, cancelled: true });
              return;
            }
            const targetBrief =
              (job.briefId && items.find((b) => b.id === job.briefId)) ||
              items[0] ||
              null;
            if (items.length > 0) setBriefs(items);
            if (targetBrief) setActiveBriefId(targetBrief.id);
            setIsAnalyzing(false);

            const conflictCount = Number(job.result?.contradictionCount || 0);
            if (conflictCount > 0) {
              toast.warning(
                `Ingested ${job.result?.fileCount || 1} file(s). ${conflictCount} contradiction(s) flagged for review!`
              );
              refreshNotifications();
            } else {
              toast.success(
                isDocumentBatch
                  ? 'Multi-modal documents analyzed & saved to PostgreSQL.'
                  : 'Analysis complete & saved to PostgreSQL.'
              );
            }
            resolve({ ok: true, brief: targetBrief, job });
          } else if (job.status === 'failed') {
            settled = true;
            clearPipelineTimers();
            const message = normalizeApiError(
              job.errorMessage,
              'Analysis job failed. Please review your input and retry.'
            );
            setPipelineError(message);
            toast.error(message);
            resolve({ ok: false, error: message, job });
          }
        };

        if (initialJob?.status === 'completed' || initialJob?.status === 'failed') {
          finishWithJob(initialJob);
          return;
        }

        if (typeof EventSource !== 'undefined') {
          try {
            const es = new EventSource(
              `/api/jobs/${encodeURIComponent(initialJob.id)}/stream`,
              { withCredentials: true }
            );
            jobStreamRef.current = es;
            es.addEventListener('job', (ev) => {
              try {
                const snapshot = JSON.parse(ev.data);
                finishWithJob(snapshot);
              } catch {
                // Ignore malformed event
              }
            });
          } catch {
            // Fall through to interval polling
          }
        }

        jobPollRef.current = setInterval(async () => {
          try {
            const res = await fetchJobStatusApi(initialJob.id);
            if (res?.job) await finishWithJob(res.job);
          } catch {
            // Keep trying until timeout or SSE resolves
          }
        }, 1200);
      }),
    [clearPipelineTimers, mapJobToUiStage, refreshNotifications]
  );

  /**
   * Runs the checkpointed asynchronous analysis pipeline via /api/jobs/analyze + SSE.
   */
  const runAnalysis = useCallback(
    async (payload) => {
      if (isAnalyzing && !pipelineError) {
        return { ok: false, error: 'Analysis is already in progress.' };
      }
      const validationErr = validateRequestInput(payload);
      if (validationErr) {
        toast.warning(validationErr);
        return { ok: false, error: validationErr };
      }

      const requestSeq = ++activeRequestSeqRef.current;
      clearPipelineTimers();
      setLastPayload(payload);
      setPipelineChannel(payload.channel || 'WhatsApp');
      setPipelineError(null);
      setAnalysisJob(null);
      setPipelineStage(0);
      setIsAnalyzing(true);

      try {
        const { job } = await enqueueAnalysisJobApi(payload);
        if (requestSeq !== activeRequestSeqRef.current) return { ok: false, cancelled: true };
        setAnalysisJob(job);
        return await trackBackgroundJob(job, { isDocumentBatch: false, requestSeq });
      } catch (err) {
        clearPipelineTimers();
        if (requestSeq !== activeRequestSeqRef.current) return { ok: false, cancelled: true };
        if (handlePossibleAuthError(err)) {
          setIsAnalyzing(false);
          return { ok: false, error: normalizeApiError(err) };
        }
        const message = normalizeApiError(err, 'Unable to analyze this request.');
        setPipelineError(message);
        toast.error(message);
        return { ok: false, error: message };
      }
    },
    [clearPipelineTimers, handlePossibleAuthError, isAnalyzing, pipelineError, trackBackgroundJob]
  );

  const runDocumentIngestion = useCallback(
    async (payload) => {
      if (isAnalyzing && !pipelineError) {
        return { ok: false, error: 'Analysis is already in progress.' };
      }
      const validationErr = validateRequestInput(payload);
      if (validationErr) {
        toast.warning(validationErr);
        return { ok: false, error: validationErr };
      }

      const requestSeq = ++activeRequestSeqRef.current;
      clearPipelineTimers();
      setLastPayload(payload);
      setPipelineChannel(payload.channel || 'Email');
      setPipelineError(null);
      setAnalysisJob(null);
      setPipelineStage(0);
      setIsAnalyzing(true);

      try {
        const { job } = await enqueueAnalysisJobApi(payload);
        if (requestSeq !== activeRequestSeqRef.current) return { ok: false, cancelled: true };
        setAnalysisJob(job);
        return await trackBackgroundJob(job, { isDocumentBatch: true, requestSeq });
      } catch (err) {
        clearPipelineTimers();
        if (requestSeq !== activeRequestSeqRef.current) return { ok: false, cancelled: true };
        if (handlePossibleAuthError(err)) {
          setIsAnalyzing(false);
          return { ok: false, error: normalizeApiError(err) };
        }
        const message = normalizeApiError(err, 'Unable to ingest uploaded documents.');
        setPipelineError(message);
        toast.error(message);
        return { ok: false, error: message };
      }
    },
    [clearPipelineTimers, handlePossibleAuthError, isAnalyzing, pipelineError, trackBackgroundJob]
  );

  const replaceBriefInState = useCallback((updatedBrief) => {
    if (!updatedBrief?.id) return;
    setBriefs((prev) =>
      prev.map((item) => (item.id === updatedBrief.id ? updatedBrief : item))
    );
  }, []);

  const exportActiveSowPdf = useCallback(
    (targetBrief = activeBrief, meta = {}) => {
      if (!targetBrief) {
        toast.warning('Select a brief before exporting a Statement of Work PDF.');
        return;
      }
      try {
        const filename = exportSowPdf(targetBrief, meta);
        toast.success(`Exported Statement of Work: ${filename}`);
      } catch (err) {
        toast.error(err?.message || 'SOW PDF export failed.');
      }
    },
    [activeBrief]
  );

  const retryLastAnalysis = useCallback(async () => {
    if (analysisJob?.id && analysisJob.status === 'failed') {
      const requestSeq = ++activeRequestSeqRef.current;
      clearPipelineTimers();
      setPipelineError(null);
      setIsAnalyzing(true);
      try {
        const { job } = await retryJobApi(analysisJob.id);
        if (requestSeq !== activeRequestSeqRef.current) return { ok: false, cancelled: true };
        setAnalysisJob(job);
        return await trackBackgroundJob(job, {
          isDocumentBatch: Boolean(lastPayload?.files?.length),
          requestSeq,
        });
      } catch (err) {
        const message = normalizeApiError(err, 'Retry failed.');
        setPipelineError(message);
        toast.error(message);
        return { ok: false, error: message };
      }
    }
    if (lastPayload) {
      if (Array.isArray(lastPayload.files) && lastPayload.files.length > 0) {
        return runDocumentIngestion(lastPayload);
      }
      return runAnalysis(lastPayload);
    }
    return { ok: false };
  }, [analysisJob, clearPipelineTimers, lastPayload, runAnalysis, runDocumentIngestion, trackBackgroundJob]);

  const cancelPipeline = useCallback(() => {
    activeRequestSeqRef.current += 1;
    clearPipelineTimers();
    setIsAnalyzing(false);
    setPipelineError(null);
    setAnalysisJob(null);
  }, [clearPipelineTimers]);

  /**
   * Updates the active brief optimistically and persists changes via debounced PATCH to PostgreSQL.
   */
  const updateBrief = useCallback(
    (briefId, updater) => {
      setSaveState('saving');
      let nextRecord = null;

      setBriefs((prev) =>
        prev.map((item) => {
          if (item.id !== briefId) return item;
          const patch = typeof updater === 'function' ? updater(item) : updater;
          nextRecord = {
            ...item,
            ...patch,
            updatedAt: new Date().toISOString(),
          };
          return nextRecord;
        })
      );

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(async () => {
        if (!nextRecord) {
          setSaveState('idle');
          return;
        }
        try {
          const persisted = await patchBriefApi(briefId, {
            title: nextRecord.title,
            summary: nextRecord.summary,
            briefSections: nextRecord.briefSections,
            deliverables: nextRecord.deliverables,
            questions: nextRecord.questions,
            dimensions: nextRecord.dimensions,
            clarityScore: nextRecord.clarityScore,
          });
          if (persisted) {
            setBriefs((prev) =>
              prev.map((item) => (item.id === briefId ? persisted : item))
            );
          }
          setSaveState('saved');
          setTimeout(() => setSaveState('idle'), 1800);
        } catch (err) {
          if (!handlePossibleAuthError(err)) {
            setSaveState('error');
            toast.error(err?.message || 'Failed to save changes to PostgreSQL.');
          }
        }
      }, 500);
    },
    [handlePossibleAuthError]
  );

  /**
   * Resolves a question via Python FastAPI engine and saves atomically to PostgreSQL.
   */
  const resolveQuestion = useCallback(
    async (briefId, questionId, resolution) => {
      try {
        const { updatedBrief, scoreDelta, matchedDimension } =
          await resolveQuestionApi(briefId, questionId, resolution);

        if (updatedBrief) {
          setBriefs((prev) =>
            prev.map((item) => (item.id === briefId ? updatedBrief : item))
          );
        }

        if (resolution.status === 'open') {
          toast.info('Question reopened and marked for clarification.');
        } else if (resolution.status === 'deferred') {
          toast.info('Question deferred for kickoff review.');
        } else {
          const deltaText = scoreDelta > 0 ? ` (+${scoreDelta}% clarity)` : '';
          toast.success(
            matchedDimension
              ? `Updated "${matchedDimension}"${deltaText}`
              : `Answer saved${deltaText}`
          );
        }

        return { updatedBrief, scoreDelta, matchedDimension };
      } catch (err) {
        if (!handlePossibleAuthError(err)) {
          toast.error(err?.message || 'Could not update question.');
        }
        return null;
      }
    },
    [handlePossibleAuthError]
  );

  const selectBrief = useCallback((id) => {
    setActiveBriefId(id);
    setHistoryOpen(false);
    setMobileSidebarOpen(false);
  }, []);

  const deleteBrief = useCallback(
    async (id) => {
      try {
        await deleteBriefApi(id);
        setBriefs((prev) => {
          const next = prev.filter((item) => item.id !== id);
          if (activeBriefId === id) {
            setActiveBriefId(next[0]?.id || null);
          }
          return next;
        });
        toast.success('Deleted brief from PostgreSQL.');
      } catch (err) {
        if (!handlePossibleAuthError(err)) {
          toast.error(err?.message || 'Could not delete brief.');
        }
      }
    },
    [activeBriefId, handlePossibleAuthError]
  );

  const exportActivePdf = useCallback(
    (targetBrief = activeBrief) => {
      if (!targetBrief) {
        toast.warning('Select or analyze a request before exporting PDF.');
        return;
      }
      try {
        const filename = exportBriefToPdf(targetBrief);
        toast.success(`Exported ${filename}`);
      } catch (err) {
        toast.error(err?.message || 'PDF export failed.');
      }
    },
    [activeBrief]
  );

  const printCurrentView = useCallback(() => {
    toast.info('Opening print dialog — choose "Save as PDF".');
    setTimeout(() => triggerPrintView(), 180);
  }, []);

  const value = useMemo(
    () => ({
      darkMode,
      toggleDarkMode,
      adminUser,
      setAdminUser,
      adminAuthLoading,
      workspaceLoading,
      loginAdminSession,
      loginDemoAdminSession,
      logoutAdminSession,
      briefs,
      activeBrief,
      activeBriefId,
      setActiveBriefId,
      selectBrief,
      deleteBrief,
      updateBrief,
      resolveQuestion,
      pendingLocalBriefs,
      localMigrationDismissed,
      isImportingLocal,
      importLocalBriefs,
      dismissLocalMigration,
      health,
      isAnalyzing,
      pipelineStage,
      pipelineChannel,
      pipelineError,
      analysisJob,
      lastPayload,
      runAnalysis,
      retryLastAnalysis,
      cancelPipeline,
      historyOpen,
      setHistoryOpen,
      engineInfoOpen,
      setEngineInfoOpen,
      mobileSidebarOpen,
      setMobileSidebarOpen,
      sidebarCollapsed,
      toggleSidebarCollapsed,
      saveState,
      exportActivePdf,
      exportActiveSowPdf,
      printCurrentView,
      runDocumentIngestion,
      replaceBriefInState,
      notifications,
      unreadNotifications,
      refreshNotifications,
      markNotificationsRead,
    }),
    [
      darkMode,
      toggleDarkMode,
      adminUser,
      adminAuthLoading,
      workspaceLoading,
      loginAdminSession,
      loginDemoAdminSession,
      logoutAdminSession,
      briefs,
      activeBrief,
      activeBriefId,
      selectBrief,
      deleteBrief,
      updateBrief,
      resolveQuestion,
      pendingLocalBriefs,
      localMigrationDismissed,
      isImportingLocal,
      importLocalBriefs,
      dismissLocalMigration,
      health,
      isAnalyzing,
      pipelineStage,
      pipelineChannel,
      pipelineError,
      analysisJob,
      lastPayload,
      runAnalysis,
      runDocumentIngestion,
      replaceBriefInState,
      retryLastAnalysis,
      cancelPipeline,
      historyOpen,
      engineInfoOpen,
      mobileSidebarOpen,
      sidebarCollapsed,
      toggleSidebarCollapsed,
      saveState,
      exportActivePdf,
      exportActiveSowPdf,
      printCurrentView,
      notifications,
      unreadNotifications,
      refreshNotifications,
      markNotificationsRead,
    ]
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider.');
  }
  return ctx;
}
