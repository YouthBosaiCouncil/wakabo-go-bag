import type { CatalogItem, Participation } from "./model";

export const categories = ["食料・水", "救急・衛生", "生活用品", "貴重品", "その他"] as const;
type Entry = readonly [
  icon: string,
  name: string,
  group: number,
  description: string,
  match: RegExp,
];

// Display metadata for new teaching sets. An existing session always keeps
// its own names, IDs, explanations and order.
const basics = [
  [
    "water",
    "飲料水",
    0,
    "持って歩ける量を考えよう。小分けにしたボトルなら、家族で分けられます。",
    /飲料水|飲み水|^水(?:$|[（(\s])/,
  ],
  [
    "canned",
    "非常食",
    0,
    "火や水がなくても食べられるものは何かな？ 食べ慣れたものやアレルギーも考えてみよう。",
    /非常食|乾パン|缶詰/,
  ],
  [
    "firstaid",
    "救急セット",
    1,
    "ばんそうこうやガーゼなど。けがをしたとき、すぐに取り出せる場所に入れよう。",
    /救急|医薬品/,
  ],
  [
    "flashlight",
    "懐中電灯",
    2,
    "暗い場所を安全に歩くための明かり。予備の電池や、両手が使えるライトも考えよう。",
    /懐中電灯|ライト/,
  ],
  [
    "radio",
    "携帯ラジオ",
    2,
    "停電中も地域の情報を聞くために。いつも聞ける放送局と電池を確かめよう。",
    /ラジオ/,
  ],
  [
    "helmet",
    "ヘルメット",
    2,
    "落ちてくるものから頭を守ります。防災頭巾など、自分に合うものを確かめよう。",
    /ヘルメット|防災頭巾/,
  ],
  [
    "smartphone",
    "スマートフォン",
    3,
    "安否の連絡や情報収集に。通信が途切れたときの連絡方法も相談しておこう。",
    /スマホ|スマートフォン|携帯電話/,
  ],
  [
    "battery",
    "モバイルバッテリー",
    2,
    "機器に合うケーブルと一緒に。使いたいときのために充電しておこう。",
    /バッテリー|充電器/,
  ],
  ["gloves", "軍手", 2, "作業するときに手を守るために。大きさや丈夫さを確かめよう。", /軍手|手袋/],
  [
    "mask",
    "マスク",
    1,
    "ほこりや人の多い場所に備えて。顔の大きさに合うものを選ぼう。",
    /^(?!アイマスク).*マスク$/,
  ],
  [
    "paper",
    "トイレットペーパー",
    1,
    "水にぬれないように袋に入れよう。芯を抜くと小さくまとめられます。",
    /トイレットペーパー/,
  ],
  [
    "cash",
    "現金",
    3,
    "停電で電子決済が使えないときのために。小銭もあると便利です。",
    /現金|小銭|財布/,
  ],
  [
    "rice",
    "食料",
    0,
    "避難先で食べるもの。保存期間や重さ、調理に必要なものも考えてみよう。",
    /食料|食品(?!用ラップ)|ごはん|ご飯/,
  ],
  [
    "card",
    "身分証明書のコピー",
    3,
    "本人確認や手続きに備えて。個人情報が見えないよう大切にしまおう。",
    /身分証|保険証|証明書/,
  ],
  ["rope", "ロープ", 2, "荷物をまとめたり、シートや洗濯物を干したりするときに使えます。", /ロープ/],
  [
    "whistle",
    "ホイッスル",
    2,
    "声が出しにくいときにも音で居場所を伝えられます。手の届く場所に。",
    /ホイッスル|笛/,
  ],
  [
    "notes",
    "筆記用具・メモ帳",
    2,
    "伝言を残したり、連絡先や必要な情報を書き留めたりできます。",
    /筆記|メモ|ノート/,
  ],
  [
    "medicine",
    "常備薬・お薬手帳",
    1,
    "必要な薬は人それぞれです。薬の名前や使い方を確認できるものも一緒に。",
    /薬/,
  ],
  [
    "pad",
    "生理用品",
    1,
    "使い慣れた用品と、交換したものを入れる中身の見えない袋を用意しよう。",
    /生理用/,
  ],
  [
    "baby",
    "乳幼児用品",
    4,
    "ミルクやおむつなど。年齢やふだんの暮らしに合うものを考えてみよう。",
    /乳幼児|赤ちゃん|ミルク/,
  ],
  [
    "care",
    "介護用品",
    4,
    "移動や食事、トイレで必要になるものを、使う人と一緒に確かめよう。",
    /介護|つえ|杖/,
  ],
  [
    "glasses",
    "めがね・コンタクト",
    3,
    "今使っているものが壊れたらどうする？ 予備や手入れの用品も確認しよう。",
    /めがね|眼鏡|メガネ|コンタクト/,
  ],
  [
    "shirt",
    "着替え",
    2,
    "下着や靴下などを防水の袋に。季節に合わせて入れ替えよう。",
    /着替|衣類|シャツ/,
  ],
  ["towel", "タオル", 2, "体を拭く以外に、何に使えるかな？ 乾きやすいものも便利です。", /タオル/],
  [
    "rain",
    "レインコート",
    2,
    "雨や風から体を守ります。両手を空けたまま移動できるものを選ぼう。",
    /雨具|レインコート|合羽/,
  ],
  [
    "blanket",
    "ブランケット・寝袋",
    2,
    "寒さを防いで休むために。小さくたためるものや保温シートも考えよう。",
    /ブランケット|寝袋|毛布|保温/,
  ],
  [
    "toilet",
    "携帯トイレ",
    1,
    "断水でトイレが使えないときに。使い方と処分の方法を確認しておこう。",
    /トイレ/,
  ],
  [
    "tissue",
    "ティッシュペーパー",
    1,
    "手や顔を拭くときに。ぬれないように袋に入れておこう。",
    /^(?!.*(?:ウェット|ウエット)).*ティッシュ/,
  ],
  [
    "wipes",
    "ウェットティッシュ",
    1,
    "水が使えないときに手や体を拭くために。肌に合うものを選ぼう。",
    /ウェット|ウエット|おしりふき/,
  ],
  [
    "bags",
    "ゴミ袋",
    2,
    "ごみの分別や荷物の防水に。大小の袋を用意すると使い分けられます。",
    /ゴミ袋|ごみ袋|ポリ袋/,
  ],
  [
    "wrap",
    "食品用ラップ",
    2,
    "お皿をおおえば洗い物を減らせます。ほかにどんな使い方があるかな？",
    /ラップ/,
  ],
  [
    "matches",
    "マッチ・ライター",
    2,
    "火を使う場所のルールを守ろう。ガス漏れのおそれがある場所では絶対に使いません。",
    /マッチ|ライター/,
  ],
  [
    "knife",
    "缶切り・多機能ナイフ",
    2,
    "持っていく食品を開けるのに必要かな？ 刃物は安全に扱える大人と確認しよう。",
    /缶切|ナイフ/,
  ],
  [
    "photo",
    "家族の写真",
    3,
    "はぐれたとき、特徴を伝える手がかりになります。最近の写真を選ぼう。",
    /写真/,
  ],
  [
    "map",
    "ハザードマップ",
    2,
    "危険な場所や避難先を、電波や電池がなくても確かめられる紙の地図です。",
    /地図|マップ/,
  ],
  [
    "warmer",
    "使い捨てカイロ",
    2,
    "寒いときに体を温めます。説明書を読んで、低温やけどに注意しよう。",
    /カイロ/,
  ],
  [
    "brush",
    "歯ブラシ・衛生用品",
    1,
    "口の中を清潔に保つために。水が少ないときの方法も調べてみよう。",
    /歯ブラシ|歯みがき|歯磨/,
  ],
  [
    "sleep",
    "アイマスク・耳栓",
    4,
    "人が多く明るい場所で休む工夫。自分が落ち着けるものを考えてみよう。",
    /安眠|耳栓|アイマスク/,
  ],
  ["tape", "布製ガムテープ", 2, "荷物の補修や、名前を書いた目印にも使えます。", /テープ/],
  ["key", "予備の鍵", 3, "家や車の鍵。紛失しないように保管場所を家族で決めておこう。", /鍵|カギ/],
] as const satisfies readonly Entry[];

const extras = [
  ["backpack", "バッグ"],
  ["package", "箱"],
  ["compass", "方位磁針"],
  ["apple", "りんご"],
  ["pot", "鍋"],
  ["onigiri", "おにぎり"],
  ["soap", "石けん"],
  ["cells", "電池"],
] as const;
export const illustrations = [...basics.map(([icon, name]) => [icon, name] as const), ...extras];
const available = new Set<string>(illustrations.map(([icon]) => icon));

export function suggestedArt(name: string) {
  return (
    basics.find((entry) => entry[4].test(name))?.[0] ??
    extras.find(([, label]) => name.includes(label))?.[0] ??
    "package"
  );
}

export function artFor({ name, icon }: Pick<CatalogItem, "name" | "icon">) {
  if (icon?.startsWith("art-")) {
    const key = icon.slice(4);
    return available.has(key) ? key : undefined;
  }
  if (icon?.startsWith("line-")) return undefined;
  const suggested = suggestedArt(name);
  // Older material used unprefixed Lucide keys, including "knife" for
  // utensils and "rope" for a cable. Don't silently give them a new meaning.
  return !icon || icon === "package" || icon === suggested ? suggested : undefined;
}

export const basicItems: CatalogItem[] = basics.map(([icon, name, category, description]) => ({
  id: "basic-" + icon,
  icon: "art-" + icon,
  name,
  category: categories[category],
  description,
}));

export const practice: Participation = {
  session: {
    id: "practice",
    name: "ひとりで練習",
    generation: 1,
    kind: "public",
    status: "open",
    catalog: { id: "basic", name: "基本セット", version: 1, items: basicItems, createdAt: "" },
  },
};
