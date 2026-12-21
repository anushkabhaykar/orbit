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
import { MAX_SAVED_BRIEFS, PIPELINE_STAGES, STORAGE_KEYS } from '../data/constants.js';
import {
  analyzeProjectRequest,
  deleteBriefApi,
  fetchApiHealth,
  loadBriefsFromStorage,
  patchBriefApi,
  saveBriefsToStorage,
} from '../services/apiClient.js';
import { resolveQuestionAnalysis } from '../utils/questionResolver.js';
import { validateRequestInput } from '../utils/validators.js';
import { exportBriefToPdf, triggerPrintView } from '../utils/pdfExporter.js';

const WorkspaceContext = createContext(null);

function getInitialTheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  } catch {
    return false;
  }
}

export function WorkspaceProvider({ children }) {
  const [darkMode, setDarkMode] = useState(getInitialTheme);
  const [briefs, setBriefs] = useState(() => loadBriefsFromStorage());
  const [activeBriefId, setActiveBriefId] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.ACTIVE_ID) || null;
    } catch {
      return null;
    }
  });
  const [health, setHealth] = useState({
    ok: false,
    online: false,
    geminiConfigured: false,
    mongoConfigured: false,
    storage: 'local',
    mode: 'rule-based',
  });

  // Pipeline state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [pipelineStage, setPipelineStage] = useState(0);
  const [pipelineChannel, setPipelineChannel] = useState('WhatsApp');
  const [pipelineError, setPipelineError] = useState(null);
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
  const [saveState, setSaveState] = useState('idle'); // 'idle' | 'saving' | 'saved'
  const saveTimerRef = useRef(null);
  const stageTimersRef = useRef([]);

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  // Persist briefs in localStorage
  useEffect(() => {
    saveBriefsToStorage(briefs);
  }, [briefs]);

  // Persist activeBriefId
  useEffect(() => {
    try {
      if (activeBriefId) {
        localStorage.setItem(STORAGE_KEYS.ACTIVE_ID, activeBriefId);
      } else {
        localStorage.removeItem(STORAGE_KEYS.ACTIVE_ID);
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeBriefId]);

  // Check API health once on mount
  useEffect(() => {
    let mounted = true;
    fetchApiHealth().then((status) => {
      if (mounted) setHealth(status);
    });
    return () => {
      mounted = false;
      stageTimersRef.current.forEach(clearTimeout);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const activeBrief = useMemo(
    () => briefs.find((b) => b.id === activeBriefId) || null,
    [briefs, activeBriefId]
  );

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

  const clearPipelineTimers = () => {
    stageTimersRef.current.forEach(clearTimeout);
    stageTimersRef.current = [];
  };

  /**
   * Runs the 5-stage animated analysis pipeline against Axios API (or local mock engine).
   */
  const runAnalysis = useCallback(async (payload) => {
    const validationErr = validateRequestInput(payload);
    if (validationErr) {
      toast.warning(validationErr);
      return { ok: false, error: validationErr };
    }

    clearPipelineTimers();
    setLastPayload(payload);
    setPipelineChannel(payload.channel || 'WhatsApp');
    setPipelineError(null);
    setPipelineStage(0);
    setIsAnalyzing(true);

    // Smooth visual stage progression
    PIPELINE_STAGES.slice(1).forEach((_, i) => {
      const timer = setTimeout(() => {
        setPipelineStage(i + 1);
      }, (i + 1) * 340);
      stageTimersRef.current.push(timer);
    });

    try {
      const [result] = await Promise.all([
        analyzeProjectRequest(payload),
        new Promise((resolve) => setTimeout(resolve, 1650)),
      ]);

      clearPipelineTimers();
      setPipelineStage(PIPELINE_STAGES.length);

      const newBrief = result.brief;
      setBriefs((prev) => {
        const filtered = prev.filter((item) => item.id !== newBrief.id);
        return [newBrief, ...filtered].slice(0, MAX_SAVED_BRIEFS);
      });
      setActiveBriefId(newBrief.id);
      setIsAnalyzing(false);

      toast.success(
        result.source === 'api'
          ? 'Analysis complete & synced with server.'
          : 'Analysis complete (Zero-Assumption Engine).'
      );

      return { ok: true, brief: newBrief };
    } catch (err) {
      clearPipelineTimers();
      const message = err?.message || 'Unable to analyze this request.';
      setPipelineError(message);
      toast.error(message);
      return { ok: false, error: message };
    }
  }, []);

  const retryLastAnalysis = useCallback(() => {
    if (lastPayload) {
      return runAnalysis(lastPayload);
    }
    return Promise.resolve({ ok: false });
  }, [lastPayload, runAnalysis]);

  const cancelPipeline = useCallback(() => {
    clearPipelineTimers();
    setIsAnalyzing(false);
    setPipelineError(null);
  }, []);

  /**
   * Updates the active brief locally immediately + debounces remote PATCH + flashes auto-save state.
   */
  const updateBrief = useCallback((briefId, updater) => {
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
      if (nextRecord) {
        await patchBriefApi(briefId, {
          title: nextRecord.title,
          summary: nextRecord.summary,
          briefSections: nextRecord.briefSections,
          deliverables: nextRecord.deliverables,
          questions: nextRecord.questions,
          dimensions: nextRecord.dimensions,
          clarityScore: nextRecord.clarityScore,
        });
      }
      setSaveState('saved');
      setTimeout(() => setSaveState('idle'), 1800);
    }, 500);
  }, []);

  /**
   * Resolves a question via resolveQuestionAnalysis() and updates UI dynamically.
   */
  const resolveQuestion = useCallback(
    (briefId, questionId, resolution) => {
      const current = briefs.find((b) => b.id === briefId);
      if (!current) return null;

      const { updatedBrief, scoreDelta, matchedDimension } =
        resolveQuestionAnalysis(current, questionId, resolution);

      updateBrief(briefId, updatedBrief);

      if (resolution.status === 'open') {
        toast.info('Question reopened and marked for clarification.');
      } else if (resolution.status === 'deferred') {
        toast.info('Question deferred for kickoff review.');
      } else {
        const deltaText =
          scoreDelta > 0 ? ` (+${scoreDelta}% clarity)` : '';
        toast.success(
          matchedDimension
            ? `Updated "${matchedDimension}"${deltaText}`
            : `Answer saved${deltaText}`
        );
      }

      return { updatedBrief, scoreDelta, matchedDimension };
    },
    [briefs, updateBrief]
  );

  const selectBrief = useCallback((id) => {
    setActiveBriefId(id);
    setHistoryOpen(false);
    setMobileSidebarOpen(false);
  }, []);

  const deleteBrief = useCallback(
    (id) => {
      setBriefs((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (activeBriefId === id) {
          setActiveBriefId(next[0]?.id || null);
        }
        return next;
      });
      deleteBriefApi(id);
      toast.success('Removed analysis from history.');
    },
    [activeBriefId]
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
      briefs,
      activeBrief,
      activeBriefId,
      setActiveBriefId,
      selectBrief,
      deleteBrief,
      updateBrief,
      resolveQuestion,
      health,
      isAnalyzing,
      pipelineStage,
      pipelineChannel,
      pipelineError,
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
      printCurrentView,
    }),
    [
      darkMode,
      toggleDarkMode,
      briefs,
      activeBrief,
      activeBriefId,
      selectBrief,
      deleteBrief,
      updateBrief,
      resolveQuestion,
      health,
      isAnalyzing,
      pipelineStage,
      pipelineChannel,
      pipelineError,
      runAnalysis,
      retryLastAnalysis,
      cancelPipeline,
      historyOpen,
      engineInfoOpen,
      mobileSidebarOpen,
      sidebarCollapsed,
      toggleSidebarCollapsed,
      saveState,
      exportActivePdf,
      printCurrentView,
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
