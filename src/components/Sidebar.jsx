import React from 'react';
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  FileDown,
  FileSearch,
  FileText,
  FolderOpen,
  GitCompare,
  HelpCircle,
  History,
  PlusCircle,
  Printer,
  Upload,
} from 'lucide-react';
import ProgressBar from './ui/ProgressBar.jsx';
import styles from './Sidebar.module.css';

export default function Sidebar({
  activeBrief,
  activeTab,
  onSelectTab,
  onNewRequest,
  onOpenHistory,
  onExportPdf,
  onPrint,
  savedCount = 0,
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile,
}) {
  const dimensions = activeBrief?.dimensions || [];
  const confirmed = dimensions.filter((d) => d.status === 'confirmed').length;
  const unclear = dimensions.filter((d) => d.status === 'unclear').length;
  const missing = dimensions.filter((d) => d.status === 'missing').length;

  const deliverables = activeBrief?.deliverables || [];
  const completedDeliverables = deliverables.filter((d) => d.done).length;

  const questions = activeBrief?.questions || [];
  const openQuestions = questions.filter((q) => q.status !== 'resolved').length;
  const highOpen = questions.filter(
    (q) => q.status !== 'resolved' && q.priority === 'high'
  ).length;

  const navTabs = [
    { id: 'evidence', label: 'Evidence Map', icon: FileSearch, badge: `${confirmed}/10` },
    { id: 'brief', label: 'Brief Editor', icon: FileText, badge: `${(activeBrief?.briefSections || []).length}` },
    {
      id: 'deliverables',
      label: 'Deliverables',
      icon: CheckSquare,
      badge: deliverables.length ? `${completedDeliverables}/${deliverables.length}` : '0',
    },
    {
      id: 'questions',
      label: 'Client Questions',
      icon: HelpCircle,
      badge: openQuestions ? `${openQuestions}` : 'Done',
      alert: highOpen > 0,
    },
    { id: 'sources', label: 'Sources & Conflicts', icon: FolderOpen, badge: 'Docs' },
    { id: 'history', label: 'Versions & SOW', icon: GitCompare, badge: 'Diff' },
  ];

  const handleTabClick = (id) => {
    onSelectTab?.(id);
    onCloseMobile?.();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className={styles.mobileBackdrop}
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Workspace navigation"
        className={`${styles.sidebar} ${collapsed ? styles.collapsed : ''} ${
          mobileOpen ? styles.mobileOpen : ''
        } no-print`}
      >
        <div>
          <div className={styles.group}>
            {!collapsed && <p className={styles.groupLabel}>Intake</p>}
            <button
              type="button"
              onClick={() => {
                onNewRequest?.();
                onCloseMobile?.();
              }}
              className={`${styles.navItem} ${!activeBrief ? styles.navItemActive : ''}`}
              title="New client request or screenshot upload"
            >
              <span className={styles.navItemLeft}>
                <Upload size={16} />
                {!collapsed && <span className={styles.navItemLabel}>New Request</span>}
              </span>
              {!collapsed && <PlusCircle size={14} opacity={0.6} />}
            </button>
          </div>

          {activeBrief && (
            <div className={styles.group}>
              {!collapsed && <p className={styles.groupLabel}>Workspace</p>}
              <nav className={styles.navList} aria-label="Brief sections">
                {navTabs.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleTabClick(item.id)}
                      aria-current={active ? 'page' : undefined}
                      title={item.label}
                      className={`${styles.navItem} ${active ? styles.navItemActive : ''}`}
                    >
                      <span className={styles.navItemLeft}>
                        <Icon size={16} />
                        {!collapsed && (
                          <span className={styles.navItemLabel}>{item.label}</span>
                        )}
                      </span>
                      {!collapsed && (
                        <span
                          className={`${styles.navBadge} ${
                            item.alert ? styles.navBadgeAlert : ''
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          )}

          <div className={styles.group}>
            {!collapsed && <p className={styles.groupLabel}>Tools</p>}
            <div className={styles.navList}>
              <button
                type="button"
                className={styles.navItem}
                onClick={() => {
                  onOpenHistory?.();
                  onCloseMobile?.();
                }}
                title="Browse saved analysis history"
              >
                <span className={styles.navItemLeft}>
                  <History size={16} />
                  {!collapsed && <span className={styles.navItemLabel}>History Drawer</span>}
                </span>
                {!collapsed && <span className={styles.navBadge}>{savedCount}</span>}
              </button>

              {activeBrief && (
                <>
                  <button
                    type="button"
                    className={styles.navItem}
                    onClick={() => {
                      onExportPdf?.(activeBrief);
                      onCloseMobile?.();
                    }}
                    title="Download structured PDF brief"
                  >
                    <span className={styles.navItemLeft}>
                      <FileDown size={16} />
                      {!collapsed && <span className={styles.navItemLabel}>Export PDF</span>}
                    </span>
                  </button>

                  <button
                    type="button"
                    className={styles.navItem}
                    onClick={() => {
                      onPrint?.();
                      onCloseMobile?.();
                    }}
                    title="Print current tab to PDF"
                  >
                    <span className={styles.navItemLeft}>
                      <Printer size={16} />
                      {!collapsed && <span className={styles.navItemLabel}>Print Current View</span>}
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        <div>
          {activeBrief && !collapsed && (
            <div className={styles.summaryCard}>
              <span className={styles.summaryTitle}>10-Dimension Health</span>
              <ProgressBar
                value={activeBrief.clarityScore || 0}
                label="Clarity Score"
                showPercent
                tone={
                  activeBrief.clarityScore >= 80
                    ? 'confirmed'
                    : activeBrief.clarityScore >= 55
                    ? 'unclear'
                    : 'missing'
                }
                size="sm"
              />
              <div className={styles.summaryStats}>
                <div className={styles.statCell}>
                  <span className={styles.statNum} style={{ color: 'var(--confirmed-accent)' }}>
                    {confirmed}
                  </span>
                  <span className={styles.statLbl}>Clear</span>
                </div>
                <div className={styles.statCell}>
                  <span className={styles.statNum} style={{ color: 'var(--unclear-accent)' }}>
                    {unclear}
                  </span>
                  <span className={styles.statLbl}>Unclear</span>
                </div>
                <div className={styles.statCell}>
                  <span className={styles.statNum} style={{ color: 'var(--missing-accent)' }}>
                    {missing}
                  </span>
                  <span className={styles.statLbl}>Missing</span>
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            className={styles.collapseBtn}
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight size={15} /> : (
              <>
                <ChevronLeft size={15} />
                <span>Collapse</span>
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  );
}
