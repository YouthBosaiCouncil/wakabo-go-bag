import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Search, Trash2, Undo2, X } from "lucide-react";
import { Button, Confirm, ItemArt, Loading, Modal, Problem } from "@/components/ui";
import {
  catalogInputSchema,
  MAX_BODY_BYTES,
  MAX_ITEMS,
  type Catalog,
  type CatalogItem,
} from "@/domain/model";
import { basicItems } from "@/domain/catalog";
import { matchesItem } from "@/domain/search";
import { api, ApiError, messageFor } from "@/lib/api";
import ItemForm from "./ItemForm";

type Props = { id?: string; copy: boolean; onClose: () => void; onSaved: () => void };

export default function CatalogEditor(props: Props) {
  const { id, copy, onClose } = props;
  const [source, setSource] = useState<Catalog>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    const { signal } = controller;
    api<Catalog>("/catalogs/" + id, { signal })
      .then((value) => {
        if (!signal.aborted) setSource(value);
      })
      .catch((e) => {
        if (!signal.aborted) setError(messageFor(e));
      });
    return () => controller.abort();
  }, [id]);

  if (id && !source)
    return (
      <Modal title={copy ? "教材を複製" : "教材を編集"} onClose={onClose}>
        {error ? <Problem>{error}</Problem> : <Loading>教材を読み込み中…</Loading>}
      </Modal>
    );
  return <Draft {...props} source={source} />;
}

