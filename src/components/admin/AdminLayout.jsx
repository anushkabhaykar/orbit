import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Cpu,
  FileText,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext.jsx';
import { OrbitLogo } from '../Navbar.jsx';
import Badge from '../ui/Badge.jsx';
import Button from '../ui/Button.jsx';
import styles from './AdminLayout.module.css';

const NAV_ITEMS = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/users', label: 'User Management', icon: Users },
  { to: '/admin/briefs', label: 'Brief Management', icon: FileText },
  { to: '/admin/ai-usage', label: 'AI Usage', icon: Cpu },
  { to: '/admin/activity-logs', label: 'Activity Logs', icon: Activity },
  { to: '/admin/system-health', label: 'System Health', icon: HeartPulse },
  { to: '/admin/settings', label: 'Admin Settings', icon: Settings },
];

export default function AdminLayout() {
  const { adminUser, darkMode, toggleDarkMode, logoutAdminSession } = useWorkspace();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const activeNav =
    NAV_ITEMS.find((item) =>
      item.end
        ? location.pathname === item.to
        : location.pathname.startsWith(item.to)
    ) || NAV_ITEMS[0];

  return (
    <div className={styles.shell}>
      {mobileOpen && (
        <div
          className={styles.mobileBackdrop}
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`${styles.sidebar} ${mobileOpen ? styles.sidebarOpen : ''}`}
        aria-label="Admin navigation"
      >
        <div className={styles.sidebarTop}>
          <div className={styles.brandRow}>
            <div className={styles.brand}>
              <OrbitLogo className={styles.brandLogo} />
              <div>
                <div className={styles.brandTitle}>ORBIT</div>
                <div className={styles.brandSub}>Admin Console</div>
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className={styles.mobileBtn}
              icon={X}
              onClick={() => setMobileOpen(false)}
              aria-label="Close admin sidebar"
            />
          </div>

          <nav className={styles.navList}>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `${styles.navLink} ${isActive ? styles.navLinkActive : ''}`
                  }
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className={styles.sidebarFooter}>
          <div className={styles.userCard}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span className={styles.userName}>{adminUser?.name || 'Administrator'}</span>
              <Badge tone="orbit" mono>ADMIN</Badge>
            </div>
            <div className={styles.userEmail}>{adminUser?.email}</div>
          </div>

          <Button
            variant="secondary"
            size="sm"
            icon={ArrowLeft}
            onClick={() => navigate('/workspace')}
          >
            Back to Workspace
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={LogOut}
            onClick={async () => {
              await logoutAdminSession();
              navigate('/admin');
            }}
          >
            Sign Out
          </Button>
        </div>
      </aside>

      <div className={styles.contentWrap}>
        <header className={styles.topbar}>
          <div className={styles.topbarLeft}>
            <Button
              variant="ghost"
              size="icon"
              className={styles.mobileBtn}
              icon={Menu}
              onClick={() => setMobileOpen(true)}
              aria-label="Open admin menu"
            />
            <h1 className={styles.pageHeading}>{activeNav.label}</h1>
          </div>

          <div className={styles.topbarRight}>
            <Button
              variant="secondary"
              size="sm"
              icon={ArrowLeft}
              onClick={() => navigate('/workspace')}
            >
              User App
            </Button>
            <Button
              variant="secondary"
              size="icon"
              icon={darkMode ? Sun : Moon}
              onClick={toggleDarkMode}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            />
          </div>
        </header>

        <main className={styles.main}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
