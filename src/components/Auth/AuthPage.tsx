import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { SignInForm } from "./SignInForm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

export function AuthPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && user) {
      // Coming from "Connect to Grammy ERP" (Claude): go back to that step after logging in.
      let next: string | null = null;
      // The consent page clears it once it has opened: this effect can run more than once per login.
      try { next = sessionStorage.getItem("erp-after-login"); } catch { /* ignore */ }
      navigate(next && next.startsWith("/oauth/consent?") ? next : "/dashboard", { replace: true });
    }
  }, [user, loading, navigate]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-muted">
        <Loader2 className="h-8 w-8 animate-spin" />
        <span className="ml-2">Loading...</span>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-8">
        <div className="text-center">
          <img
            className="mx-auto h-12 w-auto"
            src="https://grammyelectronics.com/wp-content/uploads/2021/04/grammy-logo@2x-1-1.png"
            alt="Grammy Group of Companies"
          />
          <h2 className="mt-6 text-3xl font-extrabold text-foreground">
            Welcome to Grammy Group of Companies
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Manufacturing Management System
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-center">Sign In</CardTitle>
          </CardHeader>
          <CardContent>
            <SignInForm />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
