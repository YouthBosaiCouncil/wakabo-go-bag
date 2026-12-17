"use client";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  RefreshCw,
  UsersRound,
} from "lucide-react";
import { api, ApiError, messageFor } from "@/lib/api";
import { csvFilename, makeCsv } from "@/domain/csv";
import type { Participation, ResultView } from "@/domain/model";
import { Button, ItemArt, ItemDetails, Loading, Problem, Title } from "@/components/ui";

const timeFormat = new Intl.DateTimeFormat("ja-JP", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function useResults(id: string, participant: boolean) {
  const [view, setView] = useState<ResultView | null>(null);
  const [error, setError] = useState("");
  const [fetchedAt, setFetchedAt] = useState("");
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loading = false;
    async function load() {
      if (document.hidden || loading || controller.signal.aborted) return;
      clearTimeout(timer);
      loading = true;
      setBusy(true);
      let repeat = true;
      try {
        const data = await api<ResultView>("/results/" + id, {
          participant,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setView(data);
          setFetchedAt(timeFormat.format(new Date()));
          setError("");
        }
      } catch (e) {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
          setView(null);
          repeat = false;
        }
        setError(messageFor(e));
      } finally {
        loading = false;
        if (!controller.signal.aborted) {
          setBusy(false);
          if (repeat) timer = setTimeout(() => void load(), 30_000);
        }
      }
    }
    const visible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", visible);
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [id, participant, attempt]);
  return { view, error, busy, fetchedAt, refresh: () => setAttempt((v) => v + 1) };
}

export default function ResultsDashboard({
  sessionId,
  participant,
  selected = [],
  onBack,
  onRejoin,
}: {
  sessionId: string;
  participant?: Participation;
  selected?: string[];
  onBack: () => void;
  onRejoin?: () => void;
}) {
  const { view, error, busy, fetchedAt, refresh } = useResults(sessionId, !!participant);
  const [mineOnly, setMineOnly] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const rows =
    view?.session.catalog.items
      .map((item) => ({ ...item, count: view.aggregate.counts[item.id] ?? 0 }))
      .sort((a, b) => b.count - a.count) ?? [];
  // Filtering is a reading aid. Rates and CSV always describe the complete session.
  const visibleRows = mineOnly ? rows.filter((row) => selected.includes(row.id)) : rows;
  const detail = rows.find((row) => row.id === detailId);
  const total = view?.aggregate.submittedCount ?? 0;
  const rate = (count: number) => (total ? ((count / total) * 100).toFixed(1) : "0.0");
  const closed = view?.session.status === "closed";
  const unit = view?.session.kind === "lesson" ? "組" : "件";

  function download() {
    if (!view) return;
    const csv = makeCsv([
      ["アイテム名", "カテゴリー", "選択数", "選択率(%)"],
      ...rows.map((row) => [row.name, row.category, row.count, rate(row.count)]),
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = csvFilename(view.session.name);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="results">
      <div className="title-row">
        <div>
          <Title focus>{participant ? "みんなのバッグ" : "集計結果"}</Title>
          <div className="result-context">
            {participant && (
              <output className="success-label">
                <CheckCircle2 size={17} />
                回答を提出しました
              </output>
            )}
            <span>{view?.session.name ?? participant?.session.name}</span>
            {closed && <span>受付終了</span>}
          </div>
        </div>
        {participant ? (
          <div className="actions">
            {participant.session.kind !== "public" && (
              <Button variant="secondary" onClick={onRejoin}>
                別のコードで参加
              </Button>
            )}
            {participant.session.kind === "public" && (closed || (!view && error)) && (
              <Button variant="secondary" onClick={onRejoin}>
                公開ワークに戻る
              </Button>
            )}
            {!closed && (view || !error) && (
              <Button onClick={onBack} size="lg">
                {participant.team ? "チームの回答を見直す" : "次の人が回答する"}
                <ArrowRight size={20} />
              </Button>
            )}
          </div>
        ) : (
          <Button variant="secondary" onClick={onBack}>
            <ArrowLeft size={18} />
            一覧に戻る
          </Button>
        )}
      </div>
      {error && (
        <Problem retry={refresh}>
          {error}
          {view && " 最後に取得した集計を表示しています。"}
        </Problem>
      )}
      {!view && !error && <Loading>集計を読み込み中…</Loading>}
      {view && (
        <div className="surface results-panel">
          <div className="results-tools">
            <div className="total-count">
              <UsersRound size={20} />
              {view.session.kind === "lesson" ? "提出チーム数" : "回答数"} <strong>{total}</strong>
              {unit}
            </div>
            <div className="actions">
              <Button variant="secondary" size="sm" disabled={busy} onClick={refresh}>
                <RefreshCw size={16} className={busy ? "spinner" : ""} />
                更新
              </Button>
              <Button variant="secondary" size="sm" onClick={download}>
                <Download size={16} />
                CSV出力
              </Button>
            </div>
            {participant && (
              <Button
                className="legend"
                variant="secondary"
                size="sm"
                aria-pressed={mineOnly}
                onClick={() => setMineOnly(!mineOnly)}
              >
                <Check size={18} className="checkmark" />
                {participant.team ? "今回選んだ品目" : "自分が選んだ品目"}だけ表示
              </Button>
            )}
          </div>
          <div className="results-meta">
            <span>30秒ごとに更新 · 最終取得 {fetchedAt}</span>
            {view.session.kind !== "lesson" && <span>同じ端末からの複数回答を含みます。</span>}
            {mineOnly && (
              <output>
                {visibleRows.length}品目を表示中。CSVには全{rows.length}品目を含みます。
              </output>
            )}
          </div>
          {!total && (
            <p className="empty-state">
              まだ回答がありません。提出されると、この画面に反映されます。
            </p>
          )}
          <table className="rankings">
            <caption className="sr-only">品目ごとの選択数と選択率（選択数の多い順）</caption>
            <thead>
              <tr>
                <th scope="col">品目</th>
                <th scope="col">選択数</th>
                <th scope="col">選択率</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => {
                const marked = selected.includes(row.id);
                const name = (
                  <>
                    <ItemArt item={row} size={42} />
                    <span>{row.name}</span>
                  </>
                );
                return (
                  <tr key={row.id} className={marked ? "mine" : undefined}>
                    <th scope="row">
                      <div className="rank-name">
                        {row.description ? (
                          <button
                            type="button"
                            className="rank-detail"
                            aria-label={row.name + "の説明"}
                            title="品目の説明を読む"
                            onClick={() => setDetailId(row.id)}
                          >
                            {name}
                          </button>
                        ) : (
                          name
                        )}
                        {marked && (
                          <>
                            <Check size={17} className="checkmark" />
                            <span className="sr-only">選択済み</span>
                          </>
                        )}
                      </div>
                    </th>
                    <td>{row.count}</td>
                    <td>
                      <div className="rate">
                        <span aria-hidden="true">{rate(row.count)}%</span>
                        <progress
                          aria-label={row.name + "の選択率"}
                          aria-valuetext={rate(row.count) + "%"}
                          max={total || 1}
                          value={row.count}
                        >
                          {rate(row.count)}%
                        </progress>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {detail && (
        <ItemDetails
          item={detail}
          onClose={() => setDetailId(null)}
          footer={
            <Button variant="secondary" onClick={() => setDetailId(null)}>
              集計に戻る
            </Button>
          }
        >
          <p className="detail-rate">
            みんなの選択率　{rate(detail.count)}%（{total}
            {unit}中{detail.count}
            {unit}）
          </p>
        </ItemDetails>
      )}
    </section>
  );
}
