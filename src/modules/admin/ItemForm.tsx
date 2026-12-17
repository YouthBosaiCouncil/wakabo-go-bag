import { useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import { Button, Confirm, ItemArt, Modal, Problem } from "@/components/ui";
import { categories, illustrations } from "@/domain/catalog";
import { itemSchema, type CatalogItem } from "@/domain/model";
import { iconMap } from "@/lib/icons";

const lineLabels: Record<keyof typeof iconMap, string> = {
  apple: "りんご",
  coffee: "コーヒー",
  sandwich: "サンドイッチ",
  milk: "牛乳",
  cookie: "クッキー",
  heart: "ハート",
  pill: "薬",
  bandage: "ばんそうこう",
  thermometer: "体温計",
  stethoscope: "聴診器",
  shirt: "シャツ",
  glasses: "眼鏡",
  watch: "腕時計",
  backpack: "バッグ",
  umbrella: "傘",
  smartphone: "スマートフォン",
  radio: "ラジオ",
  flashlight: "懐中電灯",
  battery: "バッテリー",
  camera: "カメラ",
  book: "本",
  pen: "ペン",
  document: "書類",
  card: "カード",
  key: "鍵",
  water: "水滴",
  soap: "稲妻",
  scissors: "はさみ",
  mirror: "鏡",
  brush: "ブラシ",
  wrench: "レンチ",
  hammer: "ハンマー",
  knife: "食器",
  rope: "ケーブル",
  shield: "盾",
  home: "家",
  car: "車",
  map: "地図",
  compass: "方位磁針",
  star: "星",
  package: "箱",
};

export default function ItemForm({
  original,
  items,
  onSave,
  onClose,
}: {
  original?: CatalogItem;
  items: CatalogItem[];
  onSave: (item: CatalogItem, index: number) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(original?.name ?? "");
  const [group, setGroup] = useState(original?.category ?? "");
  const [icon, setIcon] = useState(original?.icon || "package");
  const [description, setDescription] = useState(original?.description ?? "");
  const [error, setError] = useState("");
  const count = original ? items.length : items.length + 1;
  const start = original ? items.findIndex((item) => item.id === original.id) + 1 : count;
  const [position, setPosition] = useState(String(start));
  const [confirm, setConfirm] = useState(false);
  const dirty =
    name !== (original?.name ?? "") ||
    group !== (original?.category ?? "") ||
    icon !== (original?.icon || "package") ||
    description !== (original?.description ?? "") ||
    position !== String(start);
  const [lines, setLines] = useState(icon.startsWith("line-"));
  const groups = new Set([...categories, ...items.map((item) => item.category).filter(Boolean)]);
  const duplicate = items.some((item) => item.id !== original?.id && item.name === name.trim());
  const options = lines
    ? Object.entries(lineLabels).map(([key, label]) => ["line-" + key, label])
    : illustrations.map(([key, label]) => ["art-" + key, label]);

  function requestClose() {
    if (dirty) setConfirm(true);
    else onClose();
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (duplicate) return;
    const result = itemSchema.safeParse({
      id: original?.id ?? crypto.randomUUID(),
      name,
      icon,
      category: group.trim() || "その他",
      description: description.trim(),
    });
    if (!result.success) {
      setError("入力内容を確認してください。空の品目名や特殊な制御文字は使えません。");
      return;
    }
    const order = Number(position);
    if (!Number.isInteger(order) || order < 1 || order > count) {
      setError("表示順は1から" + count + "までの番号で入力してください。");
      return;
    }
    onSave(result.data, order - 1);
  }

  return (
    <Modal
      title={original ? "品目を編集" : "品目を追加"}
      onClose={requestClose}
      footer={
        <>
          <Button variant="secondary" onClick={requestClose}>
            キャンセル
          </Button>
          <Button type="submit" form="item-form" disabled={duplicate || !name.trim()}>
            {original ? "変更を反映" : "追加する"}
          </Button>
        </>
      }
    >
      <form id="item-form" onSubmit={save} className="form-stack">
        <div className="item-preview">
          <ItemArt item={{ name, icon }} size={80} />
          <div className="field">
            <label htmlFor="item-name">品目名</label>
            <input
              id="item-name"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              aria-invalid={duplicate}
              aria-describedby={duplicate ? "duplicate-item" : undefined}
            />
          </div>
        </div>
        {duplicate && (
          <div id="duplicate-item">
            <Problem>同じ名前の品目があります。</Problem>
          </div>
        )}
        <div className="item-group-order">
          <div className="field">
            <label htmlFor="category">カテゴリー</label>
            <input
              id="category"
              list="groups"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              maxLength={60}
              placeholder="その他"
              autoComplete="off"
            />
            <datalist id="groups">
              {Array.from(groups, (value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </datalist>
          </div>
          <div className="field">
            <label htmlFor="item-position">
              表示順 <small>1〜{count}</small>
            </label>
            <input
              id="item-position"
              type="number"
              inputMode="numeric"
              min="1"
              max={count}
              step="1"
              required
              value={position}
              onChange={(event) => setPosition(event.target.value)}
            />
          </div>
        </div>
        <div className="field">
          <div className="line-between">
            <label htmlFor="description">参加者に見せる説明</label>
            <small>{description.length} / 500</small>
          </div>
          <textarea
            id="description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={500}
            placeholder="使い方や、選ぶときのヒントなど"
          />
        </div>
        <details className="icons-panel">
          <summary>
            イラストを選ぶ
            <ChevronDown size={17} />
          </summary>
          <div className="actions">
            <button
              type="button"
              className="choice"
              onClick={() => setLines(false)}
              aria-pressed={!lines}
            >
              イラスト
            </button>
            <button
              type="button"
              className="choice"
              onClick={() => setLines(true)}
              aria-pressed={lines}
            >
              線画
            </button>
            <Button variant="ghost" size="sm" onClick={() => setIcon("package")}>
              自動選択
            </Button>
          </div>
          <div className="art-options">
            {options.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-label={label}
                title={label}
                aria-pressed={icon === key}
                onClick={() => setIcon(key)}
              >
                <ItemArt item={{ name: label, icon: key }} size={42} />
              </button>
            ))}
          </div>
        </details>
        {error && <Problem reveal>{error}</Problem>}
      </form>
      {confirm && (
        <Confirm
          title="変更を破棄しますか？"
          label="破棄して閉じる"
          cancelLabel="編集に戻る"
          danger
          onCancel={() => setConfirm(false)}
          onConfirm={onClose}
        >
          この品目の変更は教材に反映されません。
        </Confirm>
      )}
    </Modal>
  );
}
