import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./context/AuthContext";
import { Layout } from "./components/Layout";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ConnectionsPage } from "./pages/ConnectionsPage";
import { NewConnectionPage } from "./pages/NewConnectionPage";
import { ImportConnectionsPage } from "./pages/ImportConnectionsPage";
import { ReviewMissingInfoPage } from "./pages/ReviewMissingInfoPage";
import { ConnectionDetailPage } from "./pages/ConnectionDetailPage";
import { SettingsPage } from "./pages/SettingsPage";
import { EmailLinkPage } from "./pages/EmailLinkPage";

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-500">
        Loading…
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-500">
        Loading…
      </div>
    );
  }

  if (user) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <LoginPage />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/register"
        element={
          <PublicOnlyRoute>
            <RegisterPage />
          </PublicOnlyRoute>
        }
      />
      {/* Opened from links in emails; work whether or not you are signed in. */}
      <Route path="/notifications/confirm" element={<EmailLinkPage action="confirm" />} />
      <Route
        path="/notifications/unsubscribe"
        element={<EmailLinkPage action="unsubscribe" />}
      />
      <Route
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="connections" element={<ConnectionsPage />} />
        <Route path="connections/new" element={<NewConnectionPage />} />
        <Route path="connections/import" element={<ImportConnectionsPage />} />
        <Route path="connections/review" element={<ReviewMissingInfoPage />} />
        <Route path="connections/:id" element={<ConnectionDetailPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
