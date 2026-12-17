import "@/modules/admin/admin.css";
import type { ReactNode } from "react";
import AppShell, { EntryPanel } from "@/components/AppShell";
import { Title } from "@/components/ui";
import { isWorkspaceConfigured } from "@/server/availability";

export const metadata = { title: "管理者 | 防災もちだしバッグ", robots: "noindex, nofollow" };

export default function AdminLayout({ children }: { children: ReactNode }) {
  if (isWorkspaceConfigured()) return children;
  return (
    <AppShell>
      <EntryPanel>
        <Title>管理者ログイン</Title>
        <p>この環境では管理機能が設定されていません。公開ワークでひとり練習を試せます。</p>
      </EntryPanel>
    </AppShell>
  );
}
