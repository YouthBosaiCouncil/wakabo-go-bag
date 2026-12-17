import { useState } from "react";
import { Copy, Pencil, Trash2 } from "lucide-react";
import { Button, ItemArt, Loading, Problem } from "@/components/ui";
import { matches } from "@/domain/search";
import { api } from "@/lib/api";
import type { CatalogSummary } from "@/domain/model";
import {
  ActionDialog,
  DirectoryHeader,
  fetchCatalogs,
  NameFilter,
  useDirectory,
  type ManagerProps,
} from "./Directory";
import CatalogEditor from "./CatalogEditor";

type Dialog = { kind: "create" } | { kind: "edit" | "copy" | "delete"; row: CatalogSummary };

export default function ItemListManager({ switchTab, notify }: ManagerProps) {
  const { entries, nextCursor, loading, error, refresh } = useDirectory(fetchCatalogs);
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const rows = entries.filter((row) => matches(row.name, query));

  function done(message: string) {
    setDialog(null);
    setQuery("");
    notify({ type: "success", message });
    refresh();
  }
  const close = () => setDialog(null);

  return (
    <section>
      <DirectoryHeader
        catalogs
        switchTab={switchTab}
        loading={loading}
        refresh={refresh}
        create={() => setDialog({ kind: "create" })}
      />
      <NameFilter query={query} onChange={setQuery} label="教材名で検索" />
      {error && <Problem retry={() => refresh()}>{error}</Problem>}
      {loading && !entries.length && <Loading>教材を読み込み中…</Loading>}
      {!loading && !error && !rows.length && (
        <div className="surface empty-state">
          <ItemArt item={{ name: "ノート", icon: "notes" }} size={78} />
          {entries.length ? (
            <p>表示中の一覧に一致する教材はありません。</p>
          ) : (
            <>
              <h2>最初の教材を作りましょう</h2>
              <p>基本セットを使うか、自由に品目を追加して始められます。</p>
              <Button onClick={() => setDialog({ kind: "create" })}>新しい教材</Button>
            </>
          )}
        </div>
      )}
      {!!rows.length && (
        <ul
          className="surface directory catalog-directory"
          aria-label="教材一覧"
          aria-busy={loading}
        >
          {rows.map((row) => (
            <li key={row.id} className="directory-row">
              <div className="listing-name">
                <ItemArt item={{ name: "バッグ", icon: "backpack" }} size={47} />
                <div>
                  <h2>{row.name}</h2>
                  <div className="row-info">
                    v{row.version} ・ {row.itemCount}品目{row.deleting && " ・ 削除中"}
                  </div>
                </div>
              </div>
              <div className="row-actions">
                {!row.deleting && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setDialog({ kind: "edit", row })}
                    >
                      <Pencil size={16} />
                      編集
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setDialog({ kind: "copy", row })}
                    >
                      <Copy size={16} />
                      複製
                    </Button>
                  </>
                )}
                <Button
                  size={row.deleting ? "sm" : "icon"}
                  variant="ghost"
                  className="row-delete"
                  title="削除"
                  onClick={() => setDialog({ kind: "delete", row })}
                  aria-label={row.name + (row.deleting ? "の削除を再試行" : "を削除")}
                >
                  <Trash2 size={18} />
                  {row.deleting && "削除を再試行"}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {nextCursor && (
        <div className="load-more">
          <Button variant="secondary" onClick={() => refresh(nextCursor)} disabled={loading}>
            {loading ? "読み込み中…" : "以前の教材をさらに表示"}
          </Button>
        </div>
      )}
      {dialog &&
        (dialog.kind === "delete" ? (
          <ActionDialog
            title="教材を削除しますか？"
            label="削除する"
            onClose={close}
            danger
            action={() => api("/catalogs/" + dialog.row.id, { method: "DELETE" })}
            onDone={() => done("教材を削除しました。")}
          >
            <h3 className="subject">{dialog.row.name}</h3>
            <p>
              この教材のすべての版を削除します。作成済みセッションの品目と集計は残ります。この操作は元に戻せません。
            </p>
          </ActionDialog>
        ) : (
          <CatalogEditor
            id={dialog.kind === "create" ? undefined : dialog.row.id}
            copy={dialog.kind === "copy"}
            onClose={close}
            onSaved={() => done("教材を保存しました。次に作るセッションから使えます。")}
          />
        ))}
    </section>
  );
}
