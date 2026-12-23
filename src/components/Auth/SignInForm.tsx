import { useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

/** What to do about it, instead of what the login server calls it. */
const inPlainWords = (message: string) =>
  /invalid login credentials/i.test(message) ? "The email or the password is not right. Try again, or ask your admin for a new password."
    : /refresh token/i.test(message) ? "Your last session has ended. Sign in again."
    : /fetch|network/i.test(message) ? "The ERP could not be reached. Check the internet connection and try again."
    : message;

export function SignInForm({ onKey }: { onKey?: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState("");
  const form = useRef<HTMLFormElement>(null);

  const fail = (message: string) => {
    setProblem(inPlainWords(message));
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      form.current?.animate([0, -7, 6, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 380, easing: "ease-out" });
    }
  };

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setProblem("");
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error) { fail(error.message); return; }
      // AuthPage sends the person on: to the dashboard, or back to connecting Claude.
      toast.success("Signed in");
    } catch (error: any) {
      fail(error?.message ?? "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form ref={form} onSubmit={signIn} onInput={onKey} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" type="email" autoComplete="username" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@grammyacoustics.com" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <div className="relative">
          <Input id="password" type={shown ? "text" : "password"} autoComplete="current-password" required className="pr-11" value={password}
            onChange={(e) => setPassword(e.target.value)} onKeyUp={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)} onBlur={() => setCapsLock(false)} />
          <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? "Hide the password" : "Show the password"}
            className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {capsLock && <p className="text-[13.5px] text-warning">Caps Lock is on.</p>}
      </div>
      {problem && <p role="alert" className="rounded-md bg-destructive-wash px-3 py-2 text-sm text-destructive">{problem}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={loading}>{loading ? "Signing in…" : "Sign in"}</Button>
    </form>
  );
}
