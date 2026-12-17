import { useEffect, useState, type ReactNode } from "react";
import { BookOpen, Plus, RefreshCw, Search, UsersRound } from "lucide-react";
import { Button, Confirm, Problem, Title } from "@/components/ui";
import { api, messageFor } from "@/lib/api";
import type { CatalogSummary, Page, SessionPage } from "@/domain/model";
import type { Notify } from "@/types";

export type ManagerProps = { switchTab: (catalogs: boolean) => void; notify: Notify };
type Batch<T> = Page<T> & { activeSessionId?: string | null };
type Listing = { id: string; name: string };

export function fetchCatalogs(cursor: string, signal: AbortSignal) {
  return api<Page<CatalogSummary>>("/catalogs" + cursor, { signal });
}

export async function fetchSessions(cursor: string, signal: AbortSignal) {
  const { sessions: entries, ...page } = await api<SessionPage>("/sessions" + cursor, { signal });
  return { ...page, entries };
}

export function useDirectory<T extends Listing>(
  fetchPage: (cursor: string, signal: AbortSignal) => Promise<Batch<T>>,
) {
  const [page, setPage] = useState<Batch<T>>({ entries: [], nextCursor: null });
  const [query, setQuery] = useState({ cursor: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fetchPage(query.cursor ? "?cursor=" + encodeURIComponent(query.cursor) : "", signal)
      .then((next) => {
        if (signal.aborted) return;
        setPage((prev) => {
          if (!query.cursor) return next;
          const merged = new Map([...prev.entries, ...next.entries].map((item) => [item.id, item]));
          return { ...next, entries: Array.from(merged.values()) };
        });
      })
      .catch((e) => {
        if (!signal.aborted) setError(messageFor(e));
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, fetchPage]);

  function refresh(cursor = "") {
    setLoading(true);
    setError("");
    setQuery({ cursor });
  }

  return { ...page, loading, error, refresh };
}

export function DirectoryHeader({
  catalogs = false,
  switchTab,
  create,
  loading,
  refresh,
}: {
  catalogs?: boolean;
  switchTab: ManagerProps["switchTab"];
  create: () => void;
  loading: boolean;
  refresh: () => void;
}) {
  return (
    <>
      <div className="title-row admin-heading">
        <Title>ワークの管理</Title>
        <Button size="lg" onClick={create}>
          <Plus size={22} />
          {catalogs ? "新しい教材" : "新しいセッション"}
        </Button>
      </div>
      <div className="directory-tabs">
        <button
          type="button"
          className="choice"
          aria-pressed={!catalogs}
          onClick={() => switchTab(false)}
        >
          <UsersRound size={19} />
          セッション
        </button>
        <button
          type="button"
          className="choice"
          aria-pressed={catalogs}
          onClick={() => switchTab(true)}
        >
          <BookOpen size={19} />
          教材
        </button>
        <div className="tab-rule" />
        <Button variant="secondary" onClick={() => refresh()} disabled={loading}>
          <RefreshCw size={17} className={loading ? "spinner" : ""} />
          更新
        </Button>
      </div>
    </>
  );
}

export function NameFilter({
  query,
  onChange,
  label,
  children,
}: {
  query: string;
  onChange: (value: string) => void;
  label: string;
  children?: ReactNode;
}) {
  return (
    <div className="directory-filter">
      <div className="search-box">
        <Search size={19} />
        <input
          type="search"
          aria-label={label}
          placeholder={label}
          value={query}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      {children}
    </div>
  );
}

export function ActionDialog({
  title,
  label,
  children,
  danger = false,
  action,
  onDone,
  onClose,
}: {
  title: string;
  label: string;
  children: ReactNode;
  danger?: boolean;
  action: () => Promise<unknown>;
  onDone: () => void;
  onClose: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      onDone();
    } catch (e) {
      setError(messageFor(e));
      setBusy(false);
    }
  }
  return (
    <Confirm
      title={title}
      onCancel={onClose}
      label={label}
      onConfirm={run}
      danger={danger}
      busy={busy}
    >
      {children}
      {error && <Problem reveal>{error}</Problem>}
    </Confirm>
  );
}
