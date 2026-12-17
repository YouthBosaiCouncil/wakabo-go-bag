"use client";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import AppShell, { EntryPanel } from "@/components/AppShell";
import { Button, Problem, Title, useHydrated } from "@/components/ui";
import { clientAuth } from "@/lib/firebase";

export default function AdminLoginPage() {
  const router = useRouter();
  const hydrated = useHydrated();
  const password = useRef<HTMLInputElement>(null);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const email = form.get("email");
    const secret = form.get("password");
    if (typeof email !== "string" || typeof secret !== "string") return;
    setBusy(true);
    setError("");
    try {
      const auth = clientAuth();
      const { user } = await signInWithEmailAndPassword(auth, email.trim(), secret);
      if ((await user.getIdTokenResult()).claims.admin !== true) {
        await signOut(auth);
        setError("このアカウントには管理者権限がありません。");
      } else {
        router.replace("/admin");
        return;
      }
    } catch (e) {
      const code = (e as { code?: string })?.code;
      setError(
        code === "auth/too-many-requests"
          ? "しばらく待ってから、もう一度お試しください。"
          : code === "auth/network-request-failed"
            ? "通信できませんでした。接続を確認してください。"
            : "ログインできませんでした。メールアドレスとパスワードを確認してください。",
      );
    } finally {
      if (password.current) password.current.value = "";
      setVisible(false);
    }
    setBusy(false);
    password.current?.focus();
  }

  return (
    <AppShell>
      <EntryPanel>
        <Title>管理者ログイン</Title>
        <p>ワークの進行と教材の管理ができます。</p>
        <form method="post" className="form-stack" onSubmit={login}>
          <div className="field">
            <label htmlFor="admin-email">メールアドレス</label>
            <input
              id="admin-email"
              name="email"
              type="email"
              autoComplete="username"
              spellCheck={false}
              maxLength={254}
              required
              readOnly={busy}
              disabled={!hydrated}
            />
          </div>
          <div className="field">
            <label htmlFor="admin-password">パスワード</label>
            <div className="field-icon">
              <input
                id="admin-password"
                name="password"
                ref={password}
                type={visible ? "text" : "password"}
                spellCheck={false}
                autoComplete="current-password"
                required
                readOnly={busy}
                disabled={!hydrated}
              />
              <Button
                size="icon"
                variant="ghost"
                disabled={busy}
                aria-label={visible ? "パスワードを隠す" : "パスワードを表示"}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={19} /> : <Eye size={19} />}
              </Button>
            </div>
          </div>
          {error && <Problem>{error}</Problem>}
          <Button type="submit" size="lg" disabled={!hydrated || busy}>
            {busy ? "ログイン中…" : "ログイン"}
            <ArrowRight size={20} />
          </Button>
        </form>
      </EntryPanel>
    </AppShell>
  );
}
