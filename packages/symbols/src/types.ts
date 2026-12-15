import type { Shape } from './shape.ts';

/** 記号の分類（カタログのグルーピングとパレットのタブに使う） */
export type SymbolCategory =
  | 'incoming'      // 引込元・引込点
  | 'boundary'      // 責任分界点まわりの作図要素
  | 'switchgear'    // 開閉器・遮断器・断路器・ヒューズ
  | 'instrument'    // 計器用変成器・計器
  | 'protection'    // 保護継電器・避雷器（ZPD・接地コンデンサも）
  | 'transformer'   // 変圧器
  | 'compensation'  // 高圧進相設備（コンデンサ・リアクトル）
  | 'source'        // 発電機・太陽光・蓄電池・電動機
  | 'enclosure'     // キュービクル・電気室などの外枠
  | 'wiring'        // 母線・接続点など結線要素
  | 'other'         // その他図記号（図面とは関係の薄い、まれに使う記号）
  | 'earth';        // 接地（接地の記号・EVT・接地端子盤。第22弾 項目2で、保護継電器・避雷器から分けた）


export const CATEGORY_LABEL: Record<SymbolCategory, string> = {
  incoming: '引込元・引込点',
  // 分界点の言葉は、3つ（財産・責任分界点／財産分界点／責任分界点）だけを使う決まり（CLAUDE.md）。この分類には、3つとも入っているので、3つを並べる
  boundary: '財産・責任分界点／財産分界点／責任分界点',
  switchgear: '開閉器・遮断器',
  instrument: '計器用変成器・計器',
  protection: '保護継電器・避雷器',
  transformer: '変圧器',
  compensation: '高圧進相設備',
  source: '発電機・太陽光・蓄電池・電動機',
  enclosure: '外枠（キュービクル・電気室）',
  wiring: '結線要素',
  other: 'その他図記号',
  // 「記号を追加・差し替え」では、外枠・その他図記号の次に並ぶ（この表の順に並ぶ）
  earth: '接地',
};

/**
 * 記号の確認状態。レビューの進捗をカタログ上で追えるようにする。
 *  confirmed        … 現場の確認で「これでOK」となったもの
 *  awaiting-sample  … 代表図面（見本）の到着待ちで、これから修正するもの
 *  open-question    … テキストでも図面でも指示がなく、こちらから確認が必要なもの
 */
export type SymbolStatus = 'confirmed' | 'awaiting-sample' | 'open-question';

export const STATUS_LABEL: Record<SymbolStatus, string> = {
  confirmed: '確定',
  'awaiting-sample': '見本待ち',
  'open-question': '要確認',
};

/** 接続点（ポート）の役割 */
export type PortRole =
  | 'line'       // 主回路
  | 'secondary'  // 二次側（計器・継電器へ）
  | 'earth'      // 接地側
  | 'control';   // 制御線

export interface Port {
  id: string;
  x: number;
  y: number;
  /** 線が記号から出ていく向き */
  dir: 'up' | 'down' | 'left' | 'right';
  role?: PortRole;
  label?: string;
}

/** 機器プロパティの入力欄定義。ヒアリング質問の自動生成にも使う */
export interface FieldDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'boolean';
  options?: { value: string; label: string; /** 図面に書く文字（無ければ value をそのまま書く） */ text?: string }[];
  /** selectのとき、一覧にない値の手入力を許すか */
  allowFreeInput?: boolean;
  unit?: string;
  defaultValue?: string | number | boolean;
  /** 入力時の補足説明 */
  help?: string;
}

/**
 * 記号の中に他の記号を収める位置（PASの内蔵VT/LA、キュービクル内の機器など）。
 * 「PASにVT内蔵」のようなバリエーションを新しい記号として増やさず、
 * 既存記号の組み合わせ（ルール側のデータ）で表現するための仕組み。
 */
export interface Slot {
  id: string;
  x: number;
  y: number;
  label: string;
  /** ここに入りうる記号ID */
  accepts: string[];
}