function Draft({ source, copy, onClose, onSaved }: Props & { source?: Catalog }) {
  const [original, setOriginal] = useState(copy ? undefined : source);
  const [name, setName] = useState(
    copy && source
      ? source.name.slice(0, 95).replace(/\p{Cs}$/u, "") + "（コピー）"
      : (source?.name ?? ""),
  );
  const [items, setItems] = useState<CatalogItem[]>(source?.items ?? []);
  const [editor, setEditor] = useState<CatalogItem | "add" | null>(null);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const destination = useRef<number | null>(null);
  const filtering = !!query.trim();
  const visible = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => matchesItem(item, query));
  const [removed, setRemoved] = useState<{ item: CatalogItem; index: number } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);

  const dirty =
    name !== (source?.name ?? "") || (source ? source.items !== items : items.length > 0);
  useEffect(() => {
    if (!dirty && !editor) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, editor]);

  // A new position may be far away or hidden by the old search. Focus the
  // edited item once the complete list is back, including for keyboard users.
  useEffect(() => {
    if (destination.current === null) return;
    const row = list.current?.children[destination.current];
    destination.current = null;
    row?.querySelector("button")?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  }, [items]);

  function clearSearch() {
    setQuery("");
    search.current?.focus();
  }

  function addBasics() {
    if (!name.trim()) setName("基本セット");
    setItems(basicItems);
    setRemoved(null);
  }

  function update(item: CatalogItem, index: number) {
    const next = items.filter((old) => old.id !== item.id);
    next.splice(index, 0, item);
    destination.current = index;
    setQuery("");
    setItems(next);
    setRemoved(null);
    setEditor(null);
    setError("");
  }

  function move(index: number, to: number) {
    const next = [...items];
    const [item] = next.splice(index, 1);
    next.splice(to, 0, item);
    setItems(next);
  }

  function undo() {
    if (!removed) return;
    const next = [...items];
    next.splice(removed.index, 0, removed.item);
    setItems(next);
    setRemoved(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !items.length) return;
    const body = catalogInputSchema.safeParse({ name, items, version: original?.version });
    if (!body.success) {
      setError("教材名と各品目の入力内容を確認してください。");
      return;
    }
    if (new TextEncoder().encode(JSON.stringify(body.data)).length > MAX_BODY_BYTES) {
      setError("教材が64 KBを超えています。説明を短くするか、品目を減らしてください。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api(original ? "/catalogs/" + original.id : "/catalogs", {
        method: original ? "PUT" : "POST",
        body: body.data,
      });
      onSaved();
    } catch (e) {
      setConflict(!!original && e instanceof ApiError && [404, 409].includes(e.status));
      setError(messageFor(e));
      setSaving(false);
    }
  }

  return (
    <Modal
      title={original ? "教材を編集 ・ v" + original.version : copy ? "教材を複製" : "新しい教材"}
      busy={saving}
      wide
      onClose={() => (dirty ? setConfirm(true) : onClose())}
      footer={
        <>
          {error && <Problem>{error}</Problem>}
          {removed && (
            <div className="undo-line">
              <span>{removed.item.name}を削除しました</span>
              <Button size="sm" variant="ghost" onClick={undo} disabled={saving}>
                <Undo2 size={16} />
                元に戻す
              </Button>
            </div>
          )}
          {conflict ? (
            <Button
              variant="secondary"
              onClick={() => {
                setOriginal(undefined);
                setConflict(false);
                setError("");
              }}
            >
              新しい教材に切り替える
            </Button>
          ) : (
            <Button
              variant="secondary"
              onClick={() => setEditor("add")}
              disabled={saving || items.length >= MAX_ITEMS}
            >
              <Plus size={16} />
              品目を追加
            </Button>
          )}
          <Button
            type="submit"
            form="catalog-form"
            disabled={saving || !items.length || conflict || (!!original && !dirty)}
          >
            {saving ? "保存中…" : "教材を保存"}
          </Button>
        </>
      }
    >
      <form className="form-stack" id="catalog-form" onSubmit={save}>
        <div className="field">
          <label htmlFor="catalog-name">教材名</label>
          <input
            id="catalog-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            readOnly={saving}
            required
            maxLength={100}
            placeholder="例　夏の防災体験"
          />
          {original && (
            <small>保存すると新しい版ができます。作成済みのセッションの内容は変わりません。</small>
          )}
        </div>
        <div>
          <div className="line-between editor-heading">
            <h3>品目</h3>
            {(items.length >= 8 || query) && (
              <div className="search-box">
                <Search size={18} />
                <input
                  ref={search}
                  type="search"
                  aria-label="教材内の品目を検索"
                  placeholder="品目を検索"
                  maxLength={100}
                  value={query}
                  readOnly={saving}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    // Enter in the filter must never save the entire catalog.
                    if (event.key === "Enter") event.preventDefault();
                    if (event.key === "Escape" && query) {
                      event.preventDefault();
                      clearSearch();
                    }
                  }}
                />
                {query && (
                  <Button
                    className="clear-query"
                    size="icon"
                    variant="ghost"
                    aria-label="品目の検索をクリア"
                    onClick={clearSearch}
                  >
                    <X size={18} />
                  </Button>
                )}
              </div>
            )}
            <output>
              {filtering
                ? items.length + "品目中 " + visible.length + "件"
                : items.length + " / " + MAX_ITEMS + " 品目"}
            </output>
          </div>
          {filtering && items.length > 0 && (
            <p className="editor-hint">
              {visible.length
                ? "表示順は品目の編集画面で変更できます。"
                : "見つかりません。検索する言葉を変えてみてください。"}
            </p>
          )}
          {!items.length && (
            <div className="empty-state">
              <ItemArt item={{ name: "バッグ", icon: "backpack" }} size={72} />
              <p>品目を1つ以上追加するか、基本セットから始めてください。</p>
              <Button variant="secondary" onClick={addBasics}>
                基本セットを使う（40品目）
              </Button>
            </div>
          )}
          <ol className="editor-items" ref={list}>
            {visible.map(({ item, index }) => (
              <li key={item.id} value={index + 1}>
                <button
                  type="button"
                  className="item-edit"
                  disabled={saving}
                  onClick={() => setEditor(item)}
                >
                  <ItemArt item={item} size={46} />
                  <span>
                    {item.name}
                    <small>
                      {index + 1}番目・{item.category || "その他"}
                    </small>
                    <span className="sr-only">を編集</span>
                  </span>
                  <Pencil size={16} />
                </button>
                {!filtering && (
                  <>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => move(index, index - 1)}
                      aria-label={item.name + "を上へ"}
                      disabled={saving || index === 0}
                    >
                      <ArrowUp size={18} />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => move(index, index + 1)}
                      aria-label={item.name + "を下へ"}
                      disabled={saving || index === items.length - 1}
                    >
                      <ArrowDown size={18} />
                    </Button>
                  </>
                )}
                <Button
                  size="icon"
                  variant="ghost"
                  className="row-delete"
                  aria-label={item.name + "を削除"}
                  onClick={() => {
                    if (items.length === 1) setQuery("");
                    setRemoved({ item, index });
                    setItems(items.filter((entry) => entry.id !== item.id));
                  }}
                  disabled={saving}
                >
                  <Trash2 size={17} />
                </Button>
              </li>
            ))}
          </ol>
        </div>
      </form>
      {editor && (
        <ItemForm
          original={editor === "add" ? undefined : editor}
          items={items}
          onSave={update}
          onClose={() => setEditor(null)}
        />
      )}
      {confirm && (
        <Confirm
          title="変更を破棄しますか？"
          label="破棄して閉じる"
          danger
          onCancel={() => setConfirm(false)}
          onConfirm={onClose}
        >
          保存していない変更が失われます。
        </Confirm>
      )}
    </Modal>
  );
}
