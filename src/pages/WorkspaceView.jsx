import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CheckSquare,
  FileSearch,
  FileText,
  FolderOpen,
  GitCompare,
  HelpCircle,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext.jsx';
import Navbar from '../components/Navbar.jsx';
import Sidebar from '../components/Sidebar.jsx';
import IntakeView from '../components/IntakeView.jsx';
import PipelineLoader from '../components/PipelineLoader.jsx';
import EvidenceView from '../components/EvidenceView.jsx';
import BriefEditorView from '../components/BriefEditorView.jsx';
import DeliverablesView from '../components/DeliverablesView.jsx';
import QuestionsView from '../components/QuestionsView.jsx';
import SourcesAndConflictsView from '../components/SourcesAndConflictsView.jsx';
import VersionDiffView from '../components/VersionDiffView.jsx';
import HistoryDrawer from '../components/HistoryDrawer.jsx';
import EngineInfoModal from '../components/EngineInfoModal.jsx';
import LocalMigrationBanner from '../components/LocalMigrationBanner.jsx';
import Badge from '../components/ui/Badge.jsx';
import ProgressBar from '../components/ui/ProgressBar.jsx';
import SkeletonLoader from '../components/ui/SkeletonLoader.jsx';
import ValidationBanner from '../components/ui/ValidationBanner.jsx';
import { formatClarityBand, formatDateTime } from '../utils/formatters.js';
import styles from './WorkspaceView.module.css';

const VALID_TABS = [
  'evidence',
  'brief',
  'deliverables',
  'questions',
  'sources',
  'history',
];