export interface SymbolDef {
  /** 一意なID（ケバブケース） */
  id: string;
  /** 図面上の略称。表記はアルファベット略称に統一（SOGは使わない） */
  abbr: string;
  /** 現場での呼称 */
  nameJa: string;
  /** 正式名称（現場呼称と異なる場合のみ） */
  nameFormal?: string;
  category: SymbolCategory;
  /** 記号パレットの検索用キーワード */
  tags?: string[];
  /** 記号のローカル座標系の大きさ */
  box: { w: number; h: number };
  shapes: Shape[];
  ports: Port[];
  fields?: FieldDef[];
  slots?: Slot[];
  /** 記号の脇に既定で表示する文字 */
  defaultLabel?: string;
  /**
   * 文字を横に置くときの基準になる、記号の「本体の枠」（記号のローカル座標）。
   * 見えている枠が、記号の外形（box）より小さいとき（PCSなど）に指定する。
   * 文字は、この枠の真横（すき間 gap）に、枠の上の辺へ文字の上端をそろえて置く。
   * 無ければ、box の端から gap、上から10の高さ（文字の基準線）に置く。
   */
  labelBody?: { x0: number; x1: number; top: number };
  /**
   * 編集画面で記号を足したときに、最初から記号の脇へ出す文字の雛形（1行ずつ）。
   * {キー} は fields の入力値に置き換わる。値が空のところは単位などの文字だけが残る
   * （例：「{ratedCurrent}A」→「A」。あとから数字を入れると「100A」になる）。
   * 置き換えたあとに空になった行は書かない。
   */
  labelLines?: string[];
  /** 作図上の注意・ナレッジベース由来の補足 */
  note?: string;
  /** 別表記（同じ機器の描き方違い）のとき、基準となる記号ID */
  altOf?: string;
  /**
   * 停電範囲図などで、電源を開放する箇所として、赤い×印を付けられる記号の印。
   * ×印の中央の位置（記号のローカル座標。PAS は外枠の中央、そのほかは記号の中央）。
   * これが無い記号（ヒューズ単体・変圧器など）には、×印を付けられない。
   */
  markCenter?: { x: number; y: number };
  /**
   * 線・記号・文字の色（無ければ、ほかの記号と同じ黒）。相順の記号の緑・赤のように、色で見分けたい記号だけ。
   * 画面・印刷（PDF）のどちらにも、この色で出す
   */
  color?: string;
  /**
   * 線の上に乗せる記号（VCT・CT・ZCT）の、線が通る位置（第20弾 項目2）。
   * この記号には、縦線（主回路の線）も、入口・出口の接続点も無い。記号は、図面の上の線に重ねて置く。
   * x＝線が通る縦の位置（記号のローカル座標）／y＝（以前の入口の接続点にあたる）基準の高さ（以前の縦線の上の端）。内蔵のスロットに入れるとき、この点をスロットの位置に合わせる。
   */
  onWire?: { x: number; y: number; /** 以前の縦線の、下の端の高さ（「記号を追加」で足す、短い線の長さを決める） */ y2: number };
  /**
   * 入力値（DocSymbol.values）から描く、記号の中の線・文字（第22弾 項目2。接地端子盤の、端子ごとの接地種別・太さ・場所の名前）。
   * これがある記号は、fields のすべてを入力欄に出す（labelLines が無くても）。描く位置は、記号の中で決まっている（記号と一緒に動く）
   */
  fieldShapes?: (values: Record<string, string>) => Shape[];
  /** 現場レビューの確認状態 */
  status: SymbolStatus;
  /** 確認状態の補足（何を待っているか、何がOKになったか） */
  statusNote?: string;
  /** レビュー時に確認したい点（カタログに表示される） */
  review?: string;
  /** 既定で図面に描かない記号（指示があったときだけ配置する） */
  optional?: boolean;
  /** 線をつながない、飾りの記号（客柱など）。接続点が無くてよい */
  decorative?: boolean;
  /** 別の記号の上に重ねて描くだけの印（結線しないので、ポートを持たない） */
  overlay?: boolean;
  /**
   * 図面の上で、幅（や高さ）を変えられる記号（外箱・エリアの区分枠）。
   * 変えたあとの形は、`sizedSymbol`（記号の index.ts）が、box と shapes を作り直して返す。
   * w・h のどちらかを省くと、その向きは変えられない（記号定義の大きさのまま）。
   */
  resizable?: {
    w?: SizeRange;
    h?: SizeRange;
    /** 形の作り方。bracket＝「コ」の字（上辺＋両端の短い縦線）／area＝一点鎖線の四角／earth＝接地の記号（幅だけで、縦横の比を保って拡大・縮小） */
    style: 'bracket' | 'area' | 'earth';
  };
}

