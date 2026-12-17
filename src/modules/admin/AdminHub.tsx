"use client";
import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import { Loading, Notification } from "@/components/ui";
import type { NotificationType } from "@/types";
import SessionManager from "./SessionManager";

const ItemListManager = dynamic(() => import("./ItemListManager"), {
  loading: () => <Loading>教材を読み込み中…</Loading>,
});

export default function AdminHub() {
  const [catalogs, setCatalogs] = useState(false);
  const [notification, notify] = useState<NotificationType>(null);
  const dismiss = useCallback(() => notify(null), []);
  return (
    <>
      {notification && <Notification {...notification} onClose={dismiss} />}
      {catalogs ? (
        <ItemListManager switchTab={setCatalogs} notify={notify} />
      ) : (
        <SessionManager switchTab={setCatalogs} notify={notify} />
      )}
    </>
  );
}
