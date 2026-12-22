import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Loader2, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const SUPABASE_URL = "https://oacdhvmpkuadlyvvvbpq.supabase.co";
// The public (anon) key, the same one the app itself uses.
const API_KEY = (supabase as any).supabaseKey as string;
export const AFTER_LOGIN_KEY = "erp-after-login";

type Details = { authorization_id?: string; redirect_url?: string; client?: { name?: string; uri?: string }; redirect_uri?: string; scope?: string };

async function call(path: string, token: string, body?: unknown) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1${path}`, {
    method: body ? "POST" : "GET",
    headers: { apikey: API_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.msg || data?.message || data?.error_description || `Error ${res.status}`);
  return data;
}

/**
 * Sign-in step when a team member connects Claude (or another approved app) to the ERP:
 * after they log in, they see which app asks to act as them and approve or deny it.
 * The app then works with that person's own ERP access - nothing more.
 */
export default function OAuthConsent() {
  const [params] = useSearchParams();
  const id = params.get("authorization_id");
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      // Log in first, then come back here.
      try { sessionStorage.setItem(AFTER_LOGIN_KEY, `/oauth/consent?authorization_id=${encodeURIComponent(id ?? "")}`); } catch { /* ignore */ }
      navigate("/", { replace: true });
      return;
    }
    try { sessionStorage.removeItem(AFTER_LOGIN_KEY); } catch { /* ignore */ }
    if (!id) { setError("This link is missing its authorization id. Start the connection again from Claude."); return; }
    (async () => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) { setError("Your session has ended. Log in again."); return; }
      try {
        const d: Details = await call(`/oauth/authorizations/${encodeURIComponent(id)}`, token);
        if (!d.authorization_id && d.redirect_url) { window.location.assign(d.redirect_url); return; } // approved before
        setDetails(d);
      } catch (e: any) { setError(e.message); }
    })();
  }, [loading, user, id, navigate]);

  const decide = async (action: "approve" | "deny") => {
    if (!id) return;
    setBusy(true);
    try {
      const { data } = await supabase.auth.getSession();
      const r = await call(`/oauth/authorizations/${encodeURIComponent(id)}/consent`, data.session!.access_token, { action });
      if (r.redirect_url) window.location.assign(r.redirect_url);
    } catch (e: any) { setError(e.message); setBusy(false); }
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-muted px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /> Connect to Grammy ERP</CardTitle>
          <CardDescription>Grammy Group of Companies · Manufacturing Management System</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? <p className="text-sm text-destructive">{error}</p> : !details ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Checking…</p>
          ) : (
            <>
              <p className="text-sm">
                <strong>{details.client?.name ?? "An app"}</strong> wants to work in the ERP as <strong>{user?.email}</strong>.
              </p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                <li>It can read and change only what you can in the ERP.</li>
                <li>Parts and BOM changes follow the same approvals as the ERP screens.</li>
                <li>You can disconnect it any time in Claude.</li>
              </ul>
              {details.redirect_uri && <p className="break-all text-xs text-muted-foreground">Returns to: {details.redirect_uri}</p>}
              <div className="flex justify-end gap-2">
                <Button variant="outline" disabled={busy} onClick={() => decide("deny")}>Deny</Button>
                <Button disabled={busy} onClick={() => decide("approve")}>{busy ? "Connecting…" : "Allow"}</Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