/** 大きさを変えられる範囲 */
export interface SizeRange {
  min: number;
  max: number;
  /** つまみ・ボタンで動かす刻み */
  step: number;
}

/** 記号定義のバリデーション（ポートが枠内にあるか等の単純な整合性確認） */
export function validateSymbol(def: SymbolDef): string[] {
  const errors: string[] = [];
  if (def.ports.length === 0 && def.category !== 'enclosure' && !def.overlay && !def.decorative && !def.onWire) {
    errors.push(`${def.id}: ポートが1つもありません`);
  }
  const ids = new Set<string>();
  for (const p of def.ports) {
    if (ids.has(p.id)) errors.push(`${def.id}: ポートID重複 "${p.id}"`);
    ids.add(p.id);
    if (p.x < -0.01 || p.x > def.box.w + 0.01 || p.y < -0.01 || p.y > def.box.h + 0.01) {
      errors.push(`${def.id}: ポート "${p.id}" が枠外 (${p.x}, ${p.y})`);
    }
  }
  if (def.box.w <= 0 || def.box.h <= 0) errors.push(`${def.id}: boxの大きさが不正`);
  return errors;
}

/** 雛形（labelLines）に入っている {キー} を取り出す */
const placeholdersOf = (lines: string[]): string[] => [...new Set(lines.flatMap((l) => [...l.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!)))];

/** 編集画面で数字などを入れる欄（雛形に使われている項目だけ） */
export function labelFields(def: SymbolDef): FieldDef[] {
  if (def.fieldShapes) return [...(def.fields ?? [])];
  const keys = new Set(placeholdersOf(def.labelLines ?? []));
  return (def.fields ?? []).filter((f) => keys.has(f.key));
}

/** 記号を足した直後の入力値（既定値のある項目だけ） */
export function initialLabelValues(def: SymbolDef): Record<string, string> {
  const values: Record<string, string> = {};
  for (const f of labelFields(def)) if (f.defaultValue !== undefined) values[f.key] = String(f.defaultValue);
  return values;
}

/** 入力値を雛形に当てはめて、図面に書く行を作る。雛形が無ければ空 */
export function fillLabelLines(def: SymbolDef, values: Record<string, string>): string[] {
  const fields = new Map((def.fields ?? []).map((f) => [f.key, f]));
  const text = (key: string): string => {
    const v = (values[key] ?? '').trim();
    if (v === '') return '';
    return fields.get(key)?.options?.find((o) => o.value === v)?.text ?? v;
  };
  return (def.labelLines ?? [])
    .map((line) => line.replace(/\{(\w+)\}/g, (_, key: string) => text(key)))
    .filter((line) => line.trim() !== '');
}

/**
 * 記号の横に文字を置くときの、最初の位置（記号のローカル座標。回していない記号の場合）。
 * 本体の枠（labelBody）があれば、その真横に、枠の上の辺へ文字の上端をそろえる（ascent は、文字の上端から基準線までの高さ）。
 * 無ければ、外形（box）の端から gap、上から10の高さ。
 */
export function sideLabelOrigin(def: SymbolDef, side: 'right' | 'left', gap: number, ascent: number): { x: number; y: number } {
  const b = def.labelBody;
  if (!b) return { x: side === 'right' ? def.box.w + gap : -gap, y: 10 };
  return { x: side === 'right' ? b.x1 + gap : b.x0 - gap, y: b.top + ascent };
}