export default function WorkspaceView({ mode = 'workspace' }) {
  const navigate = useNavigate();
  const { briefId, tab: routeTab } = useParams();

  const {
    darkMode,
    toggleDarkMode,
    workspaceLoading,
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
    runDocumentIngestion,
    replaceBriefInState,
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
    notifications,
    unreadNotifications,
    markNotificationsRead,
  } = useWorkspace();

  const [isTabLoading, setIsTabLoading] = useState(false);
  const [dismissedOfflineBanner, setDismissedOfflineBanner] = useState(false);

  const activeTab = VALID_TABS.includes(routeTab) ? routeTab : 'evidence';
  const showIntake = mode === 'intake' || (!activeBrief && !isAnalyzing);

  // Sync deep-linked URL briefId into context
  useEffect(() => {
    if (mode === 'workspace' && briefId && briefId !== activeBriefId) {
      const exists = briefs.some((b) => b.id === briefId);
      if (exists) {
        setActiveBriefId(briefId);
      }
    }
  }, [mode, briefId, activeBriefId, briefs, setActiveBriefId]);

  const handleTabChange = useCallback(
    (nextTab) => {
      if (nextTab === activeTab && !showIntake) return;
      setIsTabLoading(true);
      const id = activeBrief?.id;
      navigate(id ? `/workspace/${id}/${nextTab}` : `/workspace`);
      setTimeout(() => setIsTabLoading(false), 120);
    },
    [activeTab, showIntake, activeBrief?.id, navigate]
  );

  // Keyboard shortcuts: Alt+1..4 switches workspace tabs; Alt+H toggles history
  useEffect(() => {
    const handleKey = (e) => {
      if (!e.altKey) return;
      if (e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setHistoryOpen((prev) => !prev);
      }
      if (!activeBrief || showIntake) return;
      const map = {
        '1': 'evidence',
        '2': 'brief',
        '3': 'deliverables',
        '4': 'questions',
        '5': 'sources',
        '6': 'history',
      };
      const target = map[e.key];
      if (target) {
        e.preventDefault();
        handleTabChange(target);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [activeBrief, showIntake, handleTabChange, setHistoryOpen]);

  const handleNewRequest = useCallback(() => {
    setMobileSidebarOpen(false);
    navigate('/new');
  }, [navigate, setMobileSidebarOpen]);

  const handleSubmitAnalysis = async (payload) => {
    const res = await runAnalysis(payload);
    if (res.ok && res.brief) {
      navigate(`/workspace/${res.brief.id}/evidence`);
    }
  };

  const handleSubmitIngestion = async (payload) => {
    const res = await runDocumentIngestion(payload);
    if (res.ok && res.brief) {
      const targetTab = (res.result?.contradictions || []).length > 0 ? 'sources' : 'evidence';
      navigate(`/workspace/${res.brief.id}/${targetTab}`);
    }
  };

  const handleRestoreBrief = (id) => {
    selectBrief(id);
    navigate(`/workspace/${id}/${activeTab}`);
  };

  const clarityBand = activeBrief ? formatClarityBand(activeBrief.clarityScore) : null;
  const openQCount = (activeBrief?.questions || []).filter((q) => q.status !== 'resolved').length;
  const delDone = (activeBrief?.deliverables || []).filter((d) => d.done).length;
  const delTotal = (activeBrief?.deliverables || []).length;

  const tabs = useMemo(
    () => [
      { id: 'evidence', label: 'Evidence Map', icon: FileSearch, count: '10' },
      { id: 'brief', label: 'Brief Editor', icon: FileText, count: `${(activeBrief?.briefSections || []).length}` },
      { id: 'deliverables', label: 'Deliverables', icon: CheckSquare, count: `${delDone}/${delTotal}` },
      { id: 'questions', label: 'Questions', icon: HelpCircle, count: `${openQCount}` },
      { id: 'sources', label: 'Sources & Conflicts', icon: FolderOpen, count: 'Docs' },
      { id: 'history', label: 'Versions & SOW', icon: GitCompare, count: 'Diff' },
    ],
    [activeBrief?.briefSections, delDone, delTotal, openQCount]
  );

  if (workspaceLoading) {
    return (
      <div className={styles.shell} style={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
        <SkeletonLoader variant="cards" count={2} />
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <a href="#orbit-main" className="skip-link">
        Skip to main content
      </a>

      <Navbar
        health={health}
        activeBrief={showIntake ? null : activeBrief}
        savedCount={briefs.length}
        darkMode={darkMode}
        onToggleDark={toggleDarkMode}
        onOpenHistory={() => setHistoryOpen(true)}
        onOpenEngineInfo={() => setEngineInfoOpen(true)}
        onOpenAdmin={() => navigate('/admin')}
        onNewRequest={handleNewRequest}
        onExportPdf={exportActivePdf}
        onPrint={printCurrentView}
        onToggleMobileMenu={() => setMobileSidebarOpen((prev) => !prev)}
        showSidebarToggle
        showNewButton={!showIntake}
        notifications={notifications}
        unreadNotifications={unreadNotifications}
        onMarkNotificationsRead={markNotificationsRead}
        onSelectNotificationBrief={(id) => {
          selectBrief(id);
          navigate(`/workspace/${id}/questions`);
        }}
      />

      <div className={styles.body}>
        <Sidebar
          activeBrief={showIntake ? null : activeBrief}
          activeTab={activeTab}
          onSelectTab={handleTabChange}
          onNewRequest={handleNewRequest}
          onOpenHistory={() => setHistoryOpen(true)}
          onExportPdf={exportActivePdf}
          onPrint={printCurrentView}
          savedCount={briefs.length}
          collapsed={sidebarCollapsed}
          onToggleCollapse={toggleSidebarCollapsed}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />

        <main id="orbit-main" className={`${styles.main} print-container`}>
          {!isAnalyzing &&
            !localMigrationDismissed &&
            pendingLocalBriefs.length > 0 && (
              <div style={{ padding: '16px 24px 0', maxWidth: 1120, margin: '0 auto' }} className="no-print">
                <LocalMigrationBanner
                  count={pendingLocalBriefs.length}
                  importing={isImportingLocal}
                  onImport={importLocalBriefs}
                  onDismiss={dismissLocalMigration}
                />
              </div>
            )}
          {isAnalyzing ? (
            <PipelineLoader
              activeStage={pipelineStage}
              channel={pipelineChannel}
              error={pipelineError}
              job={analysisJob}
              onRetry={retryLastAnalysis}
              onCancel={cancelPipeline}
            />
          ) : showIntake ? (
            <IntakeView
              geminiConfigured={Boolean(health?.geminiConfigured)}
              initialDraft={lastPayload}
              isSubmitting={isAnalyzing}
              onSubmitAnalysis={handleSubmitAnalysis}
              onSubmitIngestion={handleSubmitIngestion}
            />
          ) : (
            <div className={styles.workspaceInner}>
              {/* Print-only executive header for clean Print-to-PDF from any tab */}
              <div className={`print-only ${styles.printBanner}`}>
                <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', color: '#2558ff' }}>
                  ORBIT · BRIEF CLARITY REPORT
                </p>
                <h1 style={{ fontSize: 22, marginTop: 4 }}>{activeBrief.title}</h1>
                <p style={{ fontSize: 11, color: '#555', marginTop: 4 }}>
                  Channel: {activeBrief.channel} · Clarity Score: {activeBrief.clarityScore}% · Updated {formatDateTime(activeBrief.updatedAt)}
                </p>
              </div>

              {!health?.online && !dismissedOfflineBanner && (
                <div className={`${styles.bannerSlot} no-print`}>
                  <ValidationBanner
                    tone="error"
                    title="Backend Service Degraded"
                    message={`PostgreSQL: ${health?.postgres || 'unavailable'} · Python Engine: ${health?.python || 'unavailable'}. Some actions may fail until both services are running.`}
                    onDismiss={() => setDismissedOfflineBanner(true)}
                  />
                </div>
              )}

              <header className={`${styles.workspaceHeader} no-print`}>
                <div className={styles.headerLeft}>
                  <div className={styles.metaRow}>
                    <Badge tone="neutral" mono>
                      {activeBrief.channel || 'Intake'}
                    </Badge>
                    <Badge tone={clarityBand.tone} mono dot>
                      {clarityBand.label}
                    </Badge>
                    <span className={styles.metaText}>
                      Updated {formatDateTime(activeBrief.updatedAt)}
                    </span>
                  </div>
                  <h1 className={styles.pageTitle}>{activeBrief.title}</h1>
                  <p className={styles.summaryLead}>{activeBrief.summary}</p>
                </div>

                <div className={styles.scoreCard}>
                  <span className={styles.scoreLabel}>Clarity Score</span>
                  <div className={styles.scoreRow}>
                    <span
                      className={styles.scoreNum}
                      style={{
                        color:
                          clarityBand.tone === 'confirmed'
                            ? 'var(--confirmed-accent)'
                            : clarityBand.tone === 'unclear'
                            ? 'var(--unclear-accent)'
                            : 'var(--missing-accent)',
                      }}
                    >
                      {activeBrief.clarityScore}%
                    </span>
                    <span className="font-mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {openQCount} open Q
                    </span>
                  </div>
                  <ProgressBar
                    value={activeBrief.clarityScore}
                    tone={clarityBand.tone}
                    size="sm"
                  />
                </div>
              </header>

              <nav
                className={`${styles.tabBar} no-print`}
                role="tablist"
                aria-label="Workspace views"
              >
                {tabs.map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleTabChange(t.id)}
                      className={`${styles.tabBtn} ${active ? styles.tabActive : ''}`}
                    >
                      <Icon size={15} aria-hidden="true" />
                      <span>{t.label}</span>
                      <span className={styles.tabCount}>{t.count}</span>
                    </button>
                  );
                })}
              </nav>

              {isTabLoading ? (
                <SkeletonLoader variant={activeTab === 'brief' ? 'editor' : 'cards'} count={4} />
              ) : activeTab === 'evidence' ? (
                <EvidenceView brief={activeBrief} />
              ) : activeTab === 'brief' ? (
                <BriefEditorView
                  brief={activeBrief}
                  saveState={saveState}
                  onUpdateBrief={updateBrief}
                />
              ) : activeTab === 'deliverables' ? (
                <DeliverablesView
                  brief={activeBrief}
                  onUpdateBrief={updateBrief}
                  onExportPdf={exportActivePdf}
                  onPrint={printCurrentView}
                />
              ) : activeTab === 'sources' ? (
                <SourcesAndConflictsView
                  brief={activeBrief}
                  onBriefUpdated={replaceBriefInState}
                />
              ) : activeTab === 'history' ? (
                <VersionDiffView
                  brief={activeBrief}
                  onExportSow={exportActiveSowPdf}
                />
              ) : (
                <QuestionsView
                  brief={activeBrief}
                  onUpdateBrief={updateBrief}
                  onResolveQuestion={resolveQuestion}
                />
              )}
            </div>
          )}
        </main>
      </div>

      <HistoryDrawer
        open={historyOpen}
        items={briefs}
        activeBriefId={activeBrief?.id || null}
        onClose={() => setHistoryOpen(false)}
        onRestore={handleRestoreBrief}
        onDelete={deleteBrief}
        onNewRequest={handleNewRequest}
      />

      <EngineInfoModal
        open={engineInfoOpen}
        health={health}
        onClose={() => setEngineInfoOpen(false)}
      />
    </div>
  );
}
