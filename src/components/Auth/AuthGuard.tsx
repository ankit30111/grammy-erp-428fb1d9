import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Meter } from "@/components/ui/meter";
import { useAuth } from "@/contexts/AuthContext";

interface AuthGuardProps {
  children: React.ReactNode;
}

/**
 * Single source of auth truth: AuthContext. This component must never call
 * supabase.auth.getSession() or register its own onAuthStateChange listener —
 * doing so triggered parallel token refreshes, hit the auth rate limit (429),
 * and bounced signed-in users back to the login page.
 */
export function AuthGuard({ children }: AuthGuardProps) {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !user) {
      // A label scanned before the login: open its part afterwards.
      if (location.pathname.startsWith("/p/")) try { sessionStorage.setItem("erp-after-login", location.pathname); } catch { /* the dashboard then */ }
      navigate("/", { replace: true });
    }
  }, [user, loading, navigate]);

  if (loading) {
    return (
      <div role="status" aria-label="Opening the ERP" className="flex min-h-[100dvh] items-center justify-center">
        <Meter className="text-[34px]" />
      </div>
    );
  }

  if (!user) {
    return null; // Redirecting to login
  }

  return <>{children}</>;
}
