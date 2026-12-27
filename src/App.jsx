import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext.jsx';
import ErrorBoundary from './components/ui/ErrorBoundary.jsx';
import SkeletonLoader from './components/ui/SkeletonLoader.jsx';
import AdminLayout from './components/admin/AdminLayout.jsx';
import WorkspaceView from './pages/WorkspaceView.jsx';
import ClientReplyPage from './pages/ClientReplyPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import AdminLoginPage from './pages/admin/AdminLoginPage.jsx';
import AdminDashboardPage from './pages/admin/AdminDashboardPage.jsx';
import AdminUsersPage from './pages/admin/AdminUsersPage.jsx';
import AdminBriefsPage from './pages/admin/AdminBriefsPage.jsx';
import AdminAiUsagePage from './pages/admin/AdminAiUsagePage.jsx';
import AdminActivityLogsPage from './pages/admin/AdminActivityLogsPage.jsx';
import AdminSystemHealthPage from './pages/admin/AdminSystemHealthPage.jsx';
import AdminSettingsPage from './pages/admin/AdminSettingsPage.jsx';

function AuthLoadingScreen() {
  return (
    <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', padding: 24 }}>
      <SkeletonLoader variant="cards" count={2} />
    </div>
  );
}

function RequireAdmin({ children }) {
  const { adminUser, adminAuthLoading } = useWorkspace();

  if (adminAuthLoading) return <AuthLoadingScreen />;
  if (!adminUser || adminUser.role !== 'admin') {
    return <AdminLoginPage />;
  }
  return children;
}

function AppRoutes() {
  const { darkMode } = useWorkspace();

  return (
    <>
      <Routes>
        <Route path="/" element={<WorkspaceView mode="workspace" />} />
        <Route path="/new" element={<WorkspaceView mode="intake" />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="/register" element={<Navigate to="/" replace />} />
        <Route path="/client-reply/:token" element={<ClientReplyPage />} />

        <Route
          path="/workspace"
          element={<WorkspaceView mode="workspace" />}
        />
        <Route
          path="/workspace/:briefId"
          element={<Navigate to="evidence" replace />}
        />
        <Route
          path="/workspace/:briefId/:tab"
          element={<WorkspaceView mode="workspace" />}
        />

        <Route
          path="/admin"
          element={
            <RequireAdmin>
              <AdminLayout />
            </RequireAdmin>
          }
        >
          <Route index element={<AdminDashboardPage />} />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="briefs" element={<AdminBriefsPage />} />
          <Route path="ai-usage" element={<AdminAiUsagePage />} />
          <Route path="activity-logs" element={<AdminActivityLogsPage />} />
          <Route path="system-health" element={<AdminSystemHealthPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>

      <ToastContainer
        position="bottom-right"
        autoClose={2800}
        hideProgressBar={false}
        newestOnTop
        closeOnClick
        pauseOnHover
        draggable
        theme={darkMode ? 'dark' : 'light'}
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <WorkspaceProvider>
          <AppRoutes />
        </WorkspaceProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
