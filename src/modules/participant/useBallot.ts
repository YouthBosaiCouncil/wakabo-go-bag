import { useEffect, useRef, useState } from "react";
import { api, ApiError, messageFor } from "@/lib/api";
import { participantUser } from "@/lib/firebase";
import type { BallotInput, Participation } from "@/domain/model";

const storageMessage = "このタブに回答を一時保存できません。ブラウザの保存設定を確認してください。";
type Recovery = { key: string; pending: BallotInput | null; error?: string };

export function useBallot(
  info: Participation,
  practice: boolean,
  onSubmitted: (ids: string[]) => void,
) {
  const [state, setState] = useState<Recovery | null>(practice ? { key: "", pending: null } : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsJoin, setNeedsJoin] = useState(false);
  const sending = useRef(false);

  useEffect(() => {
    if (practice) return;
    let active = true;
    participantUser()
      .then(async (user) => {
        if (!active) return;
        const key = [
          "wakabo-ballot-v2",
          user.uid,
          info.session.id,
          info.session.generation,
          info.team?.id ?? "individual",
        ].join(":");
        let pending: BallotInput | null = null;
        try {
          const raw = sessionStorage.getItem(key);
          if (raw !== null) {
            // Only a pending ballot needs client-side schema validation.
            // A failed download must never discard an unconfirmed vote.
            const schema = await import("@/domain/model").catch(() => null);
            if (!active) return;
            if (!schema) {
              setState({
                key,
                pending: null,
                error: "保存された回答を確認できません。通信環境を確認し、参加し直してください。",
              });
              return;
            }
            try {
              pending = schema.restoreBallot(raw, info);
            } catch {
              sessionStorage.removeItem(key);
              setError("保存された回答を読み取れませんでした。選び直してください。");
            }
          }
          setState({ key, pending });
        } catch {
          setState({ key, pending: null, error: storageMessage });
        }
      })
      .catch(() => {
        if (active)
          setState({
            key: "",
            pending: null,
            error: "参加情報を確認できませんでした。参加し直してください。",
          });
      });
    return () => {
      active = false;
    };
  }, [info, practice]);

  async function submit(selection: string[]) {
    if (!state || state.error || sending.current || !selection.length || needsJoin) return;
    if (practice) return onSubmitted(selection);
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const payload = state.pending ?? {
        requestId: crypto.randomUUID(),
        generation: info.session.generation,
        teamId: info.team?.id ?? null,
        selectedItemIds: selection,
      };
      try {
        // Persist first. An ambiguous network failure must never create
        // a second workshop vote, including after reloading the page.
        sessionStorage.setItem(state.key, JSON.stringify(payload));
      } catch {
        setError(storageMessage);
        return;
      }
      setState({ ...state, pending: payload });
      await api("/submit/" + info.session.id, { method: "POST", body: payload, participant: true });
      try {
        sessionStorage.removeItem(state.key);
      } catch {
        // Acknowledged by the server. A subsequent replay is idempotent.
      }
      onSubmitted(payload.selectedItemIds);
    } catch (error) {
      if (error instanceof ApiError && [400, 401, 403, 404, 409, 413].includes(error.status)) {
        // A definitive rejection means the ballot cannot be replayed as-is.
        // Keep it for ambiguous delivery (including a temporary 401 on retry).
        if (error.status !== 401) {
          try {
            sessionStorage.removeItem(state.key);
          } catch {
            setError(storageMessage);
            setNeedsJoin(true);
            return;
          }
          setState({ ...state, pending: null });
        }
        setNeedsJoin(true);
      }
      setError(messageFor(error));
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }
  return {
    ready: !!state,
    pending: state?.pending,
    busy,
    error: state?.error ?? error,
    needsJoin: needsJoin || !!state?.error,
    submit,
  };
}
