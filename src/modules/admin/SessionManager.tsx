import { useLayoutEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ChartColumn,
  GraduationCap,
  Link2,
  Megaphone,
  Play,
  Square,
  Trash2,
  UsersRound,
  Globe2,
} from "lucide-react";
import { matches } from "@/domain/search";
import { api } from "@/lib/api";
import { Button, ItemArt, Loading, Problem } from "@/components/ui";
import type { SessionSummary } from "@/domain/model";
import {
  ActionDialog,
  DirectoryHeader,
  fetchSessions,
  NameFilter,
  useDirectory,
  type ManagerProps,
} from "./Directory";
import SessionForm from "./SessionForm";
import InvitationDialog from "./InvitationDialog";

const ResultsDashboard = dynamic(() => import("./ResultsDashboard"), {
  loading: () => <Loading>集計を読み込み中…</Loading>,
});

const kinds = {
  public: { label: "公開", icon: Globe2 },
  workshop: { label: "コード式", icon: UsersRound },
  lesson: { label: "授業", icon: GraduationCap },
};

const operations = {
  open: { title: "受付を開始しますか？", label: "受付を開始", message: "受付を開始しました。" },
  closed: { title: "受付を終了しますか？", label: "受付を終了", message: "受付を終了しました。" },
  publish: {
    title: "公開ワークに設定しますか？",
    label: "トップに公開",
    message: "公開ワークを切り替えました。",
  },
  delete: {
    title: "セッションを削除しますか？",
    label: "削除する",
    message: "セッションを削除しました。",
  },
};

type Dialog =
  | { kind: "create" }
  | { kind: "codes" | "results"; row: SessionSummary }
  | { kind: "action"; action: keyof typeof operations; row: SessionSummary };

function displayStatus(row: SessionSummary, activeId?: string | null) {
  return row.status === "open" && row.kind === "public" && row.id !== activeId
    ? "waiting"
    : row.status;
}

const statuses = { waiting: "公開待ち", open: "受付中", closed: "受付終了", deleting: "削除中" };

