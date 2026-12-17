"use client";

import { useTransition } from "react";
import { RefreshCw } from "lucide-react";
import AppShell, { EntryPanel } from "@/components/AppShell";
import { Button, Title } from "@/components/ui";

// Do not render or log the exception. The server/API may include private data.
export default function PageError({ retry }: { retry: () => void }) {
  const [busy, startTransition] = useTransition();
  return (
    <AppShell>
      <EntryPanel>
        <Title focus>表示できません</Title>
        <p role="alert">
          通信環境を確認してもう一度お試しください。教材の作成や更新の途中だった場合は、一覧で保存状況を確認してください。
        </p>
        <Button
          className="recovery"
          size="lg"
          disabled={busy}
          onClick={() => startTransition(retry)}
        >
          <RefreshCw className={busy ? "spinner" : ""} size={20} />
          {busy ? "読み込み中…" : "もう一度読み込む"}
        </Button>
      </EntryPanel>
    </AppShell>
  );
}
