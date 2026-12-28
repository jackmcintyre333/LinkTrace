import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./context/AuthContext";
import { Layout } from "./components/Layout";
import { LandingPage } from "./pages/LandingPage";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ConnectionsPage } from "./pages/ConnectionsPage";
import { NewConnectionPage } from "./pages/NewConnectionPage";
import { ImportConnectionsPage } from "./pages/ImportConnectionsPage";
import { ReviewMissingInfoPage } from "./pages/ReviewMissingInfoPage";
import { ConnectionDetailPage } from "./pages/ConnectionDetailPage";
import { SettingsPage } from "./pages/SettingsPage";
import { EmailLinkPage } from "./pages/EmailLinkPage";
import { PrivacyPage } from "./pages/PrivacyPage";
import { TermsPage } from "./pages/TermsPage";
import { StartTrialPage } from "./pages/StartTrialPage";
import { WelcomePage } from "./pages/WelcomePage";
import { isLive } from "./lib/pricing";
import { OnboardingProvider } from "./onboarding/OnboardingContext";

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, billingEnabled } = useAuth();
  const { pathname } = useLocation();

  if (loading) {
    return (
      <div role="status" aria-label="Loading" className="flex min-h-dvh items-center justify-center">
        <span className="size-2 animate-ping rounded-full bg-accent" />
      </div>
    );
  }

  if (!user) {
    // The front page is the marketing page when signed out, Today when signed in.
    return pathname === "/" ? <LandingPage /> : <Navigate to="/login" replace />;
  }

  // Every account starts with a card-required trial; until then, only the gate.
  if (billingEnabled && user.subscription_status === null) {
    return <StartTrialPage />;
  }

  return <>{children}</>;
}

/** Signed in, trial or not: the pages around Stripe Checkout. */
function SignedInRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div role="status" aria-label="Loading" className="flex min-h-dvh items-center justify-center">
        <span className="size-2 animate-ping rounded-full bg-accent" />
      </div>
    );
  }
  return user ? <>{children}</> : <Navigate to="/login" replace />;
}

function StartTrialRoute() {
  const { user } = useAuth();
  return user && isLive(user) ? <Navigate to="/" replace /> : <StartTrialPage />;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div role="status" aria-label="Loading" className="flex min-h-dvh items-center justify-center">
        <span className="size-2 animate-ping rounded-full bg-accent" />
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
      <Route
        path="/forgot-password"
        element={
          <PublicOnlyRoute>
            <ForgotPasswordPage />
          </PublicOnlyRoute>
        }
      />
      {/* Opened from the emailed link; works signed in or out. */}
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      {/* Legal pages: readable signed in or out. */}
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route
        path="/start-trial"
        element={
          <SignedInRoute>
            <StartTrialRoute />
          </SignedInRoute>
        }
      />
      <Route
        path="/welcome"
        element={
          <SignedInRoute>
            <WelcomePage />
          </SignedInRoute>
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
            {/* Inside the router and only when signed in: the tour navigates between pages. */}
            <OnboardingProvider>
              <Layout />
            </OnboardingProvider>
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
