"use client";
import { useEffect, useState } from "react";
import { onIdTokenChanged, signOut } from "firebase/auth";
import { useRouter } from "next/navigation";
import { api, messageFor } from "./api";
import { clientAuth } from "./firebase";

export function useAdminAuth() {
  const router = useRouter();
  const [uid, setUid] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let check: AbortController | undefined;
    // A document restored from bfcache can retain the old in-memory Auth
    // instance even after a logout in a later document in the same tab.
    function hideCachedPage(event: PageTransitionEvent) {
      if (event.persisted) document.body.hidden = true;
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pagehide", hideCachedPage);
    window.addEventListener("pageshow", restore);
    const unsubscribe = onIdTokenChanged(clientAuth(), (user) => {
      check?.abort();
      if (!user) {
        setUid("");
        router.replace("/admin/login");
        return;
      }
      check = new AbortController();
      const { signal } = check;
      // The server verifies revocation and the user's current claim.
      api("/admin", { signal })
        .then(() => {
          if (!signal.aborted) {
            setError("");
            setUid(user.uid);
          }
        })
        .catch((e) => {
          if (!signal.aborted) {
            setUid("");
            setError(messageFor(e));
          }
        });
    });
    return () => {
      check?.abort();
      window.removeEventListener("pagehide", hideCachedPage);
      window.removeEventListener("pageshow", restore);
      unsubscribe();
    };
  }, [router]);

  function logout() {
    setUid("");
    void signOut(clientAuth()).catch(() =>
      setError("ログアウトできませんでした。再度お試しください。"),
    );
  }
  return { uid, error, logout };
}
