import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Meter } from "@/components/ui/meter";
import { useAuth } from "@/contexts/AuthContext";
import { SignInForm } from "./SignInForm";
import { Sound, SoundStrip } from "./SoundStrip";

export function AuthPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const sound = useRef<Sound>(null);

  useEffect(() => { document.title = "Sign in | Grammy ERP"; }, []);
  useEffect(() => {
    if (!loading && user) {
      // Coming from "Connect to Grammy ERP" (Claude): go back to that step after logging in.
      let next: string | null = null;
      // The consent page clears it once it has opened: this effect can run more than once per login.
      try { next = sessionStorage.getItem("erp-after-login"); } catch { /* ignore */ }
      navigate(next && (next.startsWith("/oauth/consent?") || next.startsWith("/p/")) ? next : "/dashboard", { replace: true });
    }
  }, [user, loading, navigate]);

  if (loading) {
    return (
      <div role="status" aria-label="Opening the ERP" className="flex min-h-[100dvh] items-center justify-center bg-background">
        <Meter className="text-[34px]" />
      </div>
    );
  }

  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-background px-4 pb-[16vh] pt-10">
      <SoundStrip ref={sound} />
      <main className="relative w-full max-w-[25rem]">
        <img
          className="mx-auto h-12 w-auto"
          src="https://grammyelectronics.com/wp-content/uploads/2021/04/grammy-logo@2x-1-1.png"
          alt="Grammy Group of Companies"
        />
        <div className="mt-7 rounded-xl border border-border/70 bg-card p-6 shadow-lg sm:p-8">
          <h1 className="text-[23px] font-bold leading-tight tracking-[-0.02em]">Sign in to Grammy ERP</h1>
          <p className="mb-6 mt-1 text-sm text-muted-foreground">Manufacturing Management System</p>
          <SignInForm onKey={() => sound.current?.play()} />
        </div>
      </main>
    </div>
  );
}
