import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext.jsx';
import ErrorBoundary from './components/ui/ErrorBoundary.jsx';
import WorkspaceView from './pages/WorkspaceView.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

function AppRoutes() {
  const { darkMode } = useWorkspace();

  return (
    <>
      <Routes>
        <Route path="/" element={<WorkspaceView mode="intake" />} />
        <Route path="/new" element={<WorkspaceView mode="intake" />} />
        <Route path="/workspace" element={<WorkspaceView mode="workspace" />} />
        <Route
          path="/workspace/:briefId"
          element={<Navigate to="evidence" replace />}
        />
        <Route
          path="/workspace/:briefId/:tab"
          element={<WorkspaceView mode="workspace" />}
        />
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
