import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { FeedPage } from './pages/FeedPage';
import { ApplicationsPage } from './pages/ApplicationsPage';
import { ProfilePage } from './pages/ProfilePage';
import { SubscribePage } from './pages/SubscribePage';
import { AdminOverviewPage } from './pages/AdminOverviewPage';
import { AdminJobsPage } from './pages/AdminJobsPage';
import { AdminJobPipelinePage } from './pages/AdminJobPipelinePage';
import { AdminCandidatesPage } from './pages/AdminCandidatesPage';
import { AdminSubscriptionsPage } from './pages/AdminSubscriptionsPage';

function RequireUser({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'admin') return <Navigate to="/feed" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<AuthPage initialMode="login" />} />
              <Route path="/signup" element={<AuthPage initialMode="signup" />} />

              {/* Student / Candidate Portal */}
              <Route
                path="/feed"
                element={
                  <RequireUser>
                    <FeedPage />
                  </RequireUser>
                }
              />
              <Route
                path="/applications"
                element={
                  <RequireUser>
                    <ApplicationsPage />
                  </RequireUser>
                }
              />
              <Route
                path="/profile"
                element={
                  <RequireUser>
                    <ProfilePage />
                  </RequireUser>
                }
              />
              <Route
                path="/subscribe"
                element={
                  <RequireUser>
                    <SubscribePage />
                  </RequireUser>
                }
              />

              {/* Admin Panel */}
              <Route
                path="/admin"
                element={
                  <RequireAdmin>
                    <AdminOverviewPage />
                  </RequireAdmin>
                }
              />
              <Route
                path="/admin/jobs"
                element={
                  <RequireAdmin>
                    <AdminJobsPage />
                  </RequireAdmin>
                }
              />
              <Route
                path="/admin/jobs/:id"
                element={
                  <RequireAdmin>
                    <AdminJobPipelinePage />
                  </RequireAdmin>
                }
              />
              <Route
                path="/admin/candidates"
                element={
                  <RequireAdmin>
                    <AdminCandidatesPage />
                  </RequireAdmin>
                }
              />
              <Route
                path="/admin/subscriptions"
                element={
                  <RequireAdmin>
                    <AdminSubscriptionsPage />
                  </RequireAdmin>
                }
              />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
