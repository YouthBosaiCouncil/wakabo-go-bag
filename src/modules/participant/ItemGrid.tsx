import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, CircleHelp, Plus } from "lucide-react";
import { ItemArt, useHydrated } from "@/components/ui";
import type { CatalogItem } from "@/domain/model";

export default function ItemGrid({
  items,
  selection,
  toggle,
  locked,
  showDetail,
  review,
}: {
  items: CatalogItem[];
  selection: string[];
  toggle: (id: string) => void;
  locked: boolean;
  showDetail: (item: CatalogItem) => void;
  review: () => void;
}) {
  const grid = useRef<HTMLFieldSetElement>(null);
  const hydrated = useHydrated();
  const loadAll = hydrated && typeof IntersectionObserver === "undefined";
  const [nearby, setNearby] = useState(() => new Set<string>());

  useEffect(() => {
    // On a classroom connection native lazy loading alone can fetch all
    // forty illustrations at once. Share one observer across the grid.
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const keys: string[] = [];
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          keys.push((entry.target as HTMLElement).dataset.item!);
        }
        if (keys.length)
          setNearby((previous) => {
            if (keys.every((key) => previous.has(key))) return previous;
            return new Set([...previous, ...keys]);
          });
      },
      { rootMargin: "240px 0px" },
    );
    grid.current?.querySelectorAll("[data-item]").forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [items]);

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!grid.current || event.altKey || event.shiftKey || event.nativeEvent.isComposing) return;
    if (event.ctrlKey || event.metaKey) {
      if (event.key === "Enter" && selection.length) {
        event.preventDefault();
        review();
      }
      return;
    }
    // Fieldsets can expose the authored grid repeat() rather than resolved
    // tracks. Use actual row positions, including at zoomed viewport sizes.
    const rowSize = () => {
      const tiles = Array.from(grid.current!.children);
      const top = tiles[0].getBoundingClientRect().top;
      const next = tiles.findIndex((tile) => tile.getBoundingClientRect().top > top + 1);
      return next > 0 ? next : tiles.length;
    };
    let target;
    switch (event.key) {
      case "ArrowLeft":
        target = index - 1;
        break;
      case "ArrowRight":
        target = index + 1;
        break;
      case "ArrowUp":
        target = index - rowSize();
        break;
      case "ArrowDown":
        target = index + rowSize();
        break;
      case "Home":
        target = 0;
        break;
      case "End":
        target = items.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    grid.current.querySelectorAll<HTMLButtonElement>(".tile-toggle")[target]?.focus();
  }

  return (
    <>
      <p id="item-shortcuts" className="sr-only">
        矢印キーで品目を移動、スペースで選択、コントロールキーとエンターで中身を確認できます。
      </p>
      <fieldset
        aria-label="持ち出す品目"
        aria-describedby="item-shortcuts"
        className="item-grid"
        ref={grid}
      >
        {items.map((item, index) => {
          const chosen = selection.includes(item.id);
          return (
            <div className="tile" key={item.id} data-item={item.id}>
              <button
                type="button"
                className="tile-toggle"
                aria-pressed={chosen}
                onKeyDown={(e) => move(e, index)}
                disabled={locked}
                onClick={() => toggle(item.id)}
              >
                <span className="tick" aria-hidden="true">
                  {chosen ? <Check size={17} strokeWidth={3} /> : <Plus size={17} />}
                </span>
                {index < 8 || loadAll || nearby.has(item.id) ? (
                  <ItemArt item={item} size={104} eager={index < 8} />
                ) : (
                  <span aria-hidden="true" className="item-art" />
                )}
                <span className="tile-label">{item.name}</span>
              </button>
              {item.description && (
                <button
                  type="button"
                  className="tile-info"
                  onClick={() => showDetail(item)}
                  aria-label={item.name + "の説明"}
                  title="品目の説明"
                >
                  <CircleHelp size={17} />
                </button>
              )}
            </div>
          );
        })}
      </fieldset>
    </>
  );
}
