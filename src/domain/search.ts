import type { CatalogItem } from "./model";

// Match the actual name. A custom item may re-use a picture for a different purpose.
const readings = new Map([
  ["水", "みず"],
  ["衣類", "いるい きがえ"],
  ["地域のハザードマップ", "ちいきのはざーどまっぷ 地図 ちず"],
  ["医薬品・救急セット", "いやくひん きゅうきゅうせっと"],
  ["飲料水", "いんりょうすい のみみず みず"],
  ["非常食", "ひじょうしょく かんづめ"],
  ["救急セット", "きゅうきゅうせっと ばんそうこう"],
  ["懐中電灯", "かいちゅうでんとう ライト"],
  ["携帯ラジオ", "けいたいらじお"],
  ["スマートフォン", "すまほ 携帯電話 けいたいでんわ"],
  ["モバイルバッテリー", "充電器 じゅうでんき"],
  ["軍手", "ぐんて てぶくろ"],
  ["現金", "げんきん おかね こぜに"],
  ["食料", "しょくりょう ごはん たべもの"],
  ["身分証明書のコピー", "みぶんしょうめいしょのこぴー"],
  ["ホイッスル", "ふえ"],
  ["筆記用具・メモ帳", "ひっきようぐ めもちょう"],
  ["常備薬・お薬手帳", "じょうびやく おくすりてちょう"],
  ["生理用品", "せいりようひん"],
  ["乳幼児用品", "にゅうようじようひん あかちゃん"],
  ["介護用品", "かいごようひん"],
  ["めがね・コンタクト", "眼鏡"],
  ["着替え", "きがえ ふく したぎ"],
  ["レインコート", "あまぐ 雨具 かっぱ"],
  ["ブランケット・寝袋", "ねぶくろ 毛布 もうふ"],
  ["携帯トイレ", "けいたいといれ"],
  ["ゴミ袋", "ごみぶくろ"],
  ["食品用ラップ", "しょくひんようらっぷ"],
  ["缶切り・多機能ナイフ", "かんきり たきのうないふ"],
  ["家族の写真", "かぞくのしゃしん"],
  ["ハザードマップ", "地図 ちず"],
  ["使い捨てカイロ", "つかいすてかいろ"],
  ["歯ブラシ・衛生用品", "はぶらし えいせいようひん"],
  ["アイマスク・耳栓", "みみせん"],
  ["布製ガムテープ", "ぬのせいがむてーぷ"],
  ["予備の鍵", "よびのかぎ"],
]);

function normalize(value: string) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("ja")
    .trim()
    .replace(/[ァ-ヶ]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x60));
}

export function matches(text: string, query: string) {
  const normalized = normalize(text);
  return normalize(query)
    .split(/\s+/)
    .every((part) => normalized.includes(part));
}

export function matchesItem(item: CatalogItem, query: string) {
  if (!query) return true;
  const baseName = item.name.split(/[（(]/, 1)[0].trim();
  return matches(
    [item.name, readings.get(baseName), item.category || "その他", item.description].join(" "),
    query,
  );
}
