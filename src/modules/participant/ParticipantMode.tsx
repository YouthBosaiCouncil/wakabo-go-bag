"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Info, RefreshCw, UserRound, Search, UsersRound, X } from "lucide-react";
import { useDraftWarning } from "@/components/AppShell";
import {
  Button,
  Confirm,
  ItemDetails,
  Loading,
  Modal,
  Problem,
  Title,
  useHydrated,
} from "@/components/ui";
import { categories as standardCategories } from "@/domain/catalog";
import type { CatalogItem, Participation } from "@/domain/model";
import { MAX_SELECTION } from "@/domain/participation";
import { matchesItem } from "@/domain/search";
import ItemGrid from "./ItemGrid";
import Bag, { BagItems, FullBag } from "./Bag";
import { useBallot } from "./useBallot";
import "./participant.css";

function WorkPrompt({ focus = false }: { focus?: boolean }) {
  return (
    <div>
      <Title focus={focus}>
        何を
        <wbr />
        持って
        <wbr />
        いく？
      </Title>
      <p>
        <span>避難するときに必要なものを、</span>
        <span>
          <strong>1〜10個</strong>選んでみよう。
        </span>
      </p>
    </div>
  );
}

// The public prompt is safe to render before authentication. Only show
// the session name and its actual items once the join request succeeds.
export function OpeningWork({ onPractice }: { onPractice: () => void }) {
  const hydrated = useHydrated();
  return (
    <section className="work work-opening">
      <div className="work-heading">
        <WorkPrompt />
      </div>
      <div className="center-state">
        <Loading>公開ワークを確認中…</Loading>
        <Button variant="secondary" disabled={!hydrated} onClick={onPractice}>
          ひとりで練習する
        </Button>
        <small>練習では回答を送信しません。</small>
      </div>
    </section>
  );
}

