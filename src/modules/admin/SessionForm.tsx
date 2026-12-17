import { useState, type FormEvent } from "react";
import { CircleCheck, Globe2, GraduationCap, UsersRound } from "lucide-react";
import { Button, Loading, Modal, Problem } from "@/components/ui";
import { basicItems } from "@/domain/catalog";
import { sessionInputSchema, type SessionKind } from "@/domain/model";
import { api, ApiError, messageFor } from "@/lib/api";
import { fetchCatalogs, useDirectory } from "./Directory";

const choices = [
  {
    kind: "public",
    name: "公開",
    icon: Globe2,
    text: "トップページで誰でも参加。共用端末から一人ずつ回答できます。",
  },
  {
    kind: "workshop",
    name: "コード式",
    icon: UsersRound,
    text: "1つの参加コードを全員で使います。一人ずつ回答を追加します。",
  },
  {
    kind: "lesson",
    name: "授業",
    icon: GraduationCap,
    text: "チーム別のコードで参加。各チームの最後の回答だけを集計します。",
  },
] as const;

export default function SessionForm({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { entries, nextCursor, error: loadError, loading, refresh } = useDirectory(fetchCatalogs);
  const catalogs = entries.filter((entry) => !entry.deleting);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<SessionKind>("public");
  const [teams, setTeams] = useState("2");
  const [catalogId, setCatalogId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const catalog =
    catalogId === null ? catalogs[0] : catalogs.find((entry) => entry.id === catalogId);

  async function seed() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { id } = await api<{ id: string }>("/catalogs", {
        method: "POST",
        body: { name: "基本セット", items: basicItems },
      });
      setCatalogId(id);
      refresh();
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !catalog || loading || loadError) return;
    const data = sessionInputSchema.safeParse({
      name,
      kind,
      teamCount: kind === "lesson" ? Number(teams) : 1,
      itemListId: catalog.id,
      catalogVersion: catalog.version,
    });
    if (!data.success) {
      setError("セッション名とチーム数を確認してください。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/sessions", { method: "POST", body: data.data });
      onDone("セッションを作成しました。準備ができたら受付を開始してください。");
    } catch (e) {
      if (e instanceof ApiError && [404, 409].includes(e.status)) {
        // Preserve the draft but never silently substitute a new revision.
        setCatalogId("");
        refresh();
        setError("教材の状態が変わりました。使う教材と版をもう一度選んでください。");
      } else {
        setError(messageFor(e));
      }
      setBusy(false);
    }
  }

  return (
    <Modal
      title="新しいセッション"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            キャンセル
          </Button>
          <Button
            type="submit"
            form="session-form"
            disabled={busy || !catalog || loading || !!loadError}
          >
            <CircleCheck size={18} />
            {busy ? "作成中…" : "作成する"}
          </Button>
        </>
      }
    >
      <form className="form-stack" id="session-form" onSubmit={save}>
        <div className="field">
          <label htmlFor="session-name">セッション名</label>
          <input
            id="session-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            readOnly={busy}
            required
            maxLength={100}
            placeholder="例　1年A組 防災授業"
          />
        </div>
        <fieldset className="field">
          <legend>参加方法</legend>
          <div className="kind-choices">
            {choices.map(({ kind: value, name, icon: Icon }) => (
              <button
                type="button"
                className="choice"
                key={value}
                aria-pressed={kind === value}
                disabled={busy}
                onClick={() => setKind(value)}
              >
                <Icon size={20} />
                {name}
              </button>
            ))}
          </div>
          <small>{choices.find((choice) => choice.kind === kind)?.text}</small>
        </fieldset>
        {kind === "lesson" && (
          <div className="field">
            <label htmlFor="team-count">チーム数（1〜50）</label>
            <input
              type="number"
              inputMode="numeric"
              id="team-count"
              min="1"
              max="50"
              required
              value={teams}
              readOnly={busy}
              onChange={(e) => setTeams(e.target.value)}
            />
          </div>
        )}
        <div className="field">
          {catalogs.length ? (
            <>
              <label htmlFor="session-catalog">使用する教材</label>
              <select
                id="session-catalog"
                required
                value={catalog?.id ?? ""}
                disabled={busy || loading || !!loadError}
                onChange={(e) => {
                  setCatalogId(e.target.value);
                  setError("");
                }}
              >
                {!catalog && (
                  <option value="" disabled>
                    教材を選んでください
                  </option>
                )}
                {catalogs.map(({ id, name, version, itemCount }) => (
                  <option value={id} key={id}>
                    {name} v{version}（{itemCount}品目）
                  </option>
                ))}
              </select>
              <small>
                作成時点の教材を使います。あとから教材を編集しても、このセッションには反映されません。
              </small>
            </>
          ) : loading ? (
            <Loading>教材を読み込み中…</Loading>
          ) : (
            !loadError &&
            !nextCursor && (
              <>
                <p>まずはイラストと説明がついた40品目の教材を用意しましょう。</p>
                <Button variant="secondary" onClick={seed} disabled={busy}>
                  基本セットを作成
                </Button>
              </>
            )
          )}
          {nextCursor && (
            <Button
              size="sm"
              variant="secondary"
              disabled={loading || busy}
              onClick={() => refresh(nextCursor)}
            >
              以前の教材をさらに表示
            </Button>
          )}
          {loadError && <Problem retry={() => refresh()}>{loadError}</Problem>}
        </div>
        {error && <Problem reveal>{error}</Problem>}
      </form>
    </Modal>
  );
}
