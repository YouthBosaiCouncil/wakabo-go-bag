"use client";
import dynamic from "next/dynamic";
import { useAdminAuth } from "@/lib/adminAuth";
import AppShell from "@/components/AppShell";
import { Loading, Problem } from "@/components/ui";

const AdminHub = dynamic(() => import("@/modules/admin/AdminHub"), {
  loading: () => <Loading>管理画面を読み込み中…</Loading>,
});

export default function AdminPage() {
  const { uid, error, logout } = useAdminAuth();
  return (
    <AppShell onLogout={uid || error ? logout : undefined}>
      {error ? (
        <Problem retry={() => window.location.reload()}>{error}</Problem>
      ) : uid ? (
        <AdminHub key={uid} />
      ) : (
        <Loading>管理者権限を確認中…</Loading>
      )}
    </AppShell>
  );
}
