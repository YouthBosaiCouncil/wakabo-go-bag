import { ArrowLeft, Check, Printer, RotateCcw } from "lucide-react";
import { Button, ItemArt, Title } from "@/components/ui";
import { basicItems } from "@/domain/catalog";

export default function PracticeResult({
  selected,
  onBack,
}: {
  selected: string[];
  onBack: (reset: boolean) => void;
}) {
  const items = basicItems.filter((item) => selected.includes(item.id));
  return (
    <section className="practice-result">
      <div className="title-row">
        <div>
          <Title focus>マイバッグの中身</Title>
          <p>ひとりで練習 · {items.length}品目を選びました。回答は送信されていません。</p>
        </div>
        <p className="paper-notes">確認日　　　　年　　 月　　 日</p>
        <Button onClick={() => window.print()}>
          <Printer size={19} />
          リストを印刷
        </Button>
      </div>
      <div className="surface checklist">
        <h2>選んだ理由を考えてみよう</h2>
        <p>いつ、どこで、誰が使いますか？　自分や家族に必要なものを話し合いましょう。</p>
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <Check size={20} />
              <ItemArt item={item} size={56} eager />
              <div>
                <h3>{item.name}</h3>
                <p>{item.description}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="muted">
          10個はワークでの上限です。実際の備えは避難先や季節、持ち運べる重さに合わせて調整しましょう。
        </p>
        <h3 className="paper-notes">ほかに必要なもの・メモ</h3>
      </div>
      <div className="actions">
        <Button onClick={() => onBack(false)}>
          <ArrowLeft size={18} />
          中身を見直す
        </Button>
        <Button variant="secondary" onClick={() => onBack(true)}>
          <RotateCcw size={18} />
          最初からやり直す
        </Button>
      </div>
    </section>
  );
}