export default function SessionManager({ switchTab, notify }: ManagerProps) {
  const { entries, loading, activeSessionId, error, nextCursor, refresh } =
    useDirectory(fetchSessions);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const returnTo = useRef<{ id: string; scrollTop: number } | null>(null);
  useLayoutEffect(() => {
    if (dialog || !returnTo.current) return;
    window.scrollTo({ top: returnTo.current.scrollTop, behavior: "instant" });
    document.getElementById("result-" + returnTo.current.id)?.focus({ preventScroll: true });
    returnTo.current = null;
  }, [dialog]);

  function done(message: string) {
    if (dialog?.kind === "create") {
      setQuery("");
      setStatus("");
    }
    setDialog(null);
    notify({ type: "success", message });
    refresh();
  }
  const close = () => setDialog(null);
  if (dialog?.kind === "results")
    return <ResultsDashboard sessionId={dialog.row.id} onBack={close} />;

  const rows = entries.filter(
    (row) =>
      matches(row.name, query) &&
      (!status ||
        (status === "active"
          ? activeSessionId === row.id
          : status === displayStatus(row, activeSessionId))),
  );
  const current = entries.find((entry) => entry.id === activeSessionId);

  return (
    <section>
      <DirectoryHeader
        switchTab={switchTab}
        loading={loading}
        refresh={refresh}
        create={() => setDialog({ kind: "create" })}
      />
      <NameFilter query={query} onChange={setQuery} label="セッション名で検索">
        <select
          aria-label="受付状態"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          <option value="">すべての状態</option>
          <option value="active">トップに公開中</option>
          {Object.entries(statuses).map(([value, label]) => (
            <option value={value} key={value}>
              {label}
            </option>
          ))}
        </select>
      </NameFilter>
      {error && <Problem retry={() => refresh()}>{error}</Problem>}
      {loading && !entries.length && <Loading>セッションを読み込み中…</Loading>}
      {!loading && !error && !rows.length && (
        <div className="surface empty-state">
          <ItemArt item={{ icon: "backpack", name: "バッグ" }} size={78} />
          {entries.length ? (
            <p>表示中の一覧に一致するセッションはありません。</p>
          ) : (
            <>
              <h2>最初のセッションを作りましょう</h2>
              <p>教材と参加方法を選んで、ワークを準備できます。</p>
              <Button onClick={() => setDialog({ kind: "create" })}>新しいセッション</Button>
            </>
          )}
        </div>
      )}
      {!!rows.length && (
        <div className="surface directory" aria-busy={loading}>
          <div className="directory-labels" aria-hidden="true">
            <span>セッション</span>
            <span>教材</span>
            <span>状態</span>
          </div>
          <ul aria-label="セッション一覧">
            {rows.map((row) => {
              const { icon: Icon, label } = kinds[row.kind];
              const active = row.id === activeSessionId;
              const state = displayStatus(row, activeSessionId);
              const deleting = row.status === "deleting";
              const open = row.status === "open";
              const action = (op: keyof typeof operations) =>
                setDialog({ kind: "action", action: op, row });
              return (
                <li key={row.id} className="directory-row">
                  <div className="listing-name">
                    <span className={"kind-icon " + row.kind}>
                      <Icon size={25} />
                    </span>
                    <div>
                      <h2>{row.name}</h2>
                      <div className="row-info">
                        <span>
                          {label}
                          {row.kind === "lesson" && "・" + row.teamCount + "チーム"}
                        </span>
                        {active && (
                          <span className="active-flag">
                            <Megaphone size={15} />
                            トップに公開中
                          </span>
                        )}
                        {row.archived && <span>移行済み・参照専用</span>}
                      </div>
                    </div>
                  </div>
                  <div className="row-catalog">
                    <ItemArt item={{ name: "バッグ", icon: "backpack" }} size={32} />
                    <span>
                      {row.catalog.name} <b>v{row.catalog.version}</b>
                    </span>
                  </div>
                  <div className={"row-status " + state}>{statuses[state]}</div>
                  <div className="row-actions">
                    {!deleting && (
                      <>
                        {!row.archived && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => action(open ? "closed" : "open")}
                          >
                            {open ? (
                              <>
                                <Square size={15} />
                                受付を終了
                              </>
                            ) : (
                              <>
                                <Play size={15} />
                                受付を開始
                              </>
                            )}
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          size="sm"
                          id={"result-" + row.id}
                          onClick={() => {
                            returnTo.current = { id: row.id, scrollTop: window.scrollY };
                            setDialog({ kind: "results", row });
                          }}
                        >
                          <ChartColumn size={16} />
                          集計結果
                        </Button>
                        {row.kind !== "public" && !row.archived && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setDialog({ kind: "codes", row })}
                          >
                            <Link2 size={17} />
                            参加コード
                          </Button>
                        )}
                        {row.kind === "public" && open && !active && !row.archived && (
                          <Button size="sm" onClick={() => action("publish")}>
                            <Megaphone size={16} />
                            トップに公開
                          </Button>
                        )}
                      </>
                    )}
                    <Button
                      size={deleting ? "sm" : "icon"}
                      variant="ghost"
                      className="row-delete"
                      aria-label={row.name + (deleting ? "の削除を再試行" : "を削除")}
                      title="削除"
                      onClick={() => action("delete")}
                    >
                      <Trash2 size={18} />
                      {deleting && "削除を再試行"}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {nextCursor && (
        <div className="load-more">
          <Button variant="secondary" onClick={() => refresh(nextCursor)} disabled={loading}>
            {loading ? "読み込み中…" : "過去のセッションをさらに表示"}
          </Button>
        </div>
      )}

      {dialog?.kind === "create" && <SessionForm onClose={close} onDone={done} />}
      {dialog?.kind === "codes" && (
        <InvitationDialog
          session={dialog.row}
          onClose={close}
          onRotated={() => done("参加コードを再発行しました。新しいコードを確認してください。")}
        />
      )}
      {dialog?.kind === "action" && (
        <ActionDialog
          {...operations[dialog.action]}
          onClose={close}
          danger={dialog.action === "delete"}
          action={() =>
            api(
              "/sessions/" +
                dialog.row.id +
                (dialog.action === "delete" ? "" : "/" + dialog.action),
              {
                method: dialog.action === "delete" ? "DELETE" : "POST",
              },
            )
          }
          onDone={() =>
            done(
              dialog.action === "open" && dialog.row.kind === "public"
                ? "公開待ちです。「トップに公開」で参加者に表示できます。"
                : operations[dialog.action].message,
            )
          }
        >
          <h3 className="subject">{dialog.row.name}</h3>
          {dialog.action === "open" && (
            <p>
              {dialog.row.kind === "public"
                ? "開始後に「トップに公開」を押すと、誰でも公開ワークに参加できます。"
                : "参加コードを知っている人が参加・回答できるようになります。"}
            </p>
          )}
          {dialog.action === "closed" && (
            <p>新しい参加や回答はできなくなります。集計は残り、あとから受付を再開できます。</p>
          )}
          {dialog.action === "publish" && (
            <p>
              誰でもトップページから参加できます。
              {activeSessionId && (
                <>
                  現在公開中の{current ? "「" + current.name + "」" : "ワーク"}
                  への回答はできなくなります。
                </>
              )}
            </p>
          )}
          {dialog.action === "delete" && (
            <p>参加コード、回答、集計結果をすべて削除します。この操作は元に戻せません。</p>
          )}
        </ActionDialog>
      )}
    </section>
  );
}
