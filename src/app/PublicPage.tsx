"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { api, ApiError } from "@/lib/api";
import AppShell from "@/components/AppShell";
import { Loading } from "@/components/ui";
import ParticipantMode, { OpeningWork } from "@/modules/participant/ParticipantMode";
import JoinForm from "@/modules/participant/JoinForm";
import PracticeResult from "@/modules/participant/PracticeResult";
import { practice } from "@/domain/catalog";
import type { Participation } from "@/domain/model";

const ResultsDashboard = dynamic(() => import("@/modules/admin/ResultsDashboard"), {
  loading: () => <Loading>結果を読み込み中…</Loading>,
});

type Phase =
  | { kind: "join"; returning?: boolean }
  | { kind: "loading" }
  | { kind: "pick"; info: Participation; initial?: string[]; focus?: boolean }
  | { kind: "practice"; reason: string; initial?: string[] }
  | { kind: "practiceResult"; selected: string[]; reason: string }
  | { kind: "results"; info: Participation; selected: string[] };

export default function PublicPage({
  codeEntry = false,
  configured,
}: {
  codeEntry?: boolean;
  configured: boolean;
}) {
  const [phase, setPhase] = useState<Phase>(
    codeEntry
      ? { kind: "join" }
      : configured
        ? { kind: "loading" }
        : { kind: "practice", reason: "回答は送信されません。" },
  );

  function rejoin() {
    if (!configured) return window.location.reload();
    window.scrollTo({ top: 0, behavior: "instant" });
    setPhase(codeEntry ? { kind: "join", returning: true } : { kind: "loading" });
  }
  useEffect(() => {
    if (phase.kind !== "loading") return;
    const controller = new AbortController();
    const { signal } = controller;
    api<Participation>("/join", { method: "POST", body: {}, participant: true, signal })
      .then((info) => {
        if (!signal.aborted) setPhase({ kind: "pick", info });
      })
      .catch((error) => {
        if (signal.aborted) return;
        const status =
          error instanceof ApiError && error.status === 429
            ? error.message
            : error instanceof ApiError && [404, 409].includes(error.status)
              ? "現在、公開中のワークはありません。"
              : "公開ワークに接続できません。";
        setPhase({ kind: "practice", reason: status + "練習の回答は送信されません。" });
      });
    return () => controller.abort();
  }, [phase.kind]);

  return (
    <AppShell>
      {phase.kind === "loading" && (
        <OpeningWork
          onPractice={() =>
            setPhase({ kind: "practice", reason: "練習の回答は送信されません。", initial: [] })
          }
        />
      )}
      {phase.kind === "join" && (
        <JoinForm
          focus={phase.returning}
          configured={configured}
          onJoin={(info) => setPhase({ kind: "pick", info, focus: true })}
        />
      )}
      {phase.kind === "practice" && (
        <ParticipantMode
          info={practice}
          canRetry={configured}
          focus={phase.initial !== undefined}
          practiceMessage={phase.reason}
          initial={phase.initial}
          onRejoin={rejoin}
          onSubmitted={(selected) =>
            setPhase({ kind: "practiceResult", selected, reason: phase.reason })
          }
        />
      )}
      {phase.kind === "practiceResult" && (
        <PracticeResult
          selected={phase.selected}
          onBack={(reset) =>
            setPhase({
              kind: "practice",
              reason: phase.reason,
              initial: reset ? [] : phase.selected,
            })
          }
        />
      )}
      {phase.kind === "pick" && (
        <ParticipantMode
          info={phase.info}
          initial={phase.initial}
          focus={phase.focus}
          onRejoin={rejoin}
          onSubmitted={(selected) => setPhase({ kind: "results", info: phase.info, selected })}
        />
      )}
      {phase.kind === "results" && (
        <ResultsDashboard
          sessionId={phase.info.session.id}
          participant={phase.info}
          selected={phase.selected}
          onRejoin={rejoin}
          onBack={() => {
            if (phase.info.session.kind === "public") return rejoin();
            setPhase({
              kind: "pick",
              info: phase.info,
              initial: phase.info.team ? phase.selected : [],
              focus: true,
            });
          }}
        />
      )}
    </AppShell>
  );
}