export default function ParticipantMode({
  info,
  initial = [],
  practiceMessage,
  canRetry = true,
  onRejoin,
  onSubmitted,
  focus,
}: {
  info: Participation;
  initial?: string[];
  practiceMessage?: string;
  canRetry?: boolean;
  onRejoin: () => void;
  onSubmitted: (selected: string[]) => void;
  focus?: boolean;
}) {
  const [selected, setSelected] = useState(initial);
  const [category, setCategory] = useState("");
  const [searching, setSearching] = useState(false);
  const [fullName, setFullName] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [query, setQuery] = useState("");
  const [detail, setDetail] = useState<CatalogItem | null>(null);
  const [review, setReview] = useState(false);
  const [candidate, setCandidate] = useState<CatalogItem | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const catalogue = useRef<HTMLDivElement>(null);
  const reselect = useRef<HTMLButtonElement>(null);
  const hadItems = useRef(false);
  const practice = !!practiceMessage;
  const { ready, pending, busy, error, needsJoin, submit } = useBallot(info, practice, onSubmitted);
  const { session, team } = info;
  const items = session.catalog.items;
  const selection = pending?.selectedItemIds ?? selected;
  const packed = selection.map((id) => items.find((item) => item.id === id)!);
  const locked = !!pending || busy || !ready || needsJoin;
  useDraftWarning(ready && !pending && !needsJoin && selected.length > 0);
  const groups = new Set(items.map((item) => item.category || "その他"));
  const categories = [
    ...new Set([...standardCategories.filter((value) => groups.has(value)), ...groups]),
  ];
  const filtered = useMemo(
    () =>
      items.filter((item) => {
        if (category && (item.category || "その他") !== category) return false;
        return matchesItem(item, query);
      }),
    [category, query, items],
  );

  useEffect(() => {
    if (searching) searchRef.current?.focus();
  }, [searching]);

  useEffect(() => {
    if (selection.length) {
      hadItems.current = true;
      return;
    }
    if (!hadItems.current) return;
    if (review) {
      reselect.current?.focus();
      return;
    }
    hadItems.current = false;
    // The final remove/clear button has disappeared, or the opener of
    // the review dialog is now disabled. Stay near the current scroll position.
    if (document.activeElement === document.body) {
      const tiles = Array.from(
        catalogue.current!.querySelectorAll<HTMLButtonElement>(".tile-toggle"),
      );
      const visible = tiles.find((tile) => {
        const rect = tile.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= window.innerHeight;
      });
      (visible ?? tiles[0] ?? toggleRef.current)?.focus();
    }
  }, [review, selection.length]);

  function closeSearch() {
    setQuery("");
    setSearching(false);
    toggleRef.current?.focus();
  }
  function toggle(id: string) {
    if (locked) return;
    if (selected.includes(id)) {
      setSelected(selected.filter((value) => value !== id));
    } else if (selected.length < MAX_SELECTION) {
      setSelected([...selected, id]);
    } else {
      setCandidate(items.find((item) => item.id === id) ?? null);
    }
  }
  function changeWork() {
    if (selected.length && !pending) setLeaving(true);
    else onRejoin();
  }
  function clear() {
    setSelected([]);
  }

  return (
    <section className="work">
      <div className="work-heading">
        <WorkPrompt focus={focus ?? !!initial.length} />
        <div className="work-identity">
          {session.name.length > 22 ? (
            <button
              type="button"
              className="work-name"
              onClick={() => setFullName(true)}
              aria-label={"ワーク名を表示　" + session.name}
            >
              <UsersRound size={21} />
              <span>{session.name}</span>
              <Info size={17} />
            </button>
          ) : (
            <span>
              {practice ? <UserRound size={21} /> : <UsersRound size={21} />}
              {session.name}
            </span>
          )}
          {team && <strong>チーム {team.teamNumber}</strong>}
          {session.kind !== "public" && (
            <button type="button" className="change-work" onClick={changeWork} disabled={busy}>
              別のコードで参加
            </button>
          )}
          {practiceMessage && (
            <div className="practice-hint">
              <span>{practiceMessage}</span>
              {canRetry && (
                <button type="button" onClick={changeWork}>
                  <RefreshCw size={14} />
                  公開ワークを確認
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {fullName && (
        <Modal title="参加中のワーク" onClose={() => setFullName(false)}>
          <p>{session.name}</p>
          {team && <p>チーム {team.teamNumber}</p>}
        </Modal>
      )}
      {leaving && (
        <Confirm
          title="ワークを移動しますか？"
          label={practice ? "公開ワークを確認" : "コード入力に戻る"}
          onCancel={() => setLeaving(false)}
          onConfirm={onRejoin}
        >
          選んだ品目は引き継がれません。今のバッグのまま続けるときは、キャンセルを選んでください。
        </Confirm>
      )}
      {!review && error && <Problem retry={needsJoin ? onRejoin : undefined}>{error}</Problem>}
      {!review && pending && !needsJoin && (
        <div className="pending-banner">
          <Info size={20} />
          <p>送信結果が未確認の回答があります。同じ内容を再送しても二重に集計されません。</p>
          <Button onClick={() => setReview(true)} size="sm">
            再送を確認
          </Button>
        </div>
      )}
      <div className="work-layout">
        <div className="catalogue" ref={catalogue}>
          <div className="filter-line">
            <CategoryFilter categories={categories} category={category} setCategory={setCategory} />
            <Button
              ref={toggleRef}
              variant="secondary"
              size="icon"
              className="search-toggle"
              aria-expanded={searching}
              aria-label={searching ? "検索を閉じる" : "品目を検索"}
              onClick={() => (searching ? closeSearch() : setSearching(true))}
            >
              {searching ? <X size={21} /> : <Search size={21} />}
            </Button>
          </div>
          {searching && (
            <div className="search-row">
              <label className="search-box">
                <Search size={18} />
                <input
                  type="search"
                  ref={searchRef}
                  aria-label="品目を検索"
                  placeholder="品目名・よみかた・説明"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  maxLength={100}
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      closeSearch();
                    }
                  }}
                />
              </label>
              <output>{filtered.length} 品目</output>
            </div>
          )}
          {!filtered.length && (
            <div className="surface empty-state">
              <p>条件に合う品目がありません。</p>
              <Button
                variant="secondary"
                onClick={() => {
                  setCategory("");
                  setQuery("");
                  searchRef.current?.focus();
                }}
              >
                絞り込みを解除
              </Button>
            </div>
          )}
          <ItemGrid
            items={filtered}
            selection={selection}
            toggle={toggle}
            locked={locked}
            showDetail={setDetail}
            review={() => setReview(true)}
          />
        </div>

        <Bag
          items={packed}
          locked={locked}
          ready={ready && !busy && !needsJoin}
          remove={toggle}
          clear={clear}
          practice={practice}
          pending={!!pending}
          review={() => setReview(true)}
        />
      </div>

      {detail && (
        <ItemDetails
          item={detail}
          onClose={() => setDetail(null)}
          footer={
            <Button
              disabled={locked}
              onClick={() => {
                toggle(detail.id);
                setDetail(null);
              }}
            >
              {selection.includes(detail.id) ? "バッグから外す" : "バッグに入れる"}
            </Button>
          }
        />
      )}
      {candidate && (
        <FullBag
          item={candidate}
          packed={packed}
          toggle={toggle}
          close={() => setCandidate(null)}
        />
      )}

      {review && (
        <Modal
          title="中身を確認"
          busy={busy}
          onClose={() => setReview(false)}
          footer={
            <>
              <Button
                ref={reselect}
                variant="secondary"
                disabled={busy}
                onClick={() => setReview(false)}
              >
                選び直す
              </Button>
              {needsJoin ? (
                <Button onClick={onRejoin}>参加し直す</Button>
              ) : (
                <Button disabled={busy || !selection.length} onClick={() => void submit(selection)}>
                  {busy
                    ? "提出中…"
                    : practice
                      ? "リストを作る"
                      : pending
                        ? "同じ回答を再送する"
                        : "この内容で提出する"}
                </Button>
              )}
            </>
          }
        >
          <p className="review-context">
            {practice
              ? "練習用のリストを作ります。回答は送信されません。"
              : team
                ? "チーム " +
                  team.teamNumber +
                  " の回答として提出します。再提出すると前回の回答は置き換わります。"
                : "「" + session.name + "」に1件の回答として提出します。"}
          </p>
          <div className="review-count">
            選んだ品目{" "}
            <output>
              {selection.length} / {MAX_SELECTION}
            </output>
          </div>
          {packed.length ? (
            <BagItems items={packed} remove={toggle} disabled={locked} />
          ) : (
            <p>バッグは空です。品目を選び直してください。</p>
          )}
          {pending && !busy && !needsJoin && (
            <p className="retry-note">同じ回答を再送しても二重に集計されません。</p>
          )}
          {error && <Problem reveal>{error}</Problem>}
        </Modal>
      )}
    </section>
  );
}

function CategoryFilter({
  categories,
  category,
  setCategory,
}: {
  categories: string[];
  category: string;
  setCategory: (value: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  // Teacher-defined categories can be up to 60 characters each.
  // Use the platform picker when chips would push the items off screen.
  if (categories.length > 10 || categories.some((group) => group.length > 10)) {
    return (
      <select
        aria-label="カテゴリー"
        className="group-picker"
        value={category}
        onChange={(e) => setCategory(e.target.value)}
      >
        <option value="">すべてのカテゴリー</option>
        {categories.map((group) => (
          <option value={group} key={group}>
            {group}
          </option>
        ))}
      </select>
    );
  }
  return (
    <>
      <fieldset
        id="categories"
        className={"filter-options" + (expanded ? " expanded" : "")}
        aria-label="カテゴリー"
      >
        {["", ...categories].map((group) => (
          <button
            key={group}
            type="button"
            className="choice"
            aria-pressed={category === group}
            onClick={() => setCategory(group)}
          >
            {group || "すべて"}
          </button>
        ))}
      </fieldset>
      {categories.length > 2 && (
        <Button
          variant="secondary"
          size="icon"
          className={"more-groups" + (categories.length > 5 ? " extra" : "")}
          aria-expanded={expanded}
          aria-controls="categories"
          aria-label={expanded ? "カテゴリーを折りたたむ" : "すべてのカテゴリーを表示"}
          onClick={() => setExpanded(!expanded)}
        >
          <ChevronDown size={21} />
        </Button>
      )}
    </>
  );
}
