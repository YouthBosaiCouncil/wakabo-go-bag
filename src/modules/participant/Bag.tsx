import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Trash2, X } from "lucide-react";
import { Button, Confirm, ItemArt, Modal } from "@/components/ui";
import type { CatalogItem } from "@/domain/model";
import { MAX_SELECTION } from "@/domain/participation";

export function BagItems({
  items,
  remove,
  disabled,
  sidebar = false,
}: {
  items: CatalogItem[];
  remove: (id: string) => void;
  disabled: boolean;
  sidebar?: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const previous = useRef(items.length);
  useEffect(() => {
    if (sidebar && list.current && previous.current < items.length)
      list.current.scrollTop = list.current.scrollHeight;
    previous.current = items.length;
  }, [sidebar, items.length]);
  useEffect(() => {
    if (!sidebar || !disabled) return;
    const viewport = list.current!;
    // While all remove buttons are disabled the list may need its own
    // keyboard scroll target. Re-evaluate on resize and font changes.
    const observer = new ResizeObserver(() => {
      if (viewport.scrollHeight > viewport.clientHeight) viewport.tabIndex = 0;
      else viewport.removeAttribute("tabindex");
    });
    observer.observe(viewport);
    for (const row of viewport.children) observer.observe(row);
    return () => {
      observer.disconnect();
      viewport.removeAttribute("tabindex");
    };
  }, [sidebar, disabled, items.length]);
  return (
    <ul className="bag-items" ref={list} aria-label="選んだ品目">
      {items.map((item, index) => (
        <li key={item.id}>
          <ItemArt item={item} size={40} />
          <span>{item.name}</span>
          <Button
            size="icon"
            variant="ghost"
            onClick={(event) => {
              if (event.detail === 0 && list.current) {
                // Keep keyboard focus in the list when this button disappears.
                const rows = list.current.children;
                const adjacent = rows[index + 1] ?? rows[index - 1];
                adjacent?.querySelector("button")?.focus();
              }
              remove(item.id);
            }}
            disabled={disabled}
            aria-label={item.name + "を外す"}
          >
            <X size={17} />
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function FullBag({
  item,
  packed,
  toggle,
  close,
}: {
  item: CatalogItem;
  packed: CatalogItem[];
  toggle: (id: string) => void;
  close: () => void;
}) {
  const full = packed.length >= MAX_SELECTION;
  const add = useRef<HTMLButtonElement>(null);
  const candidate = useRef<HTMLDivElement>(null);
  const description = useId();
  useEffect(() => {
    // The remove button that had keyboard focus has just left the list.
    if (!full) {
      candidate.current?.scrollIntoView({ block: "nearest" });
      add.current?.focus({ preventScroll: true });
    }
  }, [full]);
  return (
    <Modal
      title="バッグは10個までです"
      onClose={close}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            選択に戻る
          </Button>
          <Button
            ref={add}
            aria-describedby={description}
            disabled={full}
            onClick={() => {
              toggle(item.id);
              close();
            }}
          >
            この品目を入れる
          </Button>
        </>
      }
    >
      <div className="candidate" ref={candidate}>
        <ItemArt item={item} size={60} />
        <div id={description}>
          <strong>{item.name}</strong>
          <p>
            {full
              ? "入れるには、バッグから1つ外してください。"
              : "空きができました。この品目を入れられます。"}
          </p>
        </div>
      </div>
      <div className="review-count">
        選んだ品目{" "}
        <output>
          {packed.length} / {MAX_SELECTION}
        </output>
      </div>
      <BagItems items={packed} remove={toggle} disabled={false} />
    </Modal>
  );
}

export default function Bag({
  items,
  remove,
  clear,
  locked,
  ready,
  pending,
  review,
  practice,
}: {
  items: CatalogItem[];
  remove: (id: string) => void;
  clear: () => void;
  locked: boolean;
  ready: boolean;
  pending: boolean;
  review: () => void;
  practice: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  const count = items.length;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const bag = panel.current!;
    let sidebar = false;
    // While the page heading scrolls away, use the newly available height
    // for the item list. Keep the review button visible at the top as well.
    let previous = 0;
    function measure() {
      if (!sidebar) return;
      const top = Math.max(16, Math.ceil(bag.getBoundingClientRect().top));
      if (top === previous) return;
      bag.style.setProperty("--bag-top", top + "px");
      previous = top;
    }
    function resize() {
      sidebar = getComputedStyle(bag).position === "sticky";
      measure();
    }
    const observer = new ResizeObserver(resize);
    const heading = document.querySelector(".work-heading");
    if (heading) observer.observe(heading);
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", measure, { passive: true });
    resize();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", measure);
    };
  }, []);
  return (
    <aside ref={panel} className="surface bag" aria-labelledby="bag-heading">
      <div className="bag-picture" aria-hidden="true" />
      <div className="bag-content">
        <div className="bag-meter">
          <div className="line-between">
            <h2 id="bag-heading">マイバッグ</h2>
            <span className="bag-count" aria-hidden="true">
              <b key={count}>{count}</b> / {MAX_SELECTION}
            </span>
            <output className="sr-only" aria-live="polite" aria-atomic="true">
              選択中 {count} / {MAX_SELECTION} 個
            </output>
          </div>
          <div className="segments" aria-hidden="true">
            {Array.from({ length: MAX_SELECTION }, (_, i) => (
              <span className={i < count ? "filled" : ""} key={i} />
            ))}
          </div>
        </div>
        <div className="bag-list">
          {count === 0 ? (
            <div className="bag-empty">
              <strong>バッグは空です</strong>
              <p>
                気になる品目を選んで
                <br />
                バッグに入れてみよう。
              </p>
            </div>
          ) : (
            <>
              <BagItems items={items} remove={remove} disabled={locked} sidebar />
              <Button
                variant="ghost"
                size="sm"
                className="clear-bag"
                onClick={() => setConfirm(true)}
                disabled={locked}
              >
                <Trash2 size={15} />
                すべて外す
              </Button>
            </>
          )}
        </div>
        <Button
          size="lg"
          className="review-btn"
          aria-keyshortcuts="Control+Enter Meta+Enter"
          disabled={!count || !ready}
          onClick={review}
        >
          {pending ? (
            "再送を確認"
          ) : (
            <>
              <span className="wide-label">中身を確認する</span>
              <span className="compact-label">中身を確認</span>
            </>
          )}
          <ArrowRight size={21} />
        </Button>
        {practice && <p className="bag-practice">確認後に持ち物リストを印刷できます</p>}
      </div>
      {confirm && (
        <Confirm
          title="すべて外しますか？"
          label="すべて外す"
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            clear();
            setConfirm(false);
          }}
          danger
        >
          バッグの中の{count}品目をすべて外します。
        </Confirm>
      )}
    </aside>
  );
}
