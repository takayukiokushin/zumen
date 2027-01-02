import { BOUNDARY_SAFETY_LEFT, chainFind as findSymbol, chainSymbol as getSymbol, getSymbol as currentSymbol, sideLabelOrigin } from '@zumen/symbols';
import type { Port, RectShape, SymbolDef } from '@zumen/symbols';
import { ROW, ROW_COUNT } from '@zumen/knowledge';
import type { Answers, PlacedItem } from '@zumen/knowledge';
import type { DrawingArea } from './area.ts';
import type { DrawingArrow, DrawingDot } from './dot.ts';
import type { DrawingGround } from './ground.ts';
import type { DrawingLink } from './link.ts';
import { LABEL_FONT, LABEL_LINE, frameLabelLines, labelWidth } from './text.ts';
import { convertOnWire } from './onwire.ts';
import { SHEET_H, SHEET_W, levelPlan, planLayout } from './rows.ts';

/** ケーブルの、機器側の端末（180°回して、頂点をケーブル側＝上に向ける）：電動機・変圧器・コンデンサ・発電機 */
const isCableSiteRole = (role: string): boolean => role === 'motor-cable-site' || /^(tr|cap|gen)-cable-site$/.test(role);

/**
 * 構成データ（上流→下流に並んだ機器）を、図面上の座標に落とす。
 *
 * ここで決めるのは「たたき台」の位置だけで、あとからエディタで自由に動かせる前提。
 * 配置の決まりごと（主回路は縦一本、分岐は横、内蔵はスロット位置）は
 * 記号マスタが持つ接続点（ポート）とスロットの座標をそのまま使う。
 */

export interface PlacedSymbol {
  id: string;
  role: string;
  symbolId: string;
  /** 親の記号のid。PASに内蔵するZCT・VT・LAのように、親と一緒に動くもの */
  parent?: string;
  /** 親のどのスロットに入っているか。記号を差し替えたときの置き直しに使う */
  slot?: string;
  /** 記号の左上の座標 */
  x: number;
  y: number;
  rotate: number;
  /** 図面の上で決めた幅・高さ（大きさを変えた外箱・区分枠だけ）。無ければ記号定義の大きさ */
  w?: number;
  h?: number;
  label: string[];
  labelAt: { x: number; y: number; anchor: 'start' | 'middle' | 'end' };
  /** 「図面に任意で配置」で、線をつながず、浮かせて置いた記号（図面の画面に「未接続」の注意を出す）。印刷には出さない */
  free?: boolean;
  /** 図面で、この記号の動きについていく相手の記号のID（責任分界点が、VCTの一次側・二次側のとき） */
  follow?: string;
  /** 入力値（記号の中に、入力値から描くものがある記号だけ。接地端子盤の、端子ごとの種別・太さなど。第22弾 項目2） */
  values?: Record<string, string>;
}

export interface Wire {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dashed?: boolean;
  /** インターロック線（長い点線で描く。回路ではない） */
  interlock?: boolean;
  /** 架空電線（構内の電柱を通る。太い実線で描く。第24弾 項目5） */
  heavy?: boolean;
}

export interface FrameMark {
  x: number;
  y: number;
  w: number;
  label?: string;
  /** true＝コの字の線は描かず、名前の文字だけ（エリアの枠線が、同じ位置にあるとき。二重に描かない） */
  bare?: boolean;
  /** 名前の文字を、枠の左の端から、右へずらす量（エリアへ下りる線が、名前を横切らないように。2027-01-02） */
  labelDx?: number;
  /** 名前を2行に分けて書くときの、1行目の文字（ずらしても枠の幅に入らないとき。2027-01-02） */
  labelSplit?: string;
}

/** エリアの外枠（受電設備エリアが2か所以上のとき、エリアごとに1つ。四角の左上と、大きさ） */
export interface AreaBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DrawingText {
  x: number;
  y: number;
  lines: string[];
  anchor: 'start' | 'middle' | 'end';
  /** 文字の大きさ（記号の横の文字を1倍とした倍率）。無ければ1倍 */
  size?: number;
  bold?: boolean;
  /** 赤い文字（レイヤーに置いた文字） */
  red?: boolean;
}

/** 開放の赤い×印（レイヤーに置いたもの）。中心の位置と、一辺・太さ（cross.ts） */
export interface DrawingCross {
  x: number;
  y: number;
  size: number;
  thickness: number;
}

export interface DrawingLayout {
  /** 複数エリア：エリアをつなぐケーブルの線どうしが、記号のない所で交わっている箇所の数（検査用） */
  cableCrossings?: number;
  symbols: PlacedSymbol[];
  /** 赤い接地のマーク。×印と同じく、記号・文字のあとに描く */
  grounds?: DrawingGround[];
  /** 赤い枠（範囲を囲む四角。充電範囲は斜線つき）。記号・文字のあと、×印・接地のマークの前に描く */
  areas?: DrawingArea[];
  /** 赤い丸い点・印加点の矢印。記号・文字のあとに描く */
  /** 赤い渡り線（点と点を結ぶ弧の線）。点より下に描く */
  links?: DrawingLink[];
  /** インターロック線（回路ではない点線）。つなぐ2つの機器の id。線の道すじは、機器の位置から、そのつど求める（第22弾 段階3） */
  interlocks?: { a: string; b: string }[];
  dots?: DrawingDot[];
  arrows?: DrawingArrow[];
  /** 赤い×印。記号・文字のあとに、いちばん上に描く */
  crosses?: DrawingCross[];
  wires: Wire[];
  frames: FrameMark[];
  /** エリアの外枠（受電設備エリアが2か所以上のときだけ。線の種類・表示は、SheetOptions.areaFrame） */
  areaBoxes?: AreaBox[];
  /** 手で追加した注記 */
  texts?: DrawingText[];
  /** 作図内容の外形 */
  bounds: { x0: number; y0: number; x1: number; y1: number };
}

/** 主回路どうしの標準の間隔 */
const GAP = 16;
/** 蓄電池ユニットを、PCSの下に置くときの、GAP への足し分 */
const BATTERY_EXTRA_GAP = 6;
/** キュービクルなどの枠の横線から、その下の、ケーブルの上向きの三角（受ける側の端末）の頂点までの間隔（引込ケーブルの、2つの三角の頂点のちょうど真ん中に、枠の横線を通すため。ケーブルの区間の標準の長さ56の、半分） */
const CABLE_FRAME_TO_HEAD = 28;
/** 別の記号の左に印を置くときの、記号との隙間（客柱とPAS・PGSの枠のあいだ） */
const BESIDE_GAP = 14;
/**
 * 高圧母線（変圧器などを並べる横線）を、その手前の機器から離す最小の距離。
 * 母線を描くとき（列が2つ以上のとき）だけ使う。OCR・試験端子・ZPDなどの分岐が手前にあっても、窮屈に見えないように
 */
const BUS_CLEAR = 36;
/** 分岐が主回路から出る位置の間隔 */
const BRANCH_GAP = 26;
/** 分岐の記号を主回路から離す距離 */
const BRANCH_OFFSET = 34;
/** 変圧器の手前のVCBの、CTの二次側から試験端子・OCRまでの、横の線の長さ（第24弾 項目3） */
const LANE_OCR_GAP = 12;
/** 行き先の名前（開閉器の箱の下に1行）を、箱の下の縦線の端から離す間隔 */
const NOTE_BELOW_GAP = 6;
/** 記号と、その脇に書く文字の間隔 */
const LABEL_GAP = 10;
/** 文字の上端から基準線までの高さ（labelRect と同じ値） */
const LABEL_ASCENT = LABEL_FONT * 0.85;
/** 枠の左右の広がり */
const FRAME_HALF = 200;
/** 低圧の回線どうしの間隔 */
const LANE_GAP = 120;
/** 高圧母線から下がる列どうしの間隔（記号の脇に文字を書くぶん広めに取る） */
const PARALLEL_GAP = 160;
/** ほかの機器の開閉器の二次側から、別のエリアへ出す線：開閉器の列から、送り出しの並びまでの横の距離と、並びが占める幅（第18弾 F-③） */
const DEV_STACK_OFFSET = 150;
const DEV_STACK_WIDTH = 130;
/** 結線せずに置くものを、主回路からどれだけ下に離すか */
const FREE_GAP = 56;
/** 並列に入る機器（励磁突入電流抑制開閉器）を、主回路の縦線から左へ離す距離（記号の中心まで） */
const BYPASS_OFFSET = 96;
/** リアクトル始動の電動機：2段目の開閉器（VCS）の列から、始動用のリアクトル（並列）の縦線までの距離 */
const START_SR_OFFSET = 56;
/** 置き場所が決まっていない継電器の名前を、置き先の記号の上に書くときの隙間と、重ねるときの間隔 */
const NOTE_GAP = 16;
const NOTE_STEP = 8;
/** 名前だけの継電器を、OCRの上の線から右へ離す距離 */
const NOTE_SIDE = 10;
/** トリップコイルを置く、主回路の縦線からの最小の距離（VCBの文字と重ならないため） */
const COIL_MIN_X = 170;
/** 結線せずに置くものどうしの間隔 */
const FREE_SPACING = 170;

const portOf = (def: SymbolDef, ...ids: string[]): Port | undefined => {
  for (const id of ids) {
    const p = def.ports.find((q) => q.id === id);
    if (p) return p;
  }
  return undefined;
};

/** 受電設備エリア1か所ぶんの配置。2か所目以降のエリアをつなぐ位置（taps）も返す */
interface AreaLayout extends DrawingLayout {
  taps: AreaTaps;
}

/** 前のエリアから分岐するときの、そのエリアの中の位置（このエリアの座標。主回路の縦線は x=0） */
interface AreaTaps {
  /** 電柱の上の開閉器（PAS・PGS。無ければAS）の、二次側の出口。ここから、別のエリアへ線を出せる */
  poleOut?: number;
  /** 架空電線（構内の電柱を通る）の、線が通る電柱の、真ん中の高さ（上から順に）。ここから、別のエリアへ、架空電線を分けられる（第24弾 項目5） */
  ohPoles?: number[];
  dsEntry?: number;
  dsExit?: number;
  breakerEntry?: number;
  breakerExit?: number;
  bus?: { x: number; y: number; /** 母線の、左の端（列が1つのときは、x と同じ） */ xl: number };
  /** 2回線受電（形B）の、切替用LBSの出口（二次側） */
  dualLbsOut?: { x: number; y: number };
  /** 2回線受電（形C）の、線の合流点（主回路の縦線の上） */
  junction?: { x: number; y: number };
  /** 2回線受電（形D）の、電源切替開閉器（記号の上端・左右の接続点の高さ）と、その真上の、A系の線の下端 */
  dualDt?: { y: number; portY: number; inletEnd: number };
  /** 変圧器の二次側の出口（何台目か＝配列の番号＋1）。三巻線変圧器（出口が決まっていない）は、null */
  trOut?: ({ x: number; y: number; /** 記号の下の端 */ bottom?: number; /** その出口から、低圧の回線が下へ出ているか */ lv: boolean; /** 接地コンデンサ（GSC）を右へ分けた点の高さ（分けたときだけ） */ gscY?: number } | null)[];
  /** 並列の機器の列にある開閉器の、二次側の出口（「役割:何件目」ごと）。ほかの機器の開閉器の二次側から、別のエリアへ出す線の、出る位置（第18弾 F-③） */
  devOut?: Record<string, { x: number; y: number; /** 送り出しの並び（開閉器・ケーブル端末）を置く、縦線の位置 */ stackX: number }>;
  /** 主回路のいちばん下 */
  end: number;
}

function layoutArea(items: PlacedItem[], answers: Answers): AreaLayout {
  const symbols: PlacedSymbol[] = [];
  const wires: Wire[] = [];
  const frames: FrameMark[] = [];
  const placed = new Map<string, { sym: PlacedSymbol; def: SymbolDef }>();
  /** 変圧器の横のVTが分かれる高さ（列の最初の機器の上で分かれるときだけ。機器の id ごと） */
  const vtTapY = new Map<string, number>();

  const SPINE = 0;
  /** 直前の主回路の出口の高さ */
  let spineY = 0;
  let started = false;
  let pendingDashed = false;
  /** 次に引く主回路の線を、太い線（架空電線）にするか */
  let pendingHeavy = false;
  let pendingGap = GAP;
  /** 直前に置いた横分岐（続けて横につなぐかの判定に使う） */
  let lastBranch: { role: string; dir: number; sym: PlacedSymbol; def: SymbolDef; unit?: number } | null = null;
  /** 直前までの分岐が占めている下端（文字を含む）。次の分岐をここより下に出す */
  let branchBottom = -Infinity;
  /** 直前に置いたケーブル端末の、文字が記号の下へ出る長さ */
  let cableHeadOverhang = 0;
  /** 同じ機器（VT）の二次側につなぐ継電器の積み上げ：1つ目の位置と、いまの下端 */
  const stacks = new Map<string, { railX: number; x: number; bottom: number }>();
  /** 変圧器の枝の途中から右へ分かれるVT・PF（役割:何件目）。VTを、PFの出口につなぐのに使う */
  const laneBranch = new Map<string, { sym: PlacedSymbol; def: SymbolDef }>();
  /** 名前だけの継電器を、置き先ごとに何個重ねたか */
  const noteCount = new Map<string, number>();

  /** 回したあとの接続点の座標（記号の左上からの相対） */
  const flip = (def: SymbolDef, x: number, yy: number, rotate: number): [number, number] =>
    rotatedPort(def.box, x, yy, rotate);

  const add = (
    item: PlacedItem,
    def: SymbolDef,
    x: number,
    yy: number,
    rotate: number,
    side: 'right' | 'left',
    parentId?: string,
    slotId?: string,
  ): PlacedSymbol => {
    const labelSide = item.labelSide ?? side;
    const sym: PlacedSymbol = {
      id: item.id,
      role: item.role,
      symbolId: item.symbolId,
      parent: parentId,
      slot: slotId,
      x,
      y: yy,
      rotate,
      label: item.label,
      ...(item.followId ? { follow: item.followId } : {}),
      labelAt: (() => {
        // 回していない記号は、本体の枠（labelBody）の真横に、枠の上の辺へ文字の上端をそろえる
        const o = rotate === 0 ? sideLabelOrigin(def, labelSide, LABEL_GAP, LABEL_ASCENT) : null;
        return labelSide === 'right'
          ? { x: x + (o ? o.x : def.box.w + LABEL_GAP), y: yy + (o ? o.y : 10), anchor: 'start' as const }
          : { x: x + (o ? o.x : -LABEL_GAP), y: yy + (o ? o.y : 10), anchor: 'end' as const };
      })(),
    };
    symbols.push(sym);
    placed.set(item.role, { sym, def });
    // 同じ役割の機器が複数あるもの（継電器など）は、IDでも引けるようにする
    if (item.id !== item.role) placed.set(item.id, { sym, def });
    return sym;
  };

  /** 低圧母線から出る回線は、主回路を描き終えてからまとめて並べる */
  const feeders: PlacedItem[] = [];
  /** どこにも結線せずに置くもの（発電機・太陽光・蓄電池） */
  const frees: PlacedItem[] = [];
  /** 結線せずに置いたものは、受電設備の枠の中に数えない */
  const freeIds = new Set<string>();
  /** 高圧母線から並列にぶら下がるもの（変圧器・高圧進相設備） */
  const parallels = items.filter((i) => i.kind === 'parallel' && findSymbol(i.symbolId));
  let parallelDrawn = false;
  /** 高圧母線の位置（右の端と、高さ）。2か所目以降のエリアをつなぐときに使う */
  let busInfo: { x: number; y: number; xl: number } | undefined;
  /** 線の合流点（kind が junction の機器の位置。主回路の縦線の上） */
  let junctionInfo: { x: number; y: number } | undefined;
  /** 2回線受電（形D）の、電源切替開閉器の真上の、A系の線の下端（電源切替開閉器は、線をつながずに置く） */
  let dtInletEnd: number | undefined;
  /** 低圧の回線をぶら下げる位置（最初の変圧器の下）。無ければ主回路の末端 */
  let feederAnchorX = SPINE;
  let feederAnchorY: number | null = null;
  /** 変圧器ごとの低圧側の出口（1台目から順に）。低圧の回線はここからぶら下げる */
  const transformerOut: { x: number; y: number; /** 記号の下の端（並行運転の変圧器のように、出口が下の端より上にあるもの） */ bottom: number }[] = [];
  /**
   * その変圧器の出口から右へ横の線を出すとき、線が通り抜けてしまう、背の高い変圧器の下の端（自分を含め、右にあるもののうち、いちばん下）。
   * ふつうの変圧器は、出口のすぐ下（4.5）が下の端なので、出口＋TAP_OFFSET の線は当たらない。当たるときだけ、その下の端を返す（無ければ undefined）
   */
  const tallBottomRightOf = (o: { x: number; y: number }): number | undefined => {
    let low: number | undefined;
    for (const q of transformerOut) if (q && q.x >= o.x - 0.5 && q.bottom > o.y + TAP_OFFSET - 2) low = Math.max(low ?? -Infinity, q.bottom);
    return low;
  };
  /** 置いた並列の機器の、下の出口の位置（「役割:何件目」ごと） */
  const placedByUnit = new Map<string, { x: number; exitY: number }>();
  /** 開閉器（役割:何件目）の二次側から出る並びの、縦線の位置 */
  const stackXOf = new Map<string, number>();
  /** 並列の機器の列の、いちばん左の位置 */
  let laneMinX = SPINE;
  /** 別のエリアへ出す線の並びがあるか（結線せずに置くものは、その並びの縦線に当たらないよう、左へ寄せる） */
  let hasLinkOut = false;
  /** 低圧の回線が下へ出ている変圧器（0始まり）。送り出しの線の、つなぎ方に使う */
  let trWithLv: Map<number, number[]> = new Map();
  /** 接地コンデンサ（GSC）だけを、右へ分けて置いた変圧器と、分かれる点（この変圧器の二次側からは、送り出しの線を、まっすぐ下へ下ろせる） */
  const gscBranch = new Map<number, { x: number; y: number }>();
  /** 下の出口を決めていない変圧器（三巻線変圧器）の番号（0始まり） */
  const transformerNoOut = new Set<number>();

  /**
   * 低圧の回線（feeder）の列どうしの間隔。ふつうは LANE_GAP。
   * 電動機の列は、記号の右横に文字（始動方式・ケーブルの注記）を書くので、文字が、隣の列の記号に触れないよう、間隔を広げる。
   * laneIds：同じ変圧器の下にぶら下がる列の番号（小さい順）。返すのは、隣り合う列どうしの間隔
   */
  const feederLaneGaps = (laneIds: number[]): number[] => {
    const inLane = (lane: number) => items.filter((f) => f.kind === 'feeder' && (f.lane ?? 0) === lane && findSymbol(f.symbolId));
    const rightExtent = (lane: number): number =>
      Math.max(0, ...inLane(lane).filter((f) => (f.role.startsWith('motor') || f.role === 'battery-pcs' || f.role.startsWith('pcs')) && f.label.length > 0).map((f) => getSymbol(f.symbolId).box.w / 2 + LABEL_GAP + labelWidth(f.label)));
    const halfWidth = (lane: number): number => Math.max(12, ...inLane(lane).map((f) => getSymbol(f.symbolId).box.w / 2));
    // PCSの文字（容量・台数・合計）は、記号の右に書く（右隣の列の記号に、かからないよう、上の rightExtent で広げる）。また、記号の左に書くことがある。左隣の列の、記号と文字（右に書く）に、触れないよう、間隔を広げる
    // （縮小のとき、文字の枠が重なっていると、近づきすぎて、文字が記号にかかってしまうため。重ならないように、余裕を足す）
    const leftExtent = (lane: number): number =>
      Math.max(0, ...inLane(lane).filter((f) => f.role.startsWith('pcs') && f.label.length > 0).map((f) => getSymbol(f.symbolId).box.w / 2 + 1 + labelWidth(f.label)));
    const rightFull = (lane: number): number =>
      Math.max(12, ...inLane(lane).map((f) => getSymbol(f.symbolId).box.w / 2 + (f.label.length > 0 ? LABEL_GAP + labelWidth(f.label) : 0)));
    return laneIds.slice(1).map((id, k) =>
      Math.max(LANE_GAP, rightExtent(laneIds[k]!) + halfWidth(id) + 16, leftExtent(id) > 0 ? rightFull(laneIds[k]!) + leftExtent(id) + 6 : 0),
    );
  };

  /** 高圧母線を引き、変圧器や高圧進相設備をそこから下へ並列にぶら下げる */
  function drawParallelSection(): void {
    if (parallels.length === 0) return;

    const lanes = [...new Set(parallels.map((p) => p.lane ?? 0))].sort((a, b) => a - b);
    // 母線ではなく、ほかの列の開閉器の二次側から分かれて出る列（第18弾 F-②）：分かれる元が、この区画にあるものだけ
    const unitKey = (p: PlacedItem) => `${p.role}:${p.unit ?? 0}`;
    const hereKeys = new Set(parallels.map(unitKey));
    const feedOf = new Map<number, string>();
    for (const p of parallels) if (p.feedFrom && hereKeys.has(p.feedFrom) && !feedOf.has(p.lane ?? 0)) feedOf.set(p.lane ?? 0, p.feedFrom);
    const rootLanes = lanes.filter((l) => !feedOf.has(l));
    // ほかの機器の開閉器の二次側から、別のエリアへ出す線の、並び（開閉器・ケーブル端末）を置く位置：
    // 同じ開閉器の列から分かれて出る列のうち、より低い位置の開閉器から分かれる列の、さらに右（それより高い位置の開閉器から分かれる列の手前）。
    // 横に出る線が、ほかの列の縦の線と交わらない（低い所から出る線ほど、元の列の近く）。置く場所の分だけ、列のあいだを広げる
    const laneOfUnit = new Map(parallels.map((p) => [unitKey(p), p.lane ?? 0]));
    const parentLane = new Map<number, number>();
    for (const [l, key] of feedOf) {
      const pl = laneOfUnit.get(key);
      if (pl !== undefined) parentLane.set(l, pl);
    }
    const childOf = (l: number, anc: number): number | undefined => {
      let c = l;
      for (let n = 0; n < 20 && parentLane.has(c); n++) {
        const up = parentLane.get(c)!;
        if (up === anc) return c;
        c = up;
      }
      return undefined;
    };
    const rowOfUnit = new Map(parallels.map((p) => [unitKey(p), p.row ?? 0]));
    /** 開閉器（役割:何件目）の二次側から出る並びを、どの列のすぐ右に置くか */
    const outAfter = new Map<string, number>();
    const outCount = new Map<number, number>();
    const outNum = new Map<string, number>();
    for (const p of parallels.filter((x) => x.linkOut)) {
      const l0 = p.lane ?? 0;
      let cur = l0;
      for (const l of lanes.filter((x) => x > l0)) {
        const child = childOf(l, l0);
        if (child === undefined) break;
        if ((rowOfUnit.get(feedOf.get(child) ?? '') ?? 0) > (p.row ?? 0)) cur = l;
        else break;
      }
      outAfter.set(unitKey(p), cur);
      outCount.set(cur, (outCount.get(cur) ?? 0) + (p.linkOut ?? 1));
      outNum.set(unitKey(p), p.linkOut ?? 1);
    }
    // 直前の分岐（試験端子・OCR・ZPDなど）の下端より下に引く。母線を描くときは、さらに余裕を持たせる
    const before = started ? pendingGap : GAP;
    const busY = spineY + (lanes.length > 1 ? Math.max(before + 8, BUS_CLEAR) : before);
    // 1列しかないときは母線を描かず、主回路をそのまま下ろす（1台だけの図面を変えないため）
    /*
     * 変圧器の列と列の間隔。ふつうは PARALLEL_GAP。
     * 変圧器の下に低圧の回線が2本以上ぶら下がる（蓄電池と補助変圧器など）ときは、隣の変圧器の下の回線と
     * 文字が重ならないよう、そのぶん間隔を広げる。回線が少なければ、これまでどおり
     */
    const trCount = parallels.filter((p) => p.role === 'transformer').length;
    const feederLanes = new Map<number, Set<number>>();
    for (const f of items) {
      if (f.kind !== 'feeder' || !findSymbol(f.symbolId)) continue;
      const n = Number(f.props?.transformer ?? 1);
      const t = Math.min(Math.max(1, Number.isFinite(n) ? n : 1), Math.max(1, trCount)) - 1;
      const set = feederLanes.get(t) ?? new Set<number>();
      set.add(f.lane ?? 0);
      feederLanes.set(t, set);
    }
    /** その列の変圧器の下にぶら下がる回線の列が、横に占める幅 */
    const spanUnder = (lane: number): number => {
      const tr = parallels.find((p) => p.lane === lane && p.role === 'transformer');
      const set = tr ? feederLanes.get(tr.unit ?? 0) : undefined;
      return set ? feederLaneGaps([...set].sort((a, b) => a - b)).reduce((a, b) => a + b, 0) : 0;
    };
    /**
     * 変圧器の下にぶら下がる回線の、変圧器の縦線からの、右（左）へのはみ出し（記号と文字）。回線が無ければ 0。
     * 隣どうしの変圧器の下に、どちらも回線があるとき、左の変圧器の回線の文字（右に書く）が、右の変圧器の回線の記号・文字に、かからないようにする（全体の再検査 26）
     */
    const feederOverhang = (lane: number, side: 'left' | 'right'): number => {
      const tr = parallels.find((p) => p.lane === lane && p.role === 'transformer');
      const set = tr ? feederLanes.get(tr.unit ?? 0) : undefined;
      if (!set || set.size === 0) return 0;
      const ids = [...set].sort((a, b) => a - b);
      const inL = (l: number) => items.filter((f) => f.kind === 'feeder' && (f.lane ?? 0) === l && findSymbol(f.symbolId));
      const half = spanUnder(lane) / 2;
      // 列の2つ目以降の記号の文字は、記号の下に、中央そろえで書く（電動機・蓄電池ユニットは、右横）
      const below = (f: PlacedItem, i: number) => i > 0 && !f.role.startsWith('motor') && f.role !== 'battery';
      if (side === 'right') {
        return half + Math.max(12, ...inL(ids.at(-1)!).map((f, i) => getSymbol(f.symbolId).box.w / 2 + (f.label.length === 0 ? 0 : below(f, i) ? Math.max(0, labelWidth(f.label) / 2 - getSymbol(f.symbolId).box.w / 2) : LABEL_GAP + labelWidth(f.label))));
      }
      // 左：記号の半分の幅（下に書く文字は、その半分）
      return half + Math.max(12, ...inL(ids[0]!).map((f, i) => Math.max(getSymbol(f.symbolId).box.w / 2, below(f, i) ? labelWidth(f.label) / 2 : 0)));
    };
    const feederNeed = (a: number, b: number): number => {
      const r = feederOverhang(a, 'right');
      const l = feederOverhang(b, 'left');
      return r > 0 && l > 0 ? r + l + 16 : 0;
    };
    /** 送り出しの並びを、その列の右に置くときの、列からの距離。変圧器の下に、低圧の回線が並ぶ列は、その幅と文字をよける */
    const devOffsetOf = (lane: number): number => Math.max(DEV_STACK_OFFSET, spanUnder(lane) / 2 + 130);
    /** 列の右に、VT（PF付）の分岐を置くときの、列からの広さ（PF・VT・文字の幅。隣の列にかからないように） */
    const vtBranchNeed = (lane: number): number => {
      const vt = items.find((i) => i.kind === 'lane-branch' && i.lane === lane && /(^|:)trg?-vt$/.test(i.role));
      if (!vt) return 0;
      const vd = findSymbol(vt.symbolId);
      const pf = findSymbol('pf');
      if (!vd || !pf) return 0;
      const pfLabel = items.find((i) => i.kind === 'lane-branch' && i.lane === lane && /(^|:)trg?-vt-pf$/.test(i.role))?.label ?? [];
      return BRANCH_OFFSET + pf.box.h + 14 + vd.box.w + LABEL_GAP + labelWidth([...pfLabel, ...vt.label]) + 40;
    };
    /** 変圧器をまとめて受ける回路の、OCR・GRの列の左の端（列からの距離）：CT・ZCTの二次側の右（試験端子があれば、その右）。VTの分岐があれば、その文字の右 */
    const trgRelayLeft = (lane: number, vtNeed: number): number => {
      const has = (re: RegExp) => items.some((i) => i.kind === 'lane-branch' && i.lane === lane && re.test(i.role));
      const secOff = (id: string) => {
        const d = getSymbol(id);
        const a = portOf(d, 'in');
        const b = portOf(d, 'sec');
        return a && b ? b.x - a.x : d.box.w / 2;
      };
      const ttW = getSymbol('test-terminal').box.w + LANE_OCR_GAP;
      const ocrLeft = has(/(^|:)trg-ocr$/) ? secOff('ct') + LANE_OCR_GAP + (has(/(^|:)trg-ocr-tt$/) ? ttW : 0) : 0;
      const grLeft = has(/(^|:)trg-gr$/) ? secOff('zct') + LANE_OCR_GAP + (has(/(^|:)trg-gr-tt$/) ? ttW : 0) : 0;
      return Math.max(ocrLeft, grLeft, vtNeed > 0 ? vtNeed - 40 + 10 : 0);
    };
    /** 列の右に、変圧器の手前のVCBのOCR・TCを置くときの、列からの広さ（第24弾 項目3）。VTの分岐もあれば、OCRの列は、その右 */
    const laneBranchNeed = (lane: number): number => Math.max(startSrNeed(lane), laneRelayNeed(lane));
    /** リアクトル始動の電動機の列：開閉器の右に、始動用のリアクトル（並列）と、その文字を置く広さ */
    const startSrNeed = (lane: number): number => {
      const sr = items.find((i) => i.kind === 'lane-branch' && i.lane === lane && /(^|:)motor-start-sr$/.test(i.role));
      return sr ? START_SR_OFFSET + getSymbol('sr').box.w + LABEL_GAP + labelWidth(sr.label) + 40 : 0;
    };
    const laneRelayNeed = (lane: number): number => {
      const vtNeed = vtBranchNeed(lane);
      // 変圧器をまとめて受ける回路（第24弾 項目4）：OCR・GRの列（試験端子のぶんも）と、TC・GRからTCへの線のぶん
      const trgRel = items.filter((i) => i.kind === 'lane-branch' && i.lane === lane && /(^|:)trg-(ocr|gr)$/.test(i.role));
      if (trgRel.length > 0) return Math.max(vtNeed, trgRelayLeft(lane, vtNeed) + getSymbol('relay-ocr').box.w + LANE_OCR_GAP + 40);
      const ocr = items.find((i) => i.kind === 'lane-branch' && i.lane === lane && i.role.endsWith('tr-ocr'));
      if (!ocr) return vtNeed;
      const tt = items.some((i) => i.kind === 'lane-branch' && i.lane === lane && i.role.endsWith('tr-ocr-tt'));
      const ct = getSymbol('ct');
      const cIn = portOf(ct, 'in');
      const cSec = portOf(ct, 'sec');
      const secOff = cIn && cSec ? cSec.x - cIn.x : ct.box.w / 2;
      const natural = secOff + LANE_OCR_GAP + (tt ? getSymbol('test-terminal').box.w + LANE_OCR_GAP : 0);
      const ocrLeft = Math.max(natural, vtNeed > 0 ? vtNeed - 40 + 10 - getSymbol('relay-ocr').box.w / 2 : 0);
      return Math.max(vtNeed, ocrLeft + getSymbol('relay-ocr').box.w + 40);
    };
    /**
     * 幅の広い記号（並行運転の変圧器など、幅 100 を超えるもの）がある列は、記号の幅と、右に書く文字の幅のぶん、隣の列との間を空ける。
     * ふつうの記号だけの列は、これまでどおり（PARALLEL_GAP で足りる）。最終デバッグ第3回 乱1
     */
    const widestIn = (lane: number) => Math.max(0, ...parallels.filter((p) => p.lane === lane).map((p) => findSymbol(p.symbolId)?.box.w ?? 0));
    const wideNeed = (a: number, b: number): number => {
      const wa = widestIn(a);
      const wb = widestIn(b);
      if (wa <= 100 && wb <= 100) return 0;
      const labelA = Math.max(0, ...parallels.filter((p) => p.lane === a).map((p) => labelWidth(p.label)));
      return wa / 2 + LABEL_GAP + labelA + wb / 2 + 16;
    };
    const colX: number[] = [0];
    for (let j = 1; j < lanes.length; j++) {
      const widen = Math.max(LANE_GAP + spanUnder(lanes[j - 1]!) / 2 + spanUnder(lanes[j]!) / 2, wideNeed(lanes[j - 1]!, lanes[j]!), feederNeed(lanes[j - 1]!, lanes[j]!));
      // この列の開閉器の二次側から、別のエリアへ線を出すとき：すぐ右に、送り出しの並びを置く広さを空ける
      const linkOut = outCount.has(lanes[j - 1]!) ? devOffsetOf(lanes[j - 1]!) + DEV_STACK_WIDTH * outCount.get(lanes[j - 1]!)! : 0;
      colX.push(colX[j - 1]! + Math.max(PARALLEL_GAP, widen, linkOut, laneBranchNeed(lanes[j - 1]!)));
    }
    // 横の位置は、母線から出る列（root）の真ん中を、主回路の縦線にそろえる（分かれて出る列は、元の列の右に並ぶ）
    const rootX0 = colX[lanes.indexOf(rootLanes[0]!)] ?? 0;
    const rootX1 = colX[lanes.indexOf(rootLanes.at(-1)!)] ?? 0;
    const colCenter = feedOf.size === 0 ? ((colX[0] ?? 0) + (colX.at(-1) ?? 0)) / 2 : (rootX0 + rootX1) / 2;
    const laneX = (lane: number) => (lanes.length <= 1 ? SPINE : SPINE + (colX[lanes.indexOf(lane)] ?? 0) - colCenter);

    laneMinX = Math.min(...lanes.map((l) => laneX(l)));
    hasLinkOut = outAfter.size > 0;
    // 送り出しの並びの縦線の位置：置く列の、すぐ右（同じ列の右に、2つ以上置くときは、幅ずつ右へ）
    const nth = new Map<number, number>();
    // 低い位置の開閉器から出る並びほど、列の近くに（横に出る線が、ほかの並びの縦線と交わらない）
    for (const [key, after] of [...outAfter].sort((a, b) => (rowOfUnit.get(b[0]) ?? 0) - (rowOfUnit.get(a[0]) ?? 0))) {
      const i = nth.get(after) ?? 0;
      nth.set(after, i + (outNum.get(key) ?? 1));
      stackXOf.set(key, laneX(after) + devOffsetOf(after) + i * DEV_STACK_WIDTH);
    }
    busInfo = { x: rootLanes.length > 1 ? laneX(rootLanes.at(-1)!) : SPINE, y: busY, xl: rootLanes.length > 1 ? laneX(rootLanes[0]!) : SPINE };
    wires.push({ x1: SPINE, y1: spineY, x2: SPINE, y2: busY, dashed: pendingDashed });
    if (rootLanes.length > 1) {
      wires.push({ x1: laneX(rootLanes[0]!), y1: busY, x2: laneX(rootLanes.at(-1)!), y2: busY });
    }
    pendingDashed = false;

    /*
     * 列ごとに上から詰めるのではなく、「段」で揃える。
     * 変圧器は変圧器で、コンデンサはコンデンサで、どの列でも同じ高さに来る。
     * PCやLBSが無い列は、その段を空けたまま母線からの線を長く引く。
     */
    /*
     * 変圧器などの手前に入る開閉器（PC・LBS）が、その列に1つしかないときは、PCの段にそろえる。
     * PCとLBSが混ざっていると、LBSだけが下（変圧器寄り）に来てしまい、横に並ぶほかの列と高さが合わなくなるため。
     * 2つ入る列（PC→LBS）と、VCSが続く列（LBS→VCS）は、これまでどおりの段にする。
     */
    const switchRowOverride = new Map<PlacedItem, number>();
    for (const lane of lanes) {
      const inLane = parallels.filter((p) => (p.lane ?? 0) === lane);
      const front = inLane.filter((p) => p.row === ROW.pc || p.row === ROW.lbs);
      const hasVcs = inLane.some((p) => p.row === ROW.vcs);
      if (front.length === 1 && front[0]!.row === ROW.lbs && !hasVcs) switchRowOverride.set(front[0]!, ROW.pc);
      // DSだけの列も、PCの段にそろえる（DSのあとに、PC・LBSなどが続く列は、そのまま）
      // 変圧器の手前のVCSだけの列（PC・LBS・DSが無い）も、PCの段にそろえる
      const tv = inLane.filter((p) => p.role === 'tr-vcs');
      if (tv.length === 1 && front.length === 0 && !inLane.some((p) => p.row === ROW.ds)) switchRowOverride.set(tv[0]!, ROW.pc);
      const ds = inLane.filter((p) => p.row === ROW.ds);
      if (ds.length === 1 && front.length === 0 && !hasVcs) switchRowOverride.set(ds[0]!, ROW.pc);
    }
    const rowOf = (p: PlacedItem) => switchRowOverride.get(p) ?? p.row ?? ROW_COUNT - 1;
    /*
     * 変圧器の横のVT（PF付）が、列の最初の機器（CT・変圧器）の真上で分かれるとき（手前に開閉器が無い）：
     * そのままだと、分かれる位置が母線（分かれて出る列は、元からの横の線）に近すぎて、横の線がVT・PFを突き抜ける。
     * その機器の上だけ、間を広げる（分かれる位置は、間の真ん中。第24弾の続き B）
     */
    const vtPfDef = findSymbol('pf');
    const vtDef = findSymbol('vt');
    const VT_TAP_GAP = 2 * (Math.max(vtPfDef?.box.w ?? 40, vtDef?.box.h ?? 30) / 2 + 6);
    const vtTapFirst = new Set<PlacedItem>();
    for (const lb of items) {
      if (lb.kind !== 'lane-branch' || !/(^|:)tr-vt-pf$/.test(lb.role)) continue;
      const inLane = parallels.filter((p) => (p.lane ?? 0) === (lb.lane ?? 0)).sort((a, b) => rowOf(a) - rowOf(b));
      const next = inLane.find((p) => /(^|:)tr-ct$/.test(p.role) && (p.unit ?? 0) === (lb.unit ?? 0)) ?? inLane.find((p) => p.role === 'transformer' && (p.unit ?? 0) === (lb.unit ?? 0));
      if (next && inLane[0] === next) vtTapFirst.add(next);
    }
    // 変圧器をまとめて受ける回路（第24弾 項目4）も同じ：DS・上のZCTが無く、VTがVCB（無ければCT・下のZCT）の真上で分かれるとき、母線から離す（全体の再検査 23）
    for (const lb of items) {
      if (lb.kind !== 'lane-branch' || !/(^|:)trg-vt-pf$/.test(lb.role)) continue;
      const base = lb.role.replace(/trg-vt-pf$/, '');
      const inLane = parallels.filter((p) => (p.lane ?? 0) === (lb.lane ?? 0)).sort((a, b) => rowOf(a) - rowOf(b));
      const own = (k: string) => inLane.find((p) => p.role === `${base}trg-${k}` && (p.unit ?? 0) === (lb.unit ?? 0));
      const next = own('vcb') ?? own('ct') ?? own('zct-bot');
      if (next && inLane[0] === next) vtTapFirst.add(next);
    }
    const rowHeight = Array.from({ length: ROW_COUNT }, () => 0);
    for (const p of parallels) {
      const def = findSymbol(p.symbolId);
      if (!def) continue;
      const r = rowOf(p);
      // 分かれて出る列は、上から順に積むので、段の高さには数えない（機器の段だけ、ほかの列と高さをそろえる）
      if (feedOf.has(p.lane ?? 0) && r !== ROW.main) continue;
      rowHeight[r] = Math.max(rowHeight[r]!, def.box.h);
    }
    // 誰も使わない段は詰める（1台だけの図面を無駄に縦長にしないため）
    const rowTop = Array.from({ length: ROW_COUNT }, () => busY);
    let cursor = busY;
    let firstRow = true;
    for (let r = 0; r < ROW_COUNT; r++) {
      if (rowHeight[r] === 0) {
        rowTop[r] = cursor;
        continue;
      }
      // いちばん上の段に、母線のすぐ下でVTが分かれる機器があるときは、その段の上の間を広げる
      const wide = firstRow && [...vtTapFirst].some((p) => !feedOf.has(p.lane ?? 0) && rowOf(p) === r);
      firstRow = false;
      cursor += wide ? VT_TAP_GAP : GAP;
      rowTop[r] = cursor;
      cursor += rowHeight[r]!;
    }

    let deepest = busY;
    /** 置いた機器の、下の出口の位置（分かれて出る列の、分かれる元になる）と、元ごとの、横の線をここまで引いた、右の端 */
    const feedReach = new Map<string, number>();
    for (const lane of lanes) {
      let ly = busY;
      const inLane = parallels
        .filter((p) => (p.lane ?? 0) === lane)
        .sort((a, b) => rowOf(a) - rowOf(b));
      let prevDashed = false;
      // 分かれて出る列：元の開閉器の二次側の高さから、横に線を引いて、この列の頭につなぐ
      const feedKey = feedOf.get(lane);
      const feedSrc = feedKey ? placedByUnit.get(feedKey) : undefined;
      if (feedKey && feedSrc) {
        ly = feedSrc.exitY;
        const reach = feedReach.get(feedKey) ?? feedSrc.x;
        if (laneX(lane) > reach + 0.01) wires.push({ x1: reach, y1: ly, x2: laneX(lane), y2: ly });
        feedReach.set(feedKey, Math.max(reach, laneX(lane)));
      }
      const fed = !!(feedKey && feedSrc);
      for (const item of inLane) {
        const def = getSymbol(item.symbolId);
        // 電動機のケーブルの、向かい側の端末は、180°回して、頂点をケーブル側（上）に向ける
        const rot = isCableSiteRole(item.role) ? 180 : 0;
        const inP = portOf(def, 'in') ?? def.ports[0]!;
        const outP = portOf(def, 'out', 'sec');
        const entry = rot === 180 && outP ? { x: flip(def, outP.x, outP.y, rot)[0], y: flip(def, outP.x, outP.y, rot)[1] } : inP;
        const exit = rot === 180 ? { x: flip(def, inP.x, inP.y, rot)[0], y: flip(def, inP.x, inP.y, rot)[1] } : outP;
        // 分かれて出る列は、元の開閉器の二次側から、上から順に積む（機器の段だけ、ほかの列とそろえる）
        const gapAbove = vtTapFirst.has(item) ? VT_TAP_GAP : GAP;
        const top = fed ? (rowOf(item) === ROW.main ? Math.max(ly + gapAbove, rowTop[ROW.main]!) : ly + gapAbove) : rowTop[rowOf(item)]!;
        // VTが分かれる位置（この機器の上の、間の真ん中）。手前に開閉器が無いときは、母線（元からの横の線）から離す
        if (vtTapFirst.has(item)) vtTapY.set(item.id, (ly + top) / 2);
        const x = laneX(lane) - entry.x;
        const yy = top - entry.y;
        wires.push({ x1: laneX(lane), y1: ly, x2: laneX(lane), y2: top, ...(prevDashed ? { dashed: true } : {}) });
        add(item, def, x, yy, rot, 'right');
        prevDashed = item.dashedAfter === true;
        ly = exit ? yy + exit.y : yy + def.box.h;
        // 変圧器をまとめて受ける回路（第24弾 項目4）の、いちばん下の機器：そこから変圧器へ分かれる横の線は、CTの文字（二次側の線の下に書く）の下を通す
        if (item === inLane.at(-1) && /(^|:)trg-/.test(item.role) && [...feedOf.values()].includes(unitKey(item))) {
          const drop = /(^|:)trg-ct$/.test(item.role) ? Math.max(GAP, item.label.length * LABEL_LINE + 12) : GAP;
          wires.push({ x1: laneX(lane), y1: ly, x2: laneX(lane), y2: ly + drop });
          ly += drop;
        }
        placedByUnit.set(unitKey(item), { x: laneX(lane), exitY: ly });
        if (item.role === 'transformer') {
          transformerOut[item.unit ?? 0] = { x: laneX(lane), y: ly, bottom: Math.max(ly, yy + def.box.h) };
          // 三巻線変圧器のように、下の出口が決まっていないものは、下にぶら下げる回線を線でつながない
          if (!exit) transformerNoOut.add(item.unit ?? 0);
        }
      }
      // 低圧の回線は、1台目の変圧器の真下から出す（変圧器をまとめて受ける回路の列は、変圧器の列ではないので、変圧器のある最初の列。無ければ、いちばん左の列）
      if (lane === (lanes.find((l) => parallels.some((p) => (p.lane ?? 0) === l && p.role === 'transformer')) ?? lanes[0])) {
        feederAnchorX = laneX(lane);
        feederAnchorY = ly;
      }
      deepest = Math.max(deepest, ly);
    }
    spineY = deepest;
    started = true;
    pendingGap = GAP;
    lastBranch = null;
  }

  // トリップコイルがつながる継電器（OCR）。コイルは主回路から離して置くので、
  // OCRも同じ位置まで右へ寄せて置き、コイルからOCRへの線が曲がらず、まっすぐ降りるようにする
  // トリップコイルへつながるOCR（コイルの真下に寄せて置く対象）。DGR・GRは、含めない
  const coilTargets = new Set(
    items
      .filter((i) => i.kind === 'coil')
      .flatMap((i) => i.connectFrom ?? [])
      .filter((id) => items.find((x) => x.id === id)?.symbolId === 'relay-ocr'),
  );

  /**
   * TC（トリップコイル）の列のいちばん左の位置。TCより上にある GR・DGR の右の端子から、右へ、下へ、の2本だけでTCの上の端子へ引けるよう、
   * その高さの範囲にある記号・文字の、いちばん右より、さらに右に取る（曲がりを増やさない）。
   * 上にある GR・DGR が無ければ、-Infinity。OCRの置き場所を決めるときと、TCを置くときの、両方で使う（同じ値になる）
   */
  const coilItem = items.find((i) => i.kind === 'coil');
  const groundColumnX = (): number => {
    if (!coilItem) return -Infinity;
    const breaker = coilItem.attachTo ? placed.get(coilItem.attachTo) : undefined;
    const cdef = findSymbol(coilItem.symbolId);
    const cl = cdef ? portOf(cdef, 'l') : undefined;
    const ctp = cdef ? portOf(cdef, 't') : undefined;
    const cbp = cdef ? portOf(cdef, 'b') : undefined;
    if (!breaker || !cl || !ctp || !cbp) return -Infinity;
    const symY = breaker.sym.y + breaker.def.box.h / 2 - cl.y;
    const tcTop = symY + ctp.y;
    const tcBottom = symY + cbp.y;
    let x = -Infinity;
    for (const id of coilItem.connectFrom ?? []) {
      const g = placed.get(id);
      if (!g || g.sym.symbolId === 'relay-ocr') continue;
      const gr = portOf(g.def, 'r');
      if (!gr) continue;
      const gx0 = g.sym.x + gr.x;
      const gy0 = g.sym.y + gr.y;
      if (gy0 > tcBottom + 2) continue; // TCより下にあるものは、別のつなぎ方（下の端子へ）
      let rx = gx0 + 12;
      for (const p of placed.values()) {
        if (p.sym === g.sym) continue;
        const rb = rotatedBox(p.def.box, p.sym.rotate);
        const boxes: Rect[] = [{ x0: p.sym.x + rb.dx, y0: p.sym.y + rb.dy, x1: p.sym.x + rb.dx + rb.w, y1: p.sym.y + rb.dy + rb.h }];
        if (p.sym.label.length > 0) boxes.push(labelRect(p.sym.labelAt, p.sym.label));
        for (const r of boxes) if (r.y1 > gy0 - 4 && r.y0 < tcTop && r.x1 > SPINE) rx = Math.max(rx, r.x1 + 12);
      }
      x = Math.max(x, rx);
    }
    return x;
  };

  /**
   * TCからOCRの上へ、まっすぐ降りる線（x の位置）が、途中にある記号・文字（VTの継電器・試験端子など）を突き抜けないよう、
   * 当たるものがあれば、その右へずらした x を返す（第24弾 整合チェック。CTの継電器を二次側からつなぐようにして、OCRが主回路に近づいたため）。
   * bottomY：OCRの上の端子の高さ
   */
  const coilDropClearX = (x0: number, bottomY: number): number => {
    if (!coilItem) return x0;
    const breaker = coilItem.attachTo ? placed.get(coilItem.attachTo) : undefined;
    const cdef = findSymbol(coilItem.symbolId);
    const cl = cdef ? portOf(cdef, 'l') : undefined;
    const cbp = cdef ? portOf(cdef, 'b') : undefined;
    if (!breaker || !cl || !cbp) return x0;
    const topY = breaker.sym.y + breaker.def.box.h / 2 - cl.y + cbp.y;
    const boxes: Rect[] = [];
    for (const p of placed.values()) {
      const rb = rotatedBox(p.def.box, p.sym.rotate);
      boxes.push({ x0: p.sym.x + rb.dx, y0: p.sym.y + rb.dy, x1: p.sym.x + rb.dx + rb.w, y1: p.sym.y + rb.dy + rb.h });
      if (p.sym.label.length > 0) boxes.push(labelRect(p.sym.labelAt, p.sym.label));
    }
    let x = x0;
    for (let moved = true, n = 0; moved && n < 50; n++) {
      moved = false;
      for (const r of boxes) {
        if (r.x1 <= SPINE || r.y1 <= topY + 2 || r.y0 >= bottomY - 2) continue;
        if (x > r.x0 - 24 && x < r.x1 + 4) {
          x = r.x1 + 12;
          moved = true;
        }
      }
      // 縦の線（継電器へ分かれる線など）と、近すぎて重なって見えないように
      for (const w of wires) {
        if (Math.abs(w.x1 - w.x2) > 0.5 || w.x1 <= SPINE + 1) continue;
        if (Math.max(w.y1, w.y2) <= topY + 2 || Math.min(w.y1, w.y2) >= bottomY - 2) continue;
        if (Math.abs(x - w.x1) < 10) {
          x = w.x1 + 12;
          moved = true;
        }
      }
    }
    return x;
  };

  for (const item of items) {
    const def = findSymbol(item.symbolId);
    if (!def) continue;

    // 線の合流点（記号は無い）：主回路の縦線を、少しのばして、その高さを覚える。ほかの系の線が、ここへ横から合流する
    if (item.kind === 'junction') {
      const jy = started ? spineY + Math.max(pendingGap, JUNCTION_DROP) : spineY;
      if (started) wires.push({ x1: SPINE, y1: spineY, x2: SPINE, y2: jy, dashed: pendingDashed });
      spineY = jy;
      junctionInfo = { x: SPINE, y: jy };
      started = true;
      pendingDashed = false;
      pendingGap = GAP;
      lastBranch = null;
      continue;
    }

    if (item.kind === 'feeder') {
      feeders.push(item);
      continue;
    }
    if (item.kind === 'free') {
      frees.push(item);
      continue;
    }
    if (item.kind === 'parallel') {
      // 最初の1件に出会った時点で、並列の区画をまるごと描く
      if (!parallelDrawn) {
        drawParallelSection();
        parallelDrawn = true;
      }
      continue;
    }

    /* ---- 変圧器をまとめて受ける回路（第24弾 項目4）：VT（PF付）の分岐・試験端子・OCR・GR・TC ---- */
    if (item.kind === 'lane-branch' && /(^|:)trg-(vt-pf|vt|ocr-tt|ocr|gr-tt|gr|trip-coil)$/.test(item.role)) {
      const unit = item.unit ?? 0;
      const find = (role: string) => (item.id === item.role ? placed.get(role) : placed.get(`${role}-${unit + 1}`));
      const base = item.role.replace(/trg-(vt-pf|vt|ocr-tt|ocr|gr-tt|gr|trip-coil)$/, '');
      const kind = item.role.slice(base.length + 4);
      // VT：VCB（無ければCT・下のZCT）の真上で、右へ分かれる。PFの文字は、VTの文字にまとめる（変圧器の手前のVTと同じ）
      if (kind === 'vt-pf' || kind === 'vt') {
        const isPf = kind === 'vt-pf';
        const entry = portOf(def, 'in', 'l') ?? def.ports[0]!;
        const rotate = isPf && entry.dir === 'up' && def.box.h > def.box.w ? -90 : 0;
        const rb = rotatedBox(def.box, rotate);
        const [erx, ery] = rotatedPort(def.box, entry.x, entry.y, rotate);
        if (isPf) {
          const next = find(`${base}trg-vcb`) ?? find(`${base}trg-ct`) ?? find(`${base}trg-zct-bot`);
          const nIn = next ? portOf(next.def, 'in') : undefined;
          if (!next || !nIn) continue;
          const lx = next.sym.x + nIn.x;
          const tapY = vtTapY.get(next.sym.id) ?? next.sym.y + nIn.y - GAP / 2;
          const x = lx + BRANCH_OFFSET - rb.dx;
          wires.push({ x1: lx, y1: tapY, x2: x + erx, y2: tapY });
          const sym = add(item, def, x, tapY - ery, rotate, 'right');
          laneBranch.set(`${item.role}:${unit}`, { sym, def });
        } else {
          const pf = laneBranch.get(`${item.role}-pf:${unit}`);
          if (!pf) continue;
          const pOut = portOf(pf.def, 'out', 'sec') ?? pf.def.ports[pf.def.ports.length - 1]!;
          const pr = rotatedPort(pf.def.box, pOut.x, pOut.y, pf.sym.rotate);
          const px = pf.sym.x + pr[0]!;
          const tapY = pf.sym.y + pr[1]!;
          const x = px + 14 - rb.dx;
          wires.push({ x1: px, y1: tapY, x2: x + erx, y2: tapY });
          const sym = add(item, def, x, tapY - ery, rotate, 'right');
          sym.label = [...pf.sym.label, ...sym.label];
          pf.sym.label = [];
          sym.labelAt = { x: sym.x + rb.dx + rb.w + LABEL_GAP, y: sym.y + rb.dy + 10, anchor: 'start' };
        }
        continue;
      }
      // 継電器の列の左の端：CT・ZCTの二次側の右（試験端子があれば、その右）。VTの文字があれば、その右。OCRとGRは、同じ列（縦にそろえる）
      const ct = find(`${base}trg-ct`);
      const zct = find(`${base}trg-zct-top`) ?? find(`${base}trg-zct-bot`);
      const vt = find(`${base}trg-vt`);
      const lane0 = ct ?? zct;
      const lIn = lane0 ? portOf(lane0.def, 'in') : undefined;
      if (!lane0 || !lIn) continue;
      const lx = lane0.sym.x + lIn.x;
      const ttW = getSymbol('test-terminal').box.w + LANE_OCR_GAP;
      const has = (k: string) => items.some((i) => i.kind === 'lane-branch' && i.lane === item.lane && i.role === `${base}trg-${k}`);
      const secOf = (s?: { sym: PlacedSymbol; def: SymbolDef }) => {
        const sp = s ? portOf(s.def, 'sec') : undefined;
        return s && sp ? { x: s.sym.x + sp.x, y: s.sym.y + sp.y } : undefined;
      };
      const cSec = secOf(ct);
      const zSec = secOf(zct);
      const vtRight = vt ? vt.sym.x + vt.def.box.w + LABEL_GAP + labelWidth(vt.sym.label) + 10 : -Infinity;
      const relayW = getSymbol('relay-ocr').box.w;
      const colLeft = Math.max(
        has('ocr') && cSec ? cSec.x + LANE_OCR_GAP + (has('ocr-tt') ? ttW : 0) : -Infinity,
        has('gr') && zSec ? zSec.x + LANE_OCR_GAP + (has('gr-tt') ? ttW : 0) : -Infinity,
        vtRight - relayW / 2,
        lx,
      );
      if (kind === 'ocr-tt' || kind === 'gr-tt') {
        const sec = kind === 'ocr-tt' ? cSec : zSec;
        if (!sec) continue;
        const l = portOf(def, 'in') ?? def.ports[0]!;
        const x = sec.x + LANE_OCR_GAP - l.x;
        wires.push({ x1: sec.x, y1: sec.y, x2: x + l.x, y2: sec.y });
        add(item, def, x, sec.y - l.y, 0, 'right');
        continue;
      }
      if (kind === 'ocr' || kind === 'gr') {
        const sec = kind === 'ocr' ? cSec : zSec;
        if (!sec) continue;
        const tt = find(`${base}trg-${kind}-tt`);
        const ttOut = tt ? portOf(tt.def, 'out') : undefined;
        const fromX = tt && ttOut ? tt.sym.x + ttOut.x : sec.x;
        const l = portOf(def, 'l')!;
        wires.push({ x1: fromX, y1: sec.y, x2: colLeft + l.x, y2: sec.y });
        add(item, def, colLeft - l.x, sec.y - l.y, 0, 'right');
        // CTの文字は、右の、二次側の引出線の下に書く（線・試験端子・OCRにかからない）
        if (kind === 'ocr' && ct) ct.sym.labelAt = { x: ct.sym.labelAt.x, y: sec.y + 22, anchor: 'start' };
        continue;
      }
      // TC：VCBの真ん中の高さで、継電器の列の真上。VCBの真ん中から、点線で連動。
      // OCR：TCの下へ、まっすぐ。GR（TCより下）：右へ出て、上へ、OCRからTCへの線に合流（OCRが無ければ、GRの上からTCの下へ）。
      // GR（TCより上。ZCTがDSの電源側）：右へ出て、下へ、左へ、TCの上へ
      const vcb = find(`${base}trg-vcb`);
      const cl = portOf(def, 'l');
      const cb = portOf(def, 'b');
      const ctp = portOf(def, 't');
      if (!vcb || !cl || !cb || !ctp) continue;
      const topX = colLeft + relayW / 2;
      const bIn = portOf(vcb.def, 'in');
      const linkY = vcb.sym.y + vcb.def.box.h / 2;
      const linkX = vcb.sym.x + dashedStartX(vcb.def, bIn ? bIn.x : vcb.def.box.w / 2, vcb.def.box.h / 2);
      keepLabelAbove(vcb.sym, linkY);
      const sym = add(item, def, topX - cb.x, linkY - cl.y, 0, 'right');
      wires.push({ x1: linkX, y1: linkY, x2: sym.x + cl.x, y2: linkY, dashed: true });
      const tcBottom = sym.y + cb.y;
      const tcTop = sym.y + ctp.y;
      const ocr = find(`${base}trg-ocr`);
      const gr = find(`${base}trg-gr`);
      const topOf = (r: { sym: PlacedSymbol; def: SymbolDef }) => r.sym.y + portOf(r.def, 'top')!.y;
      if (ocr) wires.push({ x1: topX, y1: tcBottom, x2: topX, y2: topOf(ocr) });
      if (gr) {
        const gr0 = portOf(gr.def, 'r')!;
        const rx = gr.sym.x + gr0.x;
        const ry = gr.sym.y + gr0.y;
        const outX = rx + LANE_OCR_GAP;
        if (ry > tcBottom) {
          if (ocr) {
            const joinY = (tcBottom + topOf(ocr)) / 2;
            wires.push({ x1: rx, y1: ry, x2: outX, y2: ry }, { x1: outX, y1: ry, x2: outX, y2: joinY }, { x1: outX, y1: joinY, x2: topX, y2: joinY });
          } else wires.push({ x1: topX, y1: tcBottom, x2: topX, y2: topOf(gr) });
        } else {
          const midY = tcTop - GAP / 2;
          wires.push({ x1: rx, y1: ry, x2: outX, y2: ry }, { x1: outX, y1: ry, x2: outX, y2: midY }, { x1: outX, y1: midY, x2: topX, y2: midY }, { x1: topX, y1: midY, x2: topX, y2: tcTop });
        }
      }
      continue;
    }

    /* ---- 変圧器の手前のVCBの、試験端子・OCR・TC（第24弾 項目3）。CTの二次側（右）→ 試験端子 → OCR。OCRの上 → TC。TCは、VCBと点線で連動 ---- */
    if (item.kind === 'lane-branch' && /tr-(ocr-tt|ocr|trip-coil)$/.test(item.role)) {
      const unit = item.unit ?? 0;
      const find = (role: string) => (item.id === item.role ? placed.get(role) : placed.get(`${role}-${unit + 1}`));
      const base = item.role.replace(/tr-(ocr-tt|ocr|trip-coil)$/, '');
      const ct = find(`${base}tr-ct`);
      const cSec = ct ? portOf(ct.def, 'sec') : undefined;
      if (!ct || !cSec) continue;
      const secX = ct.sym.x + cSec.x;
      const secY = ct.sym.y + cSec.y;
      if (item.role.endsWith('tr-ocr-tt')) {
        const l = portOf(def, 'in') ?? def.ports[0]!;
        const x = secX + LANE_OCR_GAP - l.x;
        wires.push({ x1: secX, y1: secY, x2: x + l.x, y2: secY });
        add(item, def, x, secY - l.y, 0, 'right');
        continue;
      }
      if (item.role.endsWith('tr-ocr')) {
        const tt = find(`${base}tr-ocr-tt`);
        const ttOut = tt ? portOf(tt.def, 'out') : undefined;
        const fromX = tt && ttOut ? tt.sym.x + ttOut.x : secX;
        const l = portOf(def, 'l')!;
        // VTの分岐が同じ列にあるときは、OCRの上の線が、VT・PF・文字にかからないよう、その右に置く
        const vt = find(`${base}tr-vt`);
        const vtRight = vt ? vt.sym.x + vt.def.box.w + LABEL_GAP + labelWidth(vt.sym.label) : -Infinity;
        const left = Math.max(fromX + LANE_OCR_GAP, vtRight + 10 - def.box.w / 2);
        wires.push({ x1: fromX, y1: secY, x2: left + l.x, y2: secY });
        add(item, def, left - l.x, secY - l.y, 0, 'right');
        // CTの文字は、右の、二次側の引出線の下に書く（線・試験端子・OCRにかからない）
        ct.sym.labelAt = { x: ct.sym.labelAt.x, y: ct.sym.y + cSec.y + 22, anchor: 'start' };
        continue;
      }
      // TC：VCBの真ん中の高さで、OCRの真上。VCBの真ん中から、点線で連動。TCの下から、OCRの上へ
      const vcb = find(`${base}tr-vcb`);
      const ocr = find(`${base}tr-ocr`);
      const top = ocr ? portOf(ocr.def, 'top') : undefined;
      const cl = portOf(def, 'l');
      const cb = portOf(def, 'b');
      if (!vcb || !ocr || !top || !cl || !cb) continue;
      const ocrX = ocr.sym.x + top.x;
      const ocrY = ocr.sym.y + top.y;
      const bIn = portOf(vcb.def, 'in');
      const linkY = vcb.sym.y + vcb.def.box.h / 2;
      const linkX = vcb.sym.x + dashedStartX(vcb.def, bIn ? bIn.x : vcb.def.box.w / 2, vcb.def.box.h / 2);
      keepLabelAbove(vcb.sym, linkY);
      const sym = add(item, def, ocrX - cb.x, linkY - cl.y, 0, 'right');
      wires.push({ x1: linkX, y1: linkY, x2: sym.x + cl.x, y2: linkY, dashed: true });
      wires.push({ x1: ocrX, y1: sym.y + cb.y, x2: ocrX, y2: ocrY });
      continue;
    }

    /* ---- リアクトル始動の、始動用のリアクトル：2段目の開閉器（VCS）の右に並べ、開閉器の上と下で、列の線につなぐ（並列） ---- */
    if (item.kind === 'lane-branch' && /(^|:)motor-start-sr$/.test(item.role)) {
      const unit = item.unit ?? 0;
      const base = item.role.replace(/motor-start-sr$/, '');
      const find = (role: string) => (item.id === item.role ? placed.get(role) : placed.get(`${role}-${unit + 1}`));
      const sw = find(`${base}motor-vcs`);
      const sIn = sw ? portOf(sw.def, 'in') : undefined;
      const sOut = sw ? portOf(sw.def, 'out', 'sec') : undefined;
      const inP = portOf(def, 'in');
      const outP = portOf(def, 'out', 'sec');
      if (!sw || !sIn || !sOut || !inP || !outP) continue;
      const laneX = sw.sym.x + sIn.x;
      const topY = sw.sym.y + sIn.y + 4;
      const botY = sw.sym.y + sOut.y - 4;
      const cx = laneX + START_SR_OFFSET;
      // リアクトルの高さは、開閉器の入口と出口のあいだの真ん中にそろえる
      const midY = (topY + botY) / 2;
      const sym = add(item, def, cx - inP.x, midY - (inP.y + outP.y) / 2, 0, 'right');
      // リアクトルの記号が、開閉器より背が高いときは、上と下の横線を、記号の入口・出口の高さまで広げる
      // （以前は、横線の外へ、記号の縦線が、上と下に突き抜けていた。丸栄の読み取りで見つかった。2027-01-02）
      const yT = Math.min(topY, sym.y + inP.y);
      const yB = Math.max(botY, sym.y + outP.y);
      wires.push({ x1: laneX, y1: yT, x2: cx, y2: yT });
      if (sym.y + inP.y - yT > 0.5) wires.push({ x1: cx, y1: yT, x2: cx, y2: sym.y + inP.y });
      if (yB - (sym.y + outP.y) > 0.5) wires.push({ x1: cx, y1: sym.y + outP.y, x2: cx, y2: yB });
      wires.push({ x1: cx, y1: yB, x2: laneX, y2: yB });
      continue;
    }

    /* ---- 並列の列（変圧器の枝）の途中から、右へ分かれるVT（PF付）。列の次の機器（CT・変圧器）の真上で分かれる ---- */
    if (item.kind === 'lane-branch') {
      const unit = item.unit ?? 0;
      // 台数が2台以上のときは、役割にも番号が付く（transformer-2）。その台の分だけを引く（別の台の記号に、取り違えない）
      const find = (role: string) => (item.id === item.role ? placed.get(role) : placed.get(`${role}-${unit + 1}`));
      const base = item.role.replace(/tr-vt(-pf)?$/, '');
      const next = find(`${base}tr-ct`) ?? find(`${base}transformer`);
      const nIn = next ? portOf(next.def, 'in') : undefined;
      if (!next || !nIn) continue;
      const laneX = next.sym.x + nIn.x;
      const entry = portOf(def, 'in', 'l') ?? portOf(def, 'in') ?? def.ports[0]!;
      const isPf = item.role.endsWith('-pf');
      // PFは、上を列の側へ向けて、横に回す。VTは、そのまま（入口が左）
      const rotate = isPf && entry.dir === 'up' && def.box.h > def.box.w ? -90 : 0;
      const rb = rotatedBox(def.box, rotate);
      const [erx, ery] = rotatedPort(def.box, entry.x, entry.y, rotate);
      if (isPf) {
        const tapY = vtTapY.get(next.sym.id) ?? next.sym.y + nIn.y - GAP / 2;
        const x = laneX + BRANCH_OFFSET - rb.dx;
        wires.push({ x1: laneX, y1: tapY, x2: x + erx, y2: tapY });
        const sym = add(item, def, x, tapY - ery, rotate, 'right');
        laneBranch.set(`${item.role}:${unit}`, { sym, def });
      } else {
        const pf = laneBranch.get(`${item.role}-pf:${unit}`);
        if (!pf) continue;
        const pOut = portOf(pf.def, 'out', 'sec') ?? pf.def.ports[pf.def.ports.length - 1]!;
        const pr = rotatedPort(pf.def.box, pOut.x, pOut.y, pf.sym.rotate);
        const px = pf.sym.x + pr[0]!;
        const tapY = pf.sym.y + pr[1]!;
        const x = px + 14 - rb.dx;
        wires.push({ x1: px, y1: tapY, x2: x + erx, y2: tapY });
        const sym = add(item, def, x, tapY - ery, rotate, 'right');
        // PFの文字は、VTの文字にまとめ、いちばん端のVTの横に書く
        sym.label = [...pf.sym.label, ...sym.label];
        pf.sym.label = [];
        sym.labelAt = { x: sym.x + rb.dx + rb.w + LABEL_GAP, y: sym.y + rb.dy + 10, anchor: 'start' };
      }
      continue;
    }

    /* ---- ほかの機器（VCB）と並列に入る機器（励磁突入電流抑制開閉器） ---- */
    if (item.kind === 'bypass') {
      const target = item.attachTo ? placed.get(item.attachTo) : undefined;
      const tIn = target ? portOf(target.def, 'in') : undefined;
      const tOut = target ? portOf(target.def, 'out', 'sec') : undefined;
      const inP = portOf(def, 'in');
      const outP = portOf(def, 'out', 'sec');
      if (!target || !tIn || !tOut || !inP || !outP) continue;
      // 並べる相手（VCB）の入口・出口の高さに、この機器の入口・出口をそろえる。主回路の縦線から左へ離して置く
      const entryY = target.sym.y + tIn.y;
      const exitY = target.sym.y + tOut.y;
      const cx = SPINE - BYPASS_OFFSET;
      const sym = add(item, def, cx - inP.x, entryY - inP.y, 0, 'left');
      const upY = entryY - 8;
      const downY = exitY + 8;
      // 主回路の縦線から、真横に出て、真下に折れて入る。出口は、真下に出て、真横に戻る
      wires.push({ x1: SPINE, y1: upY, x2: cx, y2: upY });
      wires.push({ x1: cx, y1: upY, x2: cx, y2: sym.y + inP.y });
      wires.push({ x1: cx, y1: sym.y + outP.y, x2: cx, y2: downY });
      wires.push({ x1: cx, y1: downY, x2: SPINE, y2: downY });
      continue;
    }

    /* ---- 別の機器（行き止まりの分岐の開閉器の箱）の真下に、1行だけ文字を書く（行き先の名前）。線はつながない ---- */
    if (item.kind === 'note-below') {
      const target = item.attachTo ? placed.get(item.attachTo) : undefined;
      if (!target) continue;
      const out = portOf(target.def, 'out');
      // 箱の下から出る縦線の先（端）の、少し下。線の端が、文字に触れない。縦線が無いときは、箱の下
      const bottom = target.sym.y + (out ? out.y : target.def.box.h);
      const nx = out ? target.sym.x + out.x - 4 : target.sym.x;
      const sym = add(item, def, nx, bottom + NOTE_BELOW_GAP, 0, 'right');
      // 文字は、箱の下の線の真下から、右へ書く
      sym.labelAt = { x: nx, y: bottom + NOTE_BELOW_GAP + LABEL_ASCENT, anchor: 'start' };
      // 下に伸びたぶんだけ、図面の高さを広げる（次に置くものが、文字にかからないように）
      branchBottom = Math.max(branchBottom, bottom + NOTE_BELOW_GAP + LABEL_LINE);
      pendingGap = Math.max(pendingGap, branchBottom - spineY + 10);
      continue;
    }

    /* ---- 置き場所が決まっていない継電器：置き先（OCRなど）の真上に、隙間を空けて、名前だけ ---- */
    if (item.kind === 'note-above') {
      const target = item.attachTo ? placed.get(item.attachTo) : undefined;
      if (!target) continue;
      const k = noteCount.get(item.attachTo!) ?? 0;
      noteCount.set(item.attachTo!, k + 1);
      // トリップコイルからOCRの上へ降りてくる線と重ならないよう、その線の右に寄せて置く
      const topPort = portOf(target.def, 'top');
      const nx = topPort ? target.sym.x + topPort.x + NOTE_SIDE : target.sym.x;
      add(item, def, nx, target.sym.y - NOTE_GAP - (k + 1) * def.box.h - k * NOTE_STEP, 0, 'right');
      continue;
    }

    /* ---- トリップコイル：VCB・LBSの横に置き、OCR・DGR・GRとつなぐ（コイルは、開閉器ごとに1つ。共有する） ---- */
    if (item.kind === 'coil') {
      const breaker = item.attachTo ? placed.get(item.attachTo) : undefined;
      const relays = (item.connectFrom ?? []).map((r) => placed.get(r)).filter((v): v is { sym: PlacedSymbol; def: SymbolDef } => v !== undefined);
      const ocr = relays.find((r) => r.sym.symbolId === 'relay-ocr');
      const grounds = relays.filter((r) => r !== ocr);
      const top = ocr ? portOf(ocr.def, 'top') : undefined;
      const cl = portOf(def, 'l');
      const cb = portOf(def, 'b');
      const ct = portOf(def, 't');
      if (!breaker || !cl || !cb || (!ocr && grounds.length === 0) || (ocr && !top)) continue;
      const ocrX = ocr && top ? ocr.sym.x + top.x : 0;
      const ocrY = ocr && top ? ocr.sym.y + top.y : 0;
      // コイルの中心は、OCRの真上の線に合わせる（OCRが無ければ、主回路から離した位置）。VCBの文字と重ならないよう、主回路から離す
      const cx = Math.max(ocr ? ocrX : 0, SPINE + COIL_MIN_X, groundColumnX());
      // 開閉器（VCB・LBS）の図記号の真ん中（主回路の縦線の上、記号の高さの中央）から、右へ点線で連動を引く
      const bIn = portOf(breaker.def, 'in');
      const linkY = breaker.sym.y + breaker.def.box.h / 2;
      // 点線は、開閉器の真ん中（主回路の縦線の位置）で止める。可動刃（斜めの線）は、すべて縦線の左側にあるので、刃には触れない
      const linkX = breaker.sym.x + dashedStartX(breaker.def, bIn ? bIn.x : breaker.def.box.w / 2, breaker.def.box.h / 2);
      keepLabelAbove(breaker.sym, linkY);
      const sym = add(item, def, cx - cb.x, linkY - cl.y, 0, 'right');
      // VCBとコイルの連動（点線）
      wires.push({ x1: linkX, y1: linkY, x2: sym.x + cl.x, y2: linkY, dashed: true });
      // コイルの下から、OCRの上へ
      const downY = sym.y + cb.y;
      if (ocr) {
        if (Math.abs(cx - ocrX) < 0.5) {
          wires.push({ x1: cx, y1: downY, x2: ocrX, y2: ocrY });
        } else {
          const midY = Math.max(downY + 8, ocrY - 10);
          wires.push({ x1: cx, y1: downY, x2: cx, y2: midY });
          wires.push({ x1: cx, y1: midY, x2: ocrX, y2: midY });
          wires.push({ x1: ocrX, y1: midY, x2: ocrX, y2: ocrY });
        }
      }
      // DGR・GRの出力（右の端子）から、コイルの上へ。ほかの記号・文字にかからないよう、右の空いたところを、縦に下ろす
      if (ct) {
        const tcX = sym.x + ct.x;
        const tcY = sym.y + ct.y;
        for (const g of grounds) {
          const gr = portOf(g.def, 'r');
          if (!gr) continue;
          const gx0 = g.sym.x + gr.x;
          const gy0 = g.sym.y + gr.y;
          // DGR・GRが、TCより下にあるとき：コイルの下の線（OCRへの線）につなぐ（右へ短く）。OCRが無い（またはもっと上）ときは、コイルの下から、DGRの高さまで縦に引く
          const tcBottom = sym.y + cb.y;
          if (gy0 > tcBottom + 2) {
            wires.push({ x1: gx0, y1: gy0, x2: tcX, y2: gy0 });
            if (!ocr || gy0 > ocrY) wires.push({ x1: tcX, y1: tcBottom, x2: tcX, y2: gy0 });
            continue;
          }
          // DGR・GRがTCより上のとき：右の端子から、右へ、TCの列まで、そこから真下へ、TCの上の端子へ（曲がりは1回だけ）。
          // TCの列は、途中の記号・文字より右に取ってある（groundColumnX）ので、突き抜けない
          wires.push({ x1: gx0, y1: gy0, x2: tcX, y2: gy0 });
          wires.push({ x1: tcX, y1: gy0, x2: tcX, y2: tcY });
        }
      }
      continue;
    }

    /* ---- 別の記号の左に、線をつながずに置く印（PAS・PGSの客柱） ---- */
    if (item.kind === 'beside-left') {
      const target = item.attachTo ? placed.get(item.attachTo) : undefined;
      if (!target) continue;
      // 相手の本体（いちばん大きい四角の枠）の、左の端と縦の真ん中にそろえる。枠が無ければ、箱の真ん中
      const frame = target.def.shapes
        .filter((sh): sh is RectShape => sh.k === 'rect')
        .sort((a, b) => b.w * b.h - a.w * a.h)[0];
      const left = target.sym.x + (frame ? frame.x : 0);
      const centerY = target.sym.y + (frame ? frame.y + frame.h / 2 : target.def.box.h / 2);
      add(item, def, left - BESIDE_GAP - def.box.w, centerY - def.box.h / 2, 0, 'left');
      continue;
    }

    /* ---- 別の記号に重ねる横線（3点不一致の責任分界点） ---- */
    if (item.kind === 'overlay') {
      const target = item.attachTo ? placed.get(item.attachTo) : undefined;
      if (!target) continue;
      // 重ねる先の記号の中央の高さ・主回路の縦線の位置に合わせる
      const inPort = portOf(target.def, 'in');
      const axisX = target.sym.x + (inPort ? inPort.x : target.def.box.w / 2);
      const centerY = target.sym.y + target.def.box.h / 2;
      // 主遮断装置の左に、並列の開閉器（励磁突入電流抑制開閉器）があるときは、横線がかかるので、斜めの矢印で指す
      const hasBypass = items.some((i) => i.kind === 'bypass' && i.attachTo === item.attachTo);
      if (hasBypass) {
        const arrowItem: PlacedItem = { ...item, symbolId: 'boundary-safety-arrow' };
        const adef = getSymbol('boundary-safety-arrow');
        // 矢印の先を、図記号の左の端（中央の高さ）の少し手前に。ほかの記号・文字にかからない位置を、上のほうへ探す
        const tipX = target.sym.x - 3;
        const tipY = centerY;
        const taken: Rect[] = [];
        for (const p of placed.values()) {
          if (p.sym.id === target.sym.id) continue;
          const rb = rotatedBox(p.def.box, p.sym.rotate);
          taken.push({ x0: p.sym.x + rb.dx, y0: p.sym.y + rb.dy, x1: p.sym.x + rb.dx + rb.w, y1: p.sym.y + rb.dy + rb.h });
          if (p.sym.label.length > 0) taken.push(labelRect(p.sym.labelAt, p.sym.label));
        }
        // 重なる面積（0なら、重ならない）
        const overlapOf = (r: Rect) => taken.reduce((s, t) => s + Math.max(0, Math.min(r.x1, t.x1) - Math.max(r.x0, t.x0)) * Math.max(0, Math.min(r.y1, t.y1) - Math.max(r.y0, t.y0)), 0);
        let up = 0;
        let best = Infinity;
        // 文言（矢印の始まりの上）の幅
        const labelW = labelWidth(item.label);
        // 上へずらしても、ほかの記号（GCなど）にかかるときは、少し下（矢印の先が、図記号の下半分を指す）も試す。
        // どこもかかるときは、重なりのいちばん小さい位置（全体の再検査 26）
        for (const lift of [0, 14, 28, 42, 56, 70, -12, -24]) {
          const sx = tipX - adef.box.w;
          const sy = tipY - adef.box.h - lift;
          const arrow = { x0: sx, y0: sy, x1: tipX, y1: tipY - lift };
          const lab = { x0: sx + 2 - labelW / 2, y0: sy - 6 - LABEL_FONT, x1: sx + 2 + labelW / 2, y1: sy - 2 };
          const o = overlapOf(arrow) + overlapOf(lab);
          if (o < best) {
            best = o;
            up = lift;
          }
          if (o === 0) break;
        }
        const sym = add(arrowItem, adef, tipX - adef.box.w, tipY - adef.box.h - up, 0, 'left');
        // 文言は、矢印の始まり（左上）の上に、中央にそろえて書く
        sym.labelAt = { x: sym.x + 2, y: sym.y - 6, anchor: 'middle' };
        continue;
      }
      const sym = add(item, def, axisX - BOUNDARY_SAFETY_LEFT, centerY - def.box.h / 2, 0, 'left');
      // 文言は線の左上（線の上、左端にそろえる）
      sym.labelAt = { x: sym.x + 2, y: sym.y - 6, anchor: 'start' };
      continue;
    }

    /* ---- キュービクルなどの枠 ---- */
    if (item.kind === 'frame') {
      // 引込ケーブルの、送り出し側の端末（下向きの三角）と、受ける側の端末（上向きの三角）のあいだに入る枠は、
      // 2つの三角のちょうど真ん中（三角の頂点と頂点の、真ん中）に、横線を通す。
      // 上向きの三角の位置も、ケーブルの線（1本のまま）も、変えない。枠の横線だけが、その真ん中に来る
      const at = items.indexOf(item);
      // この枠の次に来る、主回路の機器（枝分かれするもの・文字だけのものは飛ばす）
      const nextSeries = items.slice(at + 1).find((x) => x.kind === 'series');
      const betweenHeads = started && ((items[at - 1]?.role === 'cable-head-source' && nextSeries?.role === 'cable-head-site') || (items[at - 1]?.role === 'area-pas-cable-source' && nextSeries?.role === 'area-pas-cable-site'));
      if (betweenHeads) {
        frames.push({ x: SPINE - FRAME_HALF, y: spineY + Math.max(pendingGap, GAP) / 2, w: FRAME_HALF * 2, label: item.label[0] });
        continue;
      }
      // 2か所目以降のエリア：前のエリアから来るケーブルは、枠の上端まで下りてくる（送り出し側の端末は、別の場所）。
      // 1か所目の「枠の横線から上向きの三角まで」と同じ間隔（CABLE_FRAME_TO_HEAD）を空けて、上向きの三角を置く。
      // エリアどうしは、枠の上端をそろえるので、上向きの三角の高さも、そろう。
      // （エリアの配置では、つなぐケーブルの項目は外してあるので、枠が先頭に来る）。線の種類（埋設は点線）は、枠の dashedAfter で受ける
      if (!started && at === 0 && nextSeries?.role === 'cable-head-site') {
        frames.push({ x: SPINE - FRAME_HALF, y: spineY, w: FRAME_HALF * 2, label: item.label[0] });
        started = true;
        pendingDashed = item.dashedAfter ?? false;
        pendingGap = CABLE_FRAME_TO_HEAD;
        lastBranch = null;
        continue;
      }
      const fy = started ? spineY + Math.max(pendingGap, GAP) : spineY;
      if (started) wires.push({ x1: SPINE, y1: spineY, x2: SPINE, y2: fy, dashed: pendingDashed, ...(pendingHeavy ? { heavy: true } : {}) });
      frames.push({ x: SPINE - FRAME_HALF, y: fy, w: FRAME_HALF * 2, label: item.label[0] });
      spineY = fy;
      started = true;
      pendingDashed = false;
      pendingHeavy = false;
      pendingGap = 0;
      lastBranch = null;
      continue;
    }

    /* ---- 主回路（直列） ---- */
    if (item.kind === 'series') {
      if (item.role === 'dual-dt') dtInletEnd = spineY;
      // 受電側のケーブル端末は180°回して頂点をケーブル側に向ける
      const rotate = item.role === 'cable-head-site' || item.role === 'area-oh-head' || item.role === 'pre-cable-site' || item.role === 'mid-cable-site' || item.role === 'area-pas-cable-site' || item.role === 'dt-cable-site' ? 180 : 0;
      const inPort = portOf(def, 'in');
      const outPort = portOf(def, 'out') ?? portOf(def, 'sec');
      // 180°回すと上下が入れ替わるので、入口と出口も入れ替える
      const entryPort = rotate === 180 ? outPort : inPort;
      const exitPort = rotate === 180 ? inPort : outPort;

      if (entryPort) {
        const yy = started ? spineY + pendingGap : spineY;
        if (started && pendingGap > 0) {
          wires.push({ x1: SPINE, y1: spineY, x2: SPINE, y2: yy, dashed: pendingDashed, ...(pendingHeavy ? { heavy: true } : {}) });
        }
        const [ex, ey] = flip(def, entryPort.x, entryPort.y, rotate);
        const placedSym = add(item, def, SPINE - ex, yy - ey, rotate, 'right');
        const [, oy] = exitPort ? flip(def, exitPort.x, exitPort.y, rotate) : [0, def.box.h];
        spineY = yy - ey + oy;
        // ケーブル端末は小さい（文字が何行か並ぶと、記号の下より文字のほうが下に出る）ので、文字の下端から、次の機器まで空ける
        if (item.symbolId === 'cable-head' && item.label.length > 0) {
          cableHeadOverhang = Math.max(0, placedSym.labelAt.y + (item.label.length - 1) * LABEL_LINE + 4 - spineY);
        }
      } else if (outPort) {
        // 電柱のように上流側の端が無い記号
        const yy = started ? spineY + pendingGap : spineY;
        add(item, def, SPINE - outPort.x, yy, 0, 'right');
        spineY = yy + outPort.y;
      }
      started = true;
      pendingDashed = item.dashedAfter ?? false;
      pendingHeavy = item.heavyAfter === true;
      pendingGap = Math.max(item.gapAfter ?? GAP, cableHeadOverhang > 0 ? cableHeadOverhang + 12 : 0);
      cableHeadOverhang = 0;
      lastBranch = null;
      continue;
    }

    /* ---- 内蔵（親のスロットに入れる） ---- */
    if (item.kind === 'inside') {
      const parent = item.parent ? placed.get(item.parent) : undefined;
      const slot = parent?.def.slots?.find((s2) => s2.id === item.slot);
      const entry = portOf(def, 'in') ?? def.ports[0];
      if (!parent || !slot || !entry) continue;
      const ax = parent.sym.x + slot.x;
      const ay = parent.sym.y + slot.y;
      add(item, def, ax - entry.x, ay - entry.y, 0, 'right', parent.sym.id, slot.id);
      const parentEntry = portOf(parent.def, 'in');
      const spineX = parentEntry ? parent.sym.x + parentEntry.x : SPINE;
      if (Math.abs(ax - spineX) > 0.5) wires.push({ x1: spineX, y1: ay, x2: ax, y2: ay });
      continue;
    }

    /* ---- 横分岐 ---- */
    const dir = item.kind === 'branch-right' ? 1 : -1;
    const sources = (item.connectFrom ?? [])
      .map((r) => placed.get(r))
      .filter((v): v is { sym: PlacedSymbol; def: SymbolDef } => v !== undefined)
      .map((f) => {
        const q = portOf(f.def, 'sec', 'out', 'r') ?? f.def.ports[f.def.ports.length - 1]!;
        // 左へ分岐するために、180°回した記号は、回したあとの接続点の位置で見る
        const [qx, qy] = rotatedPort(f.def.box, q.x, q.y, f.sym.rotate);
        return { x: f.sym.x + qx, y: f.sym.y + qy, from: f };
      });

    // 二次側から結線してくる機器（継電器など）
    if (sources.length > 0) {
      const railX = Math.max(...sources.map((v) => v.x * dir)) * dir + 18 * dir;
      // 3つ以上から集めるときは、平均が割り切れず、端数の座標になる（動かして戻すと、わずかにずれる）ので、整数にする
      const avgY = sources.reduce((a, v) => a + v.y, 0) / sources.length;
      const midY = sources.length > 2 ? Math.round(avgY) : avgY;
      const entry0 = portOf(def, dir > 0 ? 'l' : 'r', 'in') ?? def.ports[0]!;
      // 左へ分岐するのに、入口が左にある記号（試験端子など。右へ分岐する向きに作ってある）は、180°回す
      const flip = dir < 0 && entry0.dir === 'left' && entry0.x < def.box.w / 2;
      const rot = flip ? 180 : 0;
      const [fx, fy] = rotatedPort(def.box, entry0.x, entry0.y, rot);
      const entry = { ...entry0, x: fx, y: fy };
      let x = dir > 0 ? railX + BRANCH_OFFSET : railX - BRANCH_OFFSET - def.box.w;
      // トリップコイルがつながるOCRは、コイルの真下に来る位置（主回路から COIL_MIN_X 以上）まで右へ寄せる
      const coilTop = dir > 0 && coilTargets.has(item.id) ? portOf(def, 'top') : undefined;
      if (coilTop) {
        x = Math.max(x, Math.max(SPINE + COIL_MIN_X, groundColumnX()) - coilTop.x);
        x = coilDropClearX(x + coilTop.x, midY - entry.y + coilTop.y) - coilTop.x;
      }
      // 同じ機器の二次側につなぐ2つ目以降は、1つ目の下に並べる（並列）
      const stackKey = item.sourceLabel === 'below' && sources.length === 1 ? sources[0]!.from.sym.id : undefined;
      const stack = stackKey ? stacks.get(stackKey) : undefined;
      let atY = midY;
      if (stack) {
        x = stack.x;
        atY = stack.bottom + 14 + entry.y;
      }
      const sym = add(item, def, x, atY - entry.y, rot, dir > 0 ? 'right' : 'left');
      const target = sym.x + entry.x;
      if (stackKey && !stack) stacks.set(stackKey, { railX, x, bottom: sym.y + def.box.h });
      else if (stack) stack.bottom = Math.max(stack.bottom, sym.y + def.box.h);
      if (item.sourceLabel === 'below') {
        // つなぎ元（VT・CT）の文字は、右へ続く線と重ならないよう、記号の下へ動かす。下端が増えるぶん、次の機器を下げる
        for (const v of sources) {
          if (v.from.sym.label.length === 0) continue;
          const csec = v.from.sym.symbolId === 'ct' ? portOf(v.from.def, 'sec') : undefined;
          // CT：文字は右のまま、二次側の線の下へ（送り出しの回路のCTと同じ。第24弾 項目1）。VT：記号の下へ
          v.from.sym.labelAt = csec
            ? { x: v.from.sym.labelAt.x, y: v.from.sym.y + csec.y + 22, anchor: 'start' }
            : { x: v.from.sym.x, y: v.from.sym.y + v.from.def.box.h + 12, anchor: 'start' };
          const lines = v.from.sym.label.length;
          branchBottom = Math.max(branchBottom, v.from.sym.labelAt.y + (lines - 1) * LABEL_LINE + 4);
        }
        branchBottom = Math.max(branchBottom, sym.y + def.box.h);
        pendingGap = Math.max(pendingGap, branchBottom - spineY + 10);
      }
      if (stack) {
        // 1つ目の継電器へ向かう線から、縦に分かれて下へ降りる
        const v = sources[0]!;
        wires.push({ x1: stack.railX, y1: v.y, x2: stack.railX, y2: atY });
        wires.push({ x1: stack.railX, y1: atY, x2: target, y2: atY });
      } else if (sources.length === 1) {
        // つなぎ元が1つなら、曲げずに1本でまっすぐ引く。
        // 分けて引くと、途中が「記号を突き抜けている線」と見なされて切られ、
        // ZCTから出る線が途切れて見えることがあった
        const v = sources[0]!;
        wires.push({ x1: v.x, y1: v.y, x2: target, y2: v.y });
      } else {
        for (const v of sources) {
          wires.push({ x1: v.x, y1: v.y, x2: railX, y2: v.y });
          wires.push({ x1: railX, y1: v.y, x2: railX, y2: midY });
        }
        wires.push({ x1: railX, y1: midY, x2: target, y2: midY });
      }
      continue;
    }

    // 直前の分岐（LAの上の開閉器）の真下に、縦につなげて置く
    if (item.hang && lastBranch && lastBranch.dir === dir) {
      const up = lastBranch;
      const upOut = portOf(up.def, 'out', 'sec') ?? up.def.ports[up.def.ports.length - 1]!;
      const hx = up.sym.x + upOut.x;
      const hy = up.sym.y + upOut.y;
      const hin = portOf(def, 'in') ?? def.ports[0]!;
      const gap = item.hangGap ?? HANG_GAP;
      const hsym = add(item, def, hx - hin.x, hy + gap - hin.y, 0, dir > 0 ? 'right' : 'left');
      wires.push({ x1: hx, y1: hy, x2: hx, y2: hy + gap });
      const hLabelBottom = hsym.label.length ? hsym.labelAt.y + (hsym.label.length - 1) * LABEL_LINE + 4 : -Infinity;
      branchBottom = Math.max(branchBottom, hsym.y + def.box.h, hLabelBottom);
      pendingGap = Math.max(GAP, branchBottom - spineY + 10);
      lastBranch = { role: item.role, dir, sym: hsym, def, unit: item.unit };
      continue;
    }

    const entry = portOf(def, 'in', dir > 0 ? 'l' : 'r') ?? def.ports[0]!;
    // 縦長の記号（PFなど）は、横に出す分岐では、上を主回路の側へ向けて横に回す
    // （右へ分岐するときは上を左へ、左へ分岐するときは上を右へ）。
    // ただし、縦のまま置くと指定された記号（LA）は、回さない。
    // 主回路から真横に線が出て、真下に折れてから、記号（四角の矢印・アース）が縦に並ぶ
    // 左へ分岐するのに、入口が左にある記号（VTなど。右へ分岐する向きに作ってある）は、180°回す
    const rotate =
      !item.upright && entry.dir === 'up' && def.box.h > def.box.w
        ? (dir > 0 ? -90 : 90)
        : dir < 0 && entry.dir === 'left' && entry.x < def.box.w / 2
          ? 180
          : 0;
    const rb = rotatedBox(def.box, rotate);
    const [erx, ery] = rotatedPort(def.box, entry.x, entry.y, rotate);

    // 直前も同じ向きの分岐で、かつ同じ1台ぶんなら、その出口から横につなぐ（ZPDとLAのように、別の記号にしたいものは、つながない）。
    // （コンデンサ1台目のリアクトルとコンデンサは1本の分岐、2台目は別の分岐になる）
    const chain =
      lastBranch && lastBranch.dir === dir && lastBranch.unit === item.unit && !item.separate ? lastBranch : null;
    let tapY: number;
    let x: number;
    if (chain) {
      const prevExit = portOf(chain.def, 'sec', 'out', 'r') ?? chain.def.ports[chain.def.ports.length - 1]!;
      const pr = rotatedPort(chain.def.box, prevExit.x, prevExit.y, chain.sym.rotate);
      const px = chain.sym.x + pr[0]!;
      tapY = chain.sym.y + pr[1]!;
      // 記号は箱の中心まわりに回るので、見えている外形の端に合わせて置く
      x = dir > 0 ? px + 14 - rb.dx : px - 14 - rb.dx - rb.w;
      wires.push({ x1: px, y1: tapY, x2: dir > 0 ? x + erx : x + erx, y2: tapY });
    } else {
      // 直前の分岐の文字と重ならない位置まで下げる
      tapY = started ? Math.max(spineY + BRANCH_GAP, branchBottom + BRANCH_GAP) : spineY;
      if (started) wires.push({ x1: SPINE, y1: spineY, x2: SPINE, y2: tapY, dashed: pendingDashed });
      spineY = tapY;
      started = true;
      pendingDashed = false;
      x = dir > 0 ? BRANCH_OFFSET - rb.dx : -BRANCH_OFFSET - rb.dx - rb.w;
      wires.push({ x1: SPINE, y1: tapY, x2: x + erx, y2: tapY });
    }
    // トリップコイルがつながるOCRは、コイルの真下に来る位置（主回路から COIL_MIN_X 以上）まで、右へ離して置く
    // （試験端子が無いときは、主回路から直接、真横に出る線の先にOCRが来る）
    const coilTop2 = dir > 0 && !chain && coilTargets.has(item.id) ? portOf(def, 'top') : undefined;
    if (coilTop2) {
      const topX = x + rb.dx + coilTop2.x;
      const minTop = coilDropClearX(Math.max(SPINE + COIL_MIN_X, groundColumnX(), topX), tapY - ery + coilTop2.y);
      if (topX < minTop) {
        x += minTop - topX;
        // 主回路から出た線も、その分、長くする（さきほど引いた線を、置き直す）
        const w = wires[wires.length - 1]!;
        w.x2 = x + erx;
      }
    }
    const sym = add(item, def, x, tapY - ery, rotate, dir > 0 ? 'right' : 'left');
    if (chain) {
      // 横につないだときは、手前の記号の文字をこの記号の下にまとめる
      const merged = [...chain.sym.label, ...sym.label];
      chain.sym.label = [];
      sym.label = merged;
      // 横に並べた記号の文字は、いちばん端の記号の横に書く（下に書くと、そのぶん主回路が間延びするため）
      sym.labelAt =
        dir > 0
          ? { x: sym.x + rb.dx + rb.w + LABEL_GAP, y: sym.y + rb.dy + 10, anchor: 'start' }
          : { x: sym.x + rb.dx - LABEL_GAP, y: sym.y + rb.dy + 10, anchor: 'end' };
    }
    // 分岐の記号（と、その文字）の下端まで主回路を空けて、次の機器と重ならないようにする
    const symBottom = sym.y + rb.dy + rb.h;
    const labelBottom = sym.label.length ? sym.labelAt.y + (sym.label.length - 1) * LABEL_LINE + 4 : -Infinity;
    const bottom = Math.max(symBottom, labelBottom);
    branchBottom = Math.max(branchBottom, bottom);
    // 直前までの分岐のうち、いちばん下のものに合わせる（先に出した背の高い分岐の下に、次の機器が入り込まないように）
    pendingGap = Math.max(GAP, branchBottom - spineY + 10);
    lastBranch = { role: item.role, dir, sym, def, unit: item.unit };
  }

  /* ---- 低圧母線と、そこから下へ出る回線 ---- */
  if (feeders.length > 0) {
    const laneIds = [...new Set(feeders.map((f) => f.lane ?? 0))].sort((a, b) => a - b);

    /** その回線をつなぐ変圧器（0始まり）。台数を超えて選んでいたら最後の台に寄せる */
    const targetOf = (lane: number): number => {
      const head = feeders.find((f) => (f.lane ?? 0) === lane);
      const n = Number(head?.props?.transformer ?? 1);
      const last = Math.max(1, transformerOut.length);
      return Math.min(Math.max(1, Number.isFinite(n) ? n : 1), last) - 1;
    };

    // 変圧器ごとに、その下へぶら下げる回線をまとめる
    const byTransformer = new Map<number, number[]>();
    trWithLv = byTransformer;
    for (const lane of laneIds) {
      const t = targetOf(lane);
      const list = byTransformer.get(t);
      if (list) list.push(lane);
      else byTransformer.set(t, [lane]);
    }

    for (const [t, lanes] of [...byTransformer.entries()].sort((a, b) => a[0] - b[0])) {
      // 三巻線変圧器の下へつなぐ回線は、線をつながずに置く（つなぎ先は、図面の上で手で結ぶ）
      if (transformerNoOut.has(t)) {
        for (const lane of lanes) frees.push(...feeders.filter((f) => (f.lane ?? 0) === lane));
        continue;
      }
      // 変圧器が見つからないときだけ、主回路の末端からぶら下げる
      const anchor = transformerOut[t] ?? { x: feederAnchorX, y: feederAnchorY ?? spineY };
      // 接地コンデンサ（GSC）だけが下がる変圧器は、二次側の少し下から、右へ分けて置く（丸栄の元の図面の描き方。
      // 変圧器の真下を空け、二次側から別のエリアへ送る線を、まっすぐ下へ下ろせるようにする）
      const onlyGsc = lanes.length === 1 && feeders.filter((f) => (f.lane ?? 0) === lanes[0]).every((f) => f.role === 'gsc');
      if (onlyGsc && transformerOut[t]) {
        const item = feeders.find((f) => (f.lane ?? 0) === lanes[0])!;
        const def = getSymbol(item.symbolId);
        const inP = portOf(def, 'in') ?? portOf(def, 'out')!;
        const by = anchor.y + GSC_DROP;
        const gx = anchor.x + GSC_SIDE;
        wires.push({ x1: anchor.x, y1: anchor.y, x2: anchor.x, y2: by });
        wires.push({ x1: anchor.x, y1: by, x2: gx, y2: by });
        const yy = by + GAP - inP.y;
        wires.push({ x1: gx, y1: by, x2: gx, y2: yy + inP.y });
        add(item, def, gx - inP.x, yy, 0, 'right');
        gscBranch.set(t, { x: anchor.x, y: by });
        continue;
      }
      // 右に、背の高い変圧器（並行運転など。下の端が、この変圧器の出口より下）があるときは、低圧の回線の母線を、その下の端より下げる。
      // 変圧器の二次側から右のエリアへ出す線を、その変圧器の下の端と、この母線のあいだに通すため（最終デバッグ第3回 乱1）
      const tallRight = tallBottomRightOf(anchor);
      const busY = tallRight !== undefined ? Math.max(anchor.y + GAP, tallRight + TAP_OFFSET + 8) : anchor.y + GAP;
      const base = anchor.x;
      wires.push({ x1: base, y1: anchor.y, x2: base, y2: busY });
      // 列の間隔は、ふつうは LANE_GAP。電動機の文字が広いときだけ、広げる（全体を、変圧器の真下に中央そろえ）
      const gaps = feederLaneGaps(lanes);
      const offs = [0];
      for (const g of gaps) offs.push(offs.at(-1)! + g);
      const laneX = (i: number) => base + offs[i]! - offs.at(-1)! / 2;
      // 1本だけなら母線は引かず、変圧器からその機器まで1本の線でつなぐ
      if (lanes.length > 1) wires.push({ x1: laneX(0), y1: busY, x2: laneX(lanes.length - 1), y2: busY });

      lanes.forEach((lane, slot) => {
        let ly = busY;
        const inLane = feeders.filter((f) => (f.lane ?? 0) === lane);
        let prevDashed = false;
        let prevSym: PlacedSymbol | undefined;
        for (const [i, item] of inLane.entries()) {
          const def = getSymbol(item.symbolId);
          // 電動機のケーブルの、向かい側の端末は、180°回して、頂点をケーブル側（上）に向ける
          const rot = isCableSiteRole(item.role) ? 180 : 0;
          const inP = portOf(def, 'in') ?? portOf(def, 'out')!;
          const outP = portOf(def, 'out');
          const entry = rot === 180 && outP ? { x: flip(def, outP.x, outP.y, rot)[0], y: flip(def, outP.x, outP.y, rot)[1] } : inP;
          const exit = rot === 180 ? { x: flip(def, inP.x, inP.y, rot)[0], y: flip(def, inP.x, inP.y, rot)[1] } : outP;
          const x = laneX(slot) - entry.x;
          // 蓄電池ユニット（PCSの下）は、PCSとの間を、少しだけ広げる。ほかの列の文字（補助変圧器盤の文字など）の下端と、
          // 蓄電池ユニットの上端が、たまたま4以内に近づくと、「結線を整える」が、そこを狭すぎる帯として広げてしまうため
          let yy = ly + (i === 0 ? 0 : item.role === 'battery' ? GAP + BATTERY_EXTRA_GAP : GAP) - entry.y;
          // 1つ前の記号の文字（PCSの、太陽光パネルの枚数の一覧など、行数が多いもの）が、この記号の真上の幅まで来ているときは、
          // 文字の下端より下に置く（文字が、下の記号に重ならないように）
          if (i > 0 && prevSym && prevSym.label.length > 1) {
            const pr = labelRect(prevSym.labelAt, prevSym.label);
            if (pr.x1 > x - 2 && pr.x0 < x + def.box.w + 2) yy = Math.max(yy, pr.y1 + LABEL_CLEAR + 4);
          }
          if (i > 0) wires.push({ x1: laneX(slot), y1: ly, x2: laneX(slot), y2: yy + entry.y, ...(prevDashed ? { dashed: true } : {}) });
          const sym = add(item, def, x, yy, rot, 'right');
          prevSym = sym;
          prevDashed = item.dashedAfter === true;
          // 電動機の列と、蓄電池ユニット（PCSの下）は、文字を、記号の右横に書く（電動機：始動方式・容量・ケーブルの注記）
          if (i > 0 && !item.role.startsWith('motor') && item.role !== 'battery') {
            // 2つ目以降は記号の下に中央揃えで文字を書く
            sym.labelAt = { x: laneX(slot) + def.box.w / 2 - entry.x, y: yy + def.box.h + 12, anchor: 'middle' };
          }
          ly = exit ? yy + exit.y : yy + def.box.h;
        }
      });
    }
  }

  /* ---- 結線せずに置くもの（発電機・太陽光・蓄電池） ---- */
  if (frees.length > 0) {
    // 主回路の下に、間を空けて横一列に並べる。
    // 線はつながない（つなぎ先は現地のメモを見てから、図面の上で結ぶ）
    let fy = spineY;
    for (const w of wires) fy = Math.max(fy, w.y1, w.y2);
    for (const sym of symbols) {
      const def = getSymbol(sym.symbolId);
      fy = Math.max(fy, sym.y + def.box.h + (sym.label.length ? sym.label.length * LABEL_LINE : 0));
    }
    fy += FREE_GAP;

    // 別のエリアへ出す線の並びがあるときは、その縦線に当たらないよう、列のいちばん左より、さらに左に並べる
    let fx = hasLinkOut ? laneMinX - 60 - (frees.length - 1) * FREE_SPACING : SPINE - ((frees.length - 1) * FREE_SPACING) / 2;
    for (const item of frees) {
      const def = getSymbol(item.symbolId);
      const sym = add(item, def, fx - def.box.w / 2, fy, 0, 'right');
      freeIds.add(sym.id);
      sym.free = true;
      fx += FREE_SPACING;
    }
  }

  // 文字が、線・記号・ほかの文字に重なったり近づいたりしていたら、空いているところへずらす
  avoidLabelCollisions(symbols, wires, frames);

  // 外形を求める
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const ext = (a: number, b: number, c: number, d: number) => {
    x0 = Math.min(x0, a);
    y0 = Math.min(y0, b);
    x1 = Math.max(x1, c);
    y1 = Math.max(y1, d);
  };
  for (const s of symbols) {
    const def = getSymbol(s.symbolId);
    const rb = rotatedBox(def.box, s.rotate);
    ext(s.x + rb.dx, s.y + rb.dy, s.x + rb.dx + rb.w, s.y + rb.dy + rb.h);
    if (s.label.length) {
      const r = labelRect(s.labelAt, s.label);
      ext(r.x0, r.y0, r.x1, r.y1);
    }
  }
  for (const w of wires) ext(Math.min(w.x1, w.x2), Math.min(w.y1, w.y2), Math.max(w.x1, w.x2), Math.max(w.y1, w.y2));
  // 別のエリアへ出す線の並びを置く場所（開閉器の列の右）も、このエリアの範囲に入れる（エリアのあいだのすきまの線と、重ならないように）
  for (const x of stackXOf.values()) ext(x - 20, spineY, x + DEV_STACK_WIDTH - 20, spineY);

  // 枠（受電設備の範囲）は、中身がはみ出さない幅に広げる。
  // ただし結線せずに置いたもの（発電機・太陽光など）は受電設備の外なので数えない
  let fx0 = Infinity;
  let fx1 = -Infinity;
  for (const sy of symbols) {
    if (freeIds.has(sy.id)) continue;
    const def = getSymbol(sy.symbolId);
    fx0 = Math.min(fx0, sy.x);
    fx1 = Math.max(fx1, sy.x + def.box.w);
    if (sy.label.length) {
      const r = labelRect(sy.labelAt, sy.label);
      fx0 = Math.min(fx0, r.x0);
      fx1 = Math.max(fx1, r.x1);
    }
  }
  for (const w of wires) {
    fx0 = Math.min(fx0, w.x1, w.x2);
    fx1 = Math.max(fx1, w.x1, w.x2);
  }
  for (const f of frames) {
    const left = Math.min(f.x, fx0 - 12);
    const right = Math.max(f.x + f.w, fx1 + 12);
    f.x = left;
    f.w = right - left;
    ext(f.x, f.y - 14, f.x + f.w, f.y + 26);
  }

  const portY = (key: string, ...ids: string[]): number | undefined => {
    const p = placed.get(key);
    const port = p ? portOf(p.def, ...ids) : undefined;
    return p && port ? p.sym.y + port.y : undefined;
  };
  const taps: AreaTaps = {
    poleOut: portY('pas', 'out') ?? portY('as', 'out'),
    ohPoles: [...placed.entries()]
      .filter(([k]) => /^area-ohpole\d+$/.test(k))
      .map(([, p]) => p.sym.y + p.def.box.h / 2)
      .sort((a, b) => a - b),
    dsEntry: portY('ds', 'in'),
    dsExit: portY('ds', 'out', 'sec'),
    breakerEntry: portY('main-breaker', 'in'),
    breakerExit: portY('main-breaker', 'out', 'sec'),
    bus: busInfo,
    ...(junctionInfo ? { junction: junctionInfo } : {}),
    ...(portY('dual-lbs', 'out', 'sec') !== undefined ? { dualLbsOut: { x: SPINE, y: portY('dual-lbs', 'out', 'sec')! } } : {}),
    ...(placed.get('dual-dt') && portY('dual-dt', 'l') !== undefined ? { dualDt: { y: placed.get('dual-dt')!.sym.y, portY: portY('dual-dt', 'l')!, inletEnd: dtInletEnd ?? placed.get('dual-dt')!.sym.y } } : {}),
    devOut: Object.fromEntries([...placedByUnit].map(([k, v]) => [k, { x: v.x, y: v.exitY, stackX: stackXOf.get(k) ?? v.x + DEV_STACK_OFFSET }])),
    trOut: Array.from({ length: transformerOut.length }, (_, t) => (transformerOut[t] && !transformerNoOut.has(t) ? { ...transformerOut[t]!, bottom: tallBottomRightOf(transformerOut[t]!), lv: trWithLv.has(t) && !gscBranch.has(t), ...(gscBranch.has(t) ? { gscY: gscBranch.get(t)!.y } : {}) } : null)),
    end: spineY,
  };
  return { symbols, wires, frames, bounds: { x0, y0, x1, y1 }, taps };
}

/* ------------------------------------------------------------------ */
/* 文字の置き場所を、線・記号・ほかの文字から離す                          */
/* ------------------------------------------------------------------ */

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 文字の周りに空けておく余白（線・記号・ほかの文字に、これ以上は近づけない） */
export const LABEL_CLEAR = 3;
/** 文字を動かして探す間隔と、動かしてよい上限 */
const NUDGE_STEP = 4;
const NUDGE_MAX = 96;

/** 文字の並びが占める範囲。y は1行目のベースライン */
/**
 * トリップコイルへの点線を引き始める x（記号の左端から）。
 * 開閉器・遮断器の可動刃（斜めの線）は、すべて主回路の縦線の左側にあるので、点線は、記号の真ん中（縦線の位置）から引く。
 * （刃が右にある記号を、手で足したときだけは、刃に触れた点から引く。刃を突き抜けない）
 */
function dashedStartX(def: SymbolDef, axisX: number, centerY: number): number {
  let x = axisX;
  let hit = Infinity;
  for (const sh of def.shapes) {
    if (sh.k !== 'line' || sh.x1 === sh.x2 || sh.y1 === sh.y2) continue;
    const lo = Math.min(sh.y1, sh.y2);
    const hi = Math.max(sh.y1, sh.y2);
    if (centerY < lo || centerY > hi) continue;
    const xi = sh.x1 + ((sh.x2 - sh.x1) * (centerY - sh.y1)) / (sh.y2 - sh.y1);
    if (xi > axisX + 0.5 && xi < hit) hit = xi;
  }
  if (hit !== Infinity) x = hit;
  return x;
}

/** 点線（トリップコイルとの連動）が、開閉器の文字にかからないよう、文字を点線の上へ動かす */
function keepLabelAbove(sym: PlacedSymbol, lineY: number, avoid?: Rect): void {
  if (sym.label.length === 0) return;
  const r = labelRect(sym.labelAt, sym.label);
  if (r.y0 < lineY + 4 && r.y1 > lineY - 4) sym.labelAt = { ...sym.labelAt, y: sym.labelAt.y - (r.y1 - (lineY - 6)) };
  // 点線の先のTC（トリップコイル）の箱にも、かからないようにする（定格の文字が長いと、TCの上までのびる）
  if (avoid) {
    const r2 = labelRect(sym.labelAt, sym.label);
    if (r2.x0 < avoid.x1 + 4 && avoid.x0 - 4 < r2.x1 && r2.y0 < avoid.y1 && avoid.y0 - 4 < r2.y1) sym.labelAt = { ...sym.labelAt, y: sym.labelAt.y - (r2.y1 - (avoid.y0 - 4)) };
  }
}

export function labelRect(at: { x: number; y: number; anchor: 'start' | 'middle' | 'end' }, lines: string[]): Rect {
  const w = labelWidth(lines);
  const x0 = at.anchor === 'start' ? at.x : at.anchor === 'end' ? at.x - w : at.x - w / 2;
  return {
    x0,
    y0: at.y - LABEL_FONT * 0.85,
    x1: x0 + w,
    y1: at.y + (lines.length - 1) * LABEL_LINE + LABEL_FONT * 0.25,
  };
}

const grow = (r: Rect, m: number): Rect => ({ x0: r.x0 - m, y0: r.y0 - m, x1: r.x1 + m, y1: r.y1 + m });
const rectsOverlap = (a: Rect, b: Rect): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** 線分が長方形に入り込むか（端が中にある、または辺と交わる） */
function segmentHitsRect(w: Wire, r: Rect): boolean {
  const inside = (x: number, y: number) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1;
  if (inside(w.x1, w.y1) || inside(w.x2, w.y2)) return true;
  // 縦・横の線（ほとんどすべて）は、範囲の重なりだけで足りる
  if (w.x1 === w.x2) return w.x1 > r.x0 && w.x1 < r.x1 && Math.max(w.y1, w.y2) > r.y0 && Math.min(w.y1, w.y2) < r.y1;
  if (w.y1 === w.y2) return w.y1 > r.y0 && w.y1 < r.y1 && Math.max(w.x1, w.x2) > r.x0 && Math.min(w.x1, w.x2) < r.x1;
  // 斜めの線は、長方形の4辺との交差を調べる
  const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) => {
    const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
    const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
    const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
    return d1 * d2 < 0 && d3 * d4 < 0;
  };
  const edges: [number, number, number, number][] = [
    [r.x0, r.y0, r.x1, r.y0],
    [r.x1, r.y0, r.x1, r.y1],
    [r.x1, r.y1, r.x0, r.y1],
    [r.x0, r.y1, r.x0, r.y0],
  ];
  return edges.some(([a, b, c, d]) => cross(w.x1, w.y1, w.x2, w.y2, a, b, c, d));
}

interface LabelPlacement {
  at: { x: number; y: number; anchor: 'start' | 'middle' | 'end' };
  rect: Rect;
}

/**
 * 文字（記号の横の文字）のぶつかりを調べる。
 * 文字の周りに margin だけ余白を取り、そこに線・ほかの記号・ほかの文字が入ったら「ぶつかり」とする。
 * 返り値は、ぶつかっているものの説明。何も無ければ空。
 */
export function findLabelCollisions(
  d: Pick<DrawingLayout, 'symbols' | 'wires' | 'frames'>,
  margin = LABEL_CLEAR,
): string[] {
  const out: string[] = [];
  // 作図が終わったあとの図面を調べる：記号は、いまの（新しい）形で見る
  const boxes = d.symbols.map((s) => {
    const rb = rotatedBox(currentSymbol(s.symbolId).box, s.rotate);
    return { id: s.id, abbr: currentSymbol(s.symbolId).abbr, rect: { x0: s.x + rb.dx, y0: s.y + rb.dy, x1: s.x + rb.dx + rb.w, y1: s.y + rb.dy + rb.h } };
  });
  const labeled = d.symbols.filter((s) => s.label.length > 0);
  labeled.forEach((s, i) => {
    const r = grow(labelRect(s.labelAt, s.label), margin);
    const name = `「${s.label[0]}」`;
    for (const w of d.wires) if (segmentHitsRect(w, r)) out.push(`${name} が線に近すぎます`);
    for (const b of boxes) if (b.id !== s.id && rectsOverlap(r, b.rect)) out.push(`${name} が記号（${b.abbr}）に近すぎます`);
    for (const f of d.frames) {
      // 枠の線は、その枠の幅だけ（ほかのエリアの枠の線は、横へ続いていない）
      if (segmentHitsRect({ x1: f.x, y1: f.y, x2: f.x + f.w, y2: f.y }, r)) out.push(`${name} が枠の線に近すぎます`);
    }
    for (const o of labeled.slice(i + 1)) {
      if (rectsOverlap(r, grow(labelRect(o.labelAt, o.label), 0))) out.push(`${name} が文字「${o.label[0]}」に近すぎます`);
    }
  });
  return out;
}

/**
 * 文字の置き場所を決め直す。
 *
 * 上にある記号から順に、いまの場所が線・記号・ほかの文字にぶつからないか調べ、
 * ぶつかるなら、近い順に「少し上下にずらす」「反対側（左右）へ移す」を試して、
 * 最初に空いたところへ置く。どこも空かないときは、ぶつかりがいちばん少ない場所に置く。
 * 記号から離れすぎないよう、動かすのは記号の上下の範囲＋少しまで。
 */
function avoidLabelCollisions(symbols: PlacedSymbol[], wires: Wire[], frames: FrameMark[]): void {
  const boxes = symbols.map((s) => {
    const rb = rotatedBox(getSymbol(s.symbolId).box, s.rotate);
    return { id: s.id, rect: { x0: s.x + rb.dx, y0: s.y + rb.dy, x1: s.x + rb.dx + rb.w, y1: s.y + rb.dy + rb.h } };
  });
  const frameLines: Wire[] = frames.map((f) => ({ x1: -1e5, y1: f.y, x2: 1e5, y2: f.y }));
  const placed: Rect[] = [];

  const order = symbols.filter((s) => s.label.length > 0).sort((a, b) => a.y - b.y);
  for (const s of order) {
    const def = getSymbol(s.symbolId);
    const rb = rotatedBox(def.box, s.rotate);
    const symTop = s.y + rb.dy;
    const symBottom = symTop + rb.h;
    const lines = s.label;
    const originalAt = s.labelAt;

    const collisions = (at: LabelPlacement['at']): number => {
      const r = grow(labelRect(at, lines), LABEL_CLEAR);
      let n = 0;
      for (const w of wires) if (segmentHitsRect(w, r)) n++;
      for (const w of frameLines) if (segmentHitsRect(w, r)) n++;
      for (const b of boxes) if (b.id !== s.id && rectsOverlap(r, b.rect)) n++;
      // 自分の記号とは、本体の枠（labelBody）があればその枠で、重なりを見る（外形より内側にあるため）
      const own = boxes.find((b) => b.id === s.id)!.rect;
      const ownRect = def.labelBody && s.rotate === 0 ? { ...own, x0: s.x + def.labelBody.x0, x1: s.x + def.labelBody.x1 } : own;
      if (rectsOverlap(r, ownRect)) n++;
      for (const p of placed) if (rectsOverlap(r, grow(p, 1))) n++;
      return n;
    };
    // 記号から離れすぎない範囲か（文字の中心が、記号の上下の範囲＋30以内）
    const near = (at: LabelPlacement['at']): boolean => {
      const r = labelRect(at, lines);
      const cy = (r.y0 + r.y1) / 2;
      return cy >= symTop - 30 && cy <= symBottom + 30;
    };

    // 候補：いまの場所 → 上下に少しずつずらす → 反対側 → 反対側で上下にずらす
    const candidates: { at: LabelPlacement['at']; cost: number }[] = [{ at: originalAt, cost: 0 }];
    const shifts: number[] = [];
    for (let k = 1; k * NUDGE_STEP <= NUDGE_MAX; k++) shifts.push(k * NUDGE_STEP, -k * NUDGE_STEP);
    for (const dy of shifts) candidates.push({ at: { ...originalAt, y: originalAt.y + dy }, cost: Math.abs(dy) });
    if (originalAt.anchor !== 'middle') {
      const flipped =
        originalAt.anchor === 'start'
          ? { x: s.x + (s.rotate === 0 ? sideLabelOrigin(def, 'left', 10, 0).x : rb.dx - 10), anchor: 'end' as const }
          : { x: s.x + (s.rotate === 0 ? sideLabelOrigin(def, 'right', 10, 0).x : rb.dx + rb.w + 10), anchor: 'start' as const };
      candidates.push({ at: { ...originalAt, ...flipped }, cost: 40 });
      for (const dy of shifts) {
        candidates.push({ at: { ...originalAt, ...flipped, y: originalAt.y + dy }, cost: 40 + Math.abs(dy) });
      }
    }

    let best = { at: originalAt, bad: collisions(originalAt), cost: 0 };
    if (best.bad > 0) {
      for (const c of candidates.slice(1)) {
        if (!near(c.at)) continue;
        const bad = collisions(c.at);
        if (bad < best.bad || (bad === best.bad && c.cost < best.cost && bad === 0)) {
          best = { at: c.at, bad, cost: c.cost };
        }
        if (bad === 0) break;
      }
    }
    // 4刻みで空きが見つからなかったときだけ、その半分の刻み（2・6・10…）でも探す（すき間が狭いとき、刻みの間に収まることがある）
    if (best.bad > 0) {
      const fine = candidates
        .filter((c) => c.at.y !== originalAt.y || c.at.x !== originalAt.x)
        .flatMap((c) => [{ at: { ...c.at, y: c.at.y + NUDGE_STEP / 2 }, cost: c.cost + 1 }, { at: { ...c.at, y: c.at.y - NUDGE_STEP / 2 }, cost: c.cost + 1 }]);
      for (const c of fine) {
        if (!near(c.at)) continue;
        if (collisions(c.at) === 0) {
          best = { at: c.at, bad: 0, cost: c.cost };
          break;
        }
      }
    }
    s.labelAt = best.at;
    placed.push(labelRect(best.at, lines));
  }
}

/** 図面の格子の刻み。移動・伸縮はこの単位に吸着させる */
/**
 * 記号を回したあとの、接続点の位置（記号の左上からの相対）。
 * 画面に描くときは箱の中心まわりに回しているので、計算もそこに揃える。
 * ここがずれると、線の端が接続点から外れて印刷で目立つ。
 * 90度の倍数は三角関数を使わずに出して、誤差を残さない。
 */
export function rotatedPort(
  box: { w: number; h: number },
  x: number,
  y: number,
  deg: number,
): [number, number] {
  const cx = box.w / 2;
  const cy = box.h / 2;
  const dx = x - cx;
  const dy = y - cy;
  const d = ((deg % 360) + 360) % 360;
  if (d === 0) return [x, y];
  if (d === 90) return [cx - dy, cy + dx];
  if (d === 180) return [cx - dx, cy - dy];
  if (d === 270) return [cx + dy, cy - dx];
  const rad = (d * Math.PI) / 180;
  return [cx + dx * Math.cos(rad) - dy * Math.sin(rad), cy + dx * Math.sin(rad) + dy * Math.cos(rad)];
}

/**
 * 記号を回したあとの外形。dx・dy は記号の左上から見た、見えている左上のずれ。
 * 縦長の記号を90°回すと、箱の中心はそのままで左右にはみ出す。
 */
export function rotatedBox(
  box: { w: number; h: number },
  deg: number,
): { dx: number; dy: number; w: number; h: number } {
  const d = ((deg % 360) + 360) % 360;
  if (d === 90 || d === 270) {
    return { dx: (box.w - box.h) / 2, dy: (box.h - box.w) / 2, w: box.h, h: box.w };
  }
  return { dx: 0, dy: 0, w: box.w, h: box.h };
}

export const GRID = 2;

/** 格子に吸着させる */
export const snap = (v: number): number => Math.round(v / GRID) * GRID;

/** 線を縦か横のどちらかに揃える（斜めにしない） */
export function straighten(x1: number, y1: number, x2: number, y2: number): [number, number, number, number] {
  return Math.abs(x2 - x1) <= Math.abs(y2 - y1) ? [x1, y1, x1, y2] : [x1, y1, x2, y1];
}


/**
 * 主回路の縦線（x=0）から右へ出るケーブルの線の高さを決める。
 * 指定の高さ y で、右にある記号・文字・横の線にぶつかる（または、主回路の縦線の上にある記号の中になる）ときは、
 * 近くの、ぶつからない高さ（上下 60 まで、2刻み）に変える。見つからなければ、指定の高さのまま。
 * lowest は、これより下にはずらさない高さ（高圧母線の少し上）。
 */
function clearRunY(area: AreaLayout, y: number, lowest: number): number {
  const hits: Rect[] = [];
  const spine: Rect[] = [];
  for (const s of area.symbols) {
    const def = findSymbol(s.symbolId);
    if (!def) continue;
    const rb = rotatedBox(def.box, s.rotate);
    const r = { x0: s.x + rb.dx, y0: s.y + rb.dy, x1: s.x + rb.dx + rb.w, y1: s.y + rb.dy + rb.h };
    if (r.x0 < 0 && r.x1 > 0) spine.push(r);
    else hits.push(r);
    if (s.label.length > 0) hits.push(labelRect(s.labelAt, s.label));
  }
  for (const w of area.wires) {
    if (Math.abs(w.y1 - w.y2) < 0.01 && Math.abs(w.x1 - w.x2) > 0.5) {
      hits.push({ x0: Math.min(w.x1, w.x2), y0: w.y1 - 3, x1: Math.max(w.x1, w.x2), y1: w.y1 + 3 });
    }
  }
  const ok = (yy: number): boolean => {
    if (yy > lowest) return false;
    if (spine.some((r) => yy > r.y0 - 2 && yy < r.y1 + 2)) return false;
    const band = { y0: yy - 4, y1: yy + 4 };
    return !hits.some((r) => r.x1 > 4 && r.y0 < band.y1 && r.y1 > band.y0);
  };
  if (ok(y)) return y;
  for (let d = 2; d <= 60; d += 2) {
    if (ok(y + d)) return y + d;
    if (ok(y - d)) return y - d;
  }
  return y;
}

/** エリアどうしの横の間隔（枠と枠のあいだ。エリアをつなぐケーブルを引くところ） */
const AREA_GAP = 172;
/** エリアの外枠と、エリアの中身（記号・文字）の間の余白 */
const FRAME_PAD = 16;
/** エリアをつなぐ線と、エリアの枠の辺との、最小の間隔（これより近く、辺に沿って通るときは、枠を縮める・広げる） */
const EDGE_CLEAR = 12;
/** 分岐の位置から、主回路の端子の前後に空ける距離 */
const TAP_OFFSET = 8;
/** 接地コンデンサ（GSC）を、変圧器の二次側から右へ分けるときの、分かれる点の深さと、横の長さ（送り出しの並びの文字の幅より外） */
const GSC_DROP = 14;
const GSC_SIDE = 150;
/**
 * 母線連絡の遮断器を、A系の母線の右はし（xa）と、B系の母線の左はし（xb）のあいだ（高さ y）に、横向きに置いて、線でつなぐ（第23弾）。
 *   ・2個：A系側の遮断器（×印が左＝A系の母線の側）と、B系側の遮断器（×印が右＝B系の母線の側）。2台のあいだは、電線か、ケーブル（端末が向かい合う）
 *   ・1個だけ（single）：遮断器を1台。×印は、常用系統（A系）の側
 * 置く位置は、2つの母線の真ん中。遮断器の文字は、遮断器の下に書く
 */
/** 母線連絡（遮断器・つなぎ）が、横に並んだときの、全体の長さ。2つのエリアのあいだの広さを決めるのに使う */
function busTieSpan(allItems: PlacedItem[], single: boolean): number {
  const tieA = allItems.find((i) => i.kind === 'tie' && i.role === 'bus-tie');
  const defA = tieA ? findSymbol(tieA.symbolId) : undefined;
  if (!tieA || !defA) return 0;
  if (single) return defA.box.h;
  const tieB = allItems.find((i) => i.kind === 'tie' && i.role === 'a2:bus-tie');
  const defB = tieB ? findSymbol(tieB.symbolId) : undefined;
  const hasHeads = allItems.some((i) => i.kind === 'tie' && i.role === 'bus-tie-cable') && allItems.some((i) => i.kind === 'tie' && i.role === 'a2:bus-tie-cable');
  const headLen = hasHeads ? getSymbol('cable-head').box.h : 0;
  return defA.box.h + (hasHeads ? headLen * 2 + 16 : 24) + (defB?.box.h ?? 0);
}

function placeBusTie(
  allItems: PlacedItem[],
  symbols: PlacedSymbol[],
  wires: Wire[],
  at: { xa: number; xb: number; y: number; /** A系の母線の右はしから、この分だけ右へ寄せて置く（A系から送り出す線の並びが、すきまの左に入るとき） */ shift?: number },
  single: boolean,
): void {
  const tieA = allItems.find((i) => i.kind === 'tie' && i.role === 'bus-tie');
  const tieB = allItems.find((i) => i.kind === 'tie' && i.role === 'a2:bus-tie');
  const defA = tieA ? findSymbol(tieA.symbolId) : undefined;
  if (!tieA || !defA) return;
  const defB = tieB ? findSymbol(tieB.symbolId) : undefined;
  const headA = allItems.find((i) => i.kind === 'tie' && i.role === 'bus-tie-cable');
  const headB = allItems.find((i) => i.kind === 'tie' && i.role === 'a2:bus-tie-cable');
  const defH = headA ? findSymbol(headA.symbolId) : undefined;
  const cable = !single && !!headA && !!headB && !!defH;
  const { xa, xb, y } = at;
  const shift = at.shift ?? 0;
  /** 遮断器・端末の長さ（横向きに置くので、記号の高さ） */
  const lenA = defA.box.h;
  const lenB = !single && defB ? defB.box.h : 0;
  const headLen = cable && defH ? defH.box.h : 0;
  const CABLE_RUN = 16;
  const joint = single ? 0 : cable ? headLen * 2 + CABLE_RUN : 24;
  const total = lenA + joint + lenB;
  let x = (xa + shift + xb) / 2 - total / 2;
  /** 回した記号を、中心（cx, y）に置く。接続点（左右の端の位置）を返す */
  const put = (item: PlacedItem, def: SymbolDef, rot: number, cx: number, label: boolean) => {
    const rb = rotatedBox(def.box, rot);
    const sx = cx - rb.dx - rb.w / 2;
    const sy = y - rb.dy - rb.h / 2;
    symbols.push({
      id: item.id,
      role: item.role,
      symbolId: item.symbolId,
      x: sx,
      y: sy,
      rotate: rot,
      label: label ? item.label : [],
      labelAt: { x: cx, y: y + rb.h / 2 + 12, anchor: 'middle' },
    });
    const pt = (id: string): number => {
      const p = def.ports.find((q) => q.id === id) ?? def.ports[0]!;
      return sx + rotatedPort(def.box, p.x, p.y, rot)[0];
    };
    return { inX: pt('in'), outX: pt('out') };
  };
  const wire = (x1: number, x2: number) => {
    if (Math.abs(x2 - x1) > 0.01) wires.push({ x1, y1: y, x2, y2: y });
  };
  // A系側の遮断器：×印（上の端＝入口）が、左（A系の母線の側）。270°回すと、上が左になる
  const a = put(tieA, defA, 270, x + lenA / 2, true);
  wire(xa, a.inX);
  x += lenA;
  if (single || !tieB || !defB) {
    wire(a.outX, xb);
    return;
  }
  // 2個：あいだを、電線かケーブルでつなぐ。B系側の遮断器は、×印（入口）が右（B系の母線の側）。90°回すと、上が右になる
  if (cable && defH && headA && headB) {
    const h1 = put(headA, defH, 270, x + headLen / 2, false);
    wire(a.outX, h1.inX);
    const h2 = put(headB, defH, 90, x + joint - headLen / 2, false);
    wire(h1.outX, h2.outX);
    const b = put(tieB, defB, 90, x + joint + lenB / 2, true);
    wire(h2.inX, b.outX);
    wire(b.inX, xb);
  } else {
    const b = put(tieB, defB, 90, x + joint + lenB / 2, true);
    wire(a.outX, b.outX);
    wire(b.inX, xb);
  }
}

/** 2回線受電（形B）：切替用LBSの出口から、2本が合流する高さまでの距離 */
const MERGE_DROP = 10;
/** 2回線受電（形C）：直前の機器の出口から、合流点までの距離 */
const JUNCTION_DROP = 24;
/** 同じエリアから出る、高さの違う線の幹どうしの間隔 */
const TRUNK_STEP = 10;
/** 送り出しの開閉器の縦の並び：すきまの左の端から並びの縦線まで／並びから右へ伸びる幅（文字まで）／DGR・TCがあるときの幅／並びどうしの間隔／ZCTの二次側からDGRまで */
const STACK_LEFT = 44;
const STACK_W = 96;
const STACK_W_GROUND = 164;
const STACK_STEP = 40;
const DGR_OFFSET = 40;
/** LAの上に開閉器が付くとき、開閉器の下端からLAの上端までの線の長さ */
const HANG_GAP = 14;
/** ケーブル端末から、幹の縦線までの距離 */
const HEAD_MARGIN = 10;
/** 送り出しの開閉器の前後・あいだの線の長さ */
const SENDOUT_GAP = 16;
/** 同じ位置から出る、ケーブルの線が2本以上あるとき、外側の線の端末を、内側より、この分だけ下に置く（横の線が、内側の並びを横切らないように） */
const DROP_STEP = 34;
/** 同じ位置から出るケーブルの線が2本以上あるとき、縦に上がる線どうしの間隔（くっついて、1本に見えないように） */
const GROUP_STEP = 24;
/** ケーブルが、エリアの枠の上端より上を通る高さ */
const LINK_RISE = 40;
/** 段と段のあいだに、最低限あける広さ（上の段の下端から、通路まで） */
const ROW_MARGIN = 76;

/**
 * 構成データを、図面上の座標に落とす。
 * 受電設備エリアが1か所なら、そのまま1か所ぶんを置く。
 * 2か所以上のときは、エリアごとに配置して、枠の上端をそろえて左から右へ並べ、
 * 前のエリアの指定の位置から、ケーブルの線を引いてつなぐ。
 */
/**
 * 構成データを、図面上の座標に落とす。
 * 位置は、VCT・CT・ZCTの以前の形（縦線・入口・出口あり）で決め、最後に、線の上に乗せる新しい形に直す（onwire.ts）。
 */
export function layout(allItems: PlacedItem[], answers: Answers): DrawingLayout {
  return convertOnWire(layoutAll(allItems, answers));
}

/** 並べ方を「つなぎ元の真下に、つなぎ先を置く」に決めて作る（検査・調査用） */
export const layoutLevels = (allItems: PlacedItem[], answers: Answers): DrawingLayout => convertOnWire(layoutAll(allItems, answers, 'levels'));
export const layoutCompactLevels = (allItems: PlacedItem[], answers: Answers): DrawingLayout => convertOnWire(layoutAll(allItems, answers, 'compact'));

/** 並べ方を「番号順に、左から右へ、段に折り返す」に決めて作る（検査・調査用） */
export const layoutRowsOnly = (allItems: PlacedItem[], answers: Answers): DrawingLayout => convertOnWire(layoutAll(allItems, answers, 'auto'));

/** 新しい形に直す前の、自動作図の結果（VCT・CT・ZCTが、以前の形の位置にある）。古い形の図面を作る、試験のためだけに使う */
export const layoutChain = (allItems: PlacedItem[], answers: Answers): DrawingLayout => layoutAll(allItems, answers);

/** 段組みの指定：エリアごとの段の番号と、段ごとの枠の上端の高さ（第21弾 項目20の8） */
interface RowsInput {
  /** 並べる順（エリアの番号の並び）。同じ段の中では、左から右への順 */
  order: number[];
  rowOf: number[];
  rowTops: number[];
}

/** 段組みで並べたあとの、測定の結果（段の数・段ごとの枠の上端・段の間が足りているか） */
interface RowsMeasure {
  rows: number;
  order: number[];
  rowOf: number[];
  /** 実際に使った、段ごとの枠の上端の高さ */
  rowTops: number[];
  /** 上の段の下端・通路の広さから、必要な、段ごとの枠の上端の高さ（足りていれば、rowTops と同じか、それ以下） */
  needTops: number[];
}

/**
 * 受電設備エリアが2か所以上のとき：エリアが多くて、横一列では用紙に小さく収まるときは、段に分けて並べる（rows.ts）。
 * 段の間（通路）の広さは、並べてみて、実際の高さを測り、足りなければ、広げて、並べ直す。
 */
function layoutAll(allItems: PlacedItem[], answers: Answers, force?: 'auto' | 'levels' | 'compact'): DrawingLayout {
  const areaNos = [...new Set(allItems.map((i) => i.area ?? 0))].sort((a, b) => a - b);
  if (areaNos.length <= 1) return layoutArea(allItems.filter((i) => i.kind !== 'link' && i.kind !== 'sendout' && i.kind !== 'tie'), answers);
  /** 並べ方（auto：番号順・折り返し。levels：つなぎ元の真下の段に、つなぎ先を置く）ごとに、段の間の広さを、測って合わせる */
  const run = (mode: 'auto' | 'levels' | 'compact'): { drawing: DrawingLayout; rows: number; rowOf: number[] } | null => {
    let plan: RowsInput | undefined;
    let last: ReturnType<typeof layoutMulti> | null = null;
    for (let pass = 0; pass < 6; pass++) {
      const r = layoutMulti(allItems, answers, plan, mode);
      last = r;
      if (r.measure.rows <= 1) return mode !== 'auto' ? null : { drawing: r.drawing, rows: 1, rowOf: r.measure.rowOf };
      const { needTops, rowTops, rowOf, order } = r.measure;
      // 足りていて、余りが少し（80以下）なら、これでよい
      if (needTops.every((t, i) => t <= rowTops[i]! + 0.5 && rowTops[i]! - t <= 80)) return { drawing: r.drawing, rows: r.measure.rows, rowOf };
      // はじめの数回は、測った高さに合わせる（足りないところは広げ、余っているところは詰める）。そのあとは、広げるだけ（行ったり来たりしない）
      plan = { order, rowOf, rowTops: needTops.map((t, i) => (pass < 3 ? t : Math.max(t, rowTops[i]!))) };
    }
    const r = layoutMulti(allItems, answers, plan, mode);
    void last;
    return r.measure.rows <= 1 && mode !== 'auto' ? null : { drawing: r.drawing, rows: r.measure.rows, rowOf: r.measure.rowOf };
  };
  if (force === 'levels') return (run('levels') ?? run('auto')!).drawing;
  if (force === 'compact') return (run('compact') ?? run('levels') ?? run('auto')!).drawing;
  const a = run('auto')!;
  if (force === 'auto') return a.drawing;
  // つなぎ元と同じキュービクルの中に収めるエリアがあるときは、並べ方は決まっている（ほかの並べ方と比べない）
  if (allItems.some((i) => i.kind === 'link' && i.link?.merge)) return a.drawing;
  // 段に分けたとき（1段で読める小さな図面は、これまでどおり）：「つなぎ元の真下に、つなぎ先を置く」並べ方も試し、用紙に収めたときの文字の大きさと、線の交差・長さで、よいほうを選ぶ
  const parentOf = areaNos.map((n) => {
    const l = allItems.find((i) => i.kind === 'link' && (i.area ?? 0) === n)?.link;
    return l && l.from < n ? l.from : null;
  });
  // 1段に並んだ小さな図面でも、1か所のエリアから、2か所以上へ分かれる（枝分かれの形）ときは、「つなぎ元の真下に、つなぎ先を置く」並べ方も試す
  // （元の図面は、枝分かれの形に描かれることが多い。縦長の用紙に、大きく収まる）
  // （1か所のエリアが2か所へ分かれる、3か所までの図面。4か所以上は、横に長いので、これまでどおり、1段に並べる）
  const branching = areaNos.length <= 3 && parentOf.some((q, i) => q !== null && parentOf.filter((r, j) => r === q && j !== i).length > 0);
  if (a.rows <= 1 && !branching) return a.drawing;
  const lv = levelPlan(parentOf);
  if (!lv || lv.rowOf.every((r, i) => r === a.rowOf[i])) return a.drawing;
  const b = run('levels');
  if (!b) return a.drawing;
  // 1段で並んでいたもの：枝分かれの形は、ケーブルの線が、これまでより交わらないときだけ選ぶ
  if (a.rows <= 1 && (b.drawing.cableCrossings ?? 0) > (a.drawing.cableCrossings ?? 0)) return a.drawing;
  const ab = betterOf(a.drawing, b.drawing);
  // 詰めた並べ方（いちばん下の段の、末端のエリアを、つなぎ元の横に置いて、段を1つ減らす。元の図面の並べ方）も試す。
  // 枝分かれの形が選ばれたときだけ。段が減るなら、文字が1割小さくなるまでは、こちらを選ぶ。ケーブルの線が、より交わるときは選ばない
  // （丸栄の見本と比べて、利用者が決めた。2027-01-02）
  if (ab !== b.drawing) return ab;
  const c = levelPlan(parentOf, true) ? run('compact') : null;
  if (!c || c.rows >= b.rows || (c.drawing.cableCrossings ?? 0) > (b.drawing.cableCrossings ?? 0)) return ab;
  return sheetScale(c.drawing) >= sheetScale(b.drawing) * COMPACT_MIN_SCALE ? c.drawing : ab;
}

/** 詰めた並べ方（段を減らす）を選ぶのは、文字の大きさが、これ以上のとき（段を減らさない並べ方に比べて） */
const COMPACT_MIN_SCALE = 0.9;
/** 用紙に収めたときの倍率（大きいほど、文字が大きい） */
function sheetScale(d: DrawingLayout): number {
  const w = Math.max(1, d.bounds.x1 - d.bounds.x0);
  const h = Math.max(1, d.bounds.y1 - d.bounds.y0);
  // 用紙の向き（横・縦）は、あとで選べるので、収まりのよい向きで測る
  return Math.max(Math.min(SHEET_W / w, SHEET_H / h), Math.min(SHEET_H / w, SHEET_W / h));
}
/** ケーブルの線の、全体の長さ */
function linkLength(d: DrawingLayout): number {
  return d.wires.filter((w) => w.dashed).reduce((t, w) => t + Math.abs(w.x2 - w.x1) + Math.abs(w.y2 - w.y1), 0);
}
/**
 * 2つの並べ方を比べる。点数＝用紙に収めたときの倍率（文字の大きさ）÷（1＋線の交差の数÷30）。点数が高いほうを選ぶ。
 * ただし、文字が、もう一方の0.6倍より小さくなる並べ方は、選ばない。ケーブルの線が長くなる並べ方も、同じ点数なら選ばない。
 */
function betterOf(a: DrawingLayout, b: DrawingLayout): DrawingLayout {
  const sa = sheetScale(a);
  const sb = sheetScale(b);
  if (sb < sa * 0.6) return a;
  const pa = sa / (1 + (a.cableCrossings ?? 0) / 30);
  const pb = sb / (1 + (b.cableCrossings ?? 0) / 30);
  if (pb > pa * 1.05) return b;
  if (pb >= pa * 0.95 && linkLength(b) < linkLength(a) * 0.9) return b;
  return a;
}

/** 構内柱（架空電線が通る電柱）の丸の、右の端（主回路の縦線からの距離）。ここから、架空電線を分ける（第24弾 項目5） */
const OH_POLE_TAP_X = 14;

/** 2回線受電（本線予備線）か（A系・B系が、横に並ぶ） */
function isDualPair(answers: Answers): boolean {
  return String(answers.dualFeed ?? 'no') === 'yes';
}
/** 2回線受電の結線の形（a：VCT 2台・回線ごとに受電VCB／b：切替用LBS 2台で合流／c：回線ごとにDS・VCB、合流してVCT 1台） */
const dualFormOf = (answers: Answers): string => String(answers.dualForm ?? 'a');

/** 2回線受電（形D）：A系の電柱・区分開閉器を、電源切替開閉器の真上から、左へずらす量（最小）。B系は、電源切替開閉器の真上から、同じだけ右に置く（第22弾 項目3）。
 * A系・B系の記号・文字がぶつかるときは、ぶつからないところまで広げる（dualDSpacing） */
const DUAL_D_DX = 150;
/** 形Dで、A系・B系の記号・文字のあいだに、最低限あける間隔 */
const DUAL_D_CLEAR = 8;

/** 記号（回したあとの外形）・文字・線の、四角の範囲 */
function rectsOf(r: AreaLayout, keep: (y: number) => boolean): { x0: number; y0: number; x1: number; y1: number }[] {
  const out: { x0: number; y0: number; x1: number; y1: number }[] = [];
  for (const sy of r.symbols) {
    if (!keep(sy.y)) continue;
    const rb = rotatedBox(getSymbol(sy.symbolId).box, sy.rotate);
    out.push({ x0: sy.x + rb.dx, y0: sy.y + rb.dy, x1: sy.x + rb.dx + rb.w, y1: sy.y + rb.dy + rb.h });
    if (sy.label.length > 0) out.push(labelRect(sy.labelAt, sy.label));
  }
  for (const w of r.wires) {
    if (!keep(Math.min(w.y1, w.y2))) continue;
    out.push({ x0: Math.min(w.x1, w.x2), y0: Math.min(w.y1, w.y2), x1: Math.max(w.x1, w.x2), y1: Math.max(w.y1, w.y2) });
  }
  return out;
}

/**
 * 形Dの、A系（左へずらす）・B系（右に置く）の、ずらす量。A系の電柱の上の部分と、B系の記号・文字が、ぶつからない、いちばん小さい量（DUAL_D_DX 以上）。
 * 上端をそろえて並べたときの位置で調べる
 */
function dualDSpacing(a: AreaLayout, b: AreaLayout): number {
  const lim = a.taps.dualDt?.y ?? Infinity;
  const ra = rectsOf(a, (y) => y < lim - 0.5);
  const dyB = dualDInletTop(a) - dualDInletTop(b);
  const rb = rectsOf(b, () => true).map((q) => ({ ...q, y0: q.y0 + dyB, y1: q.y1 + dyB }));
  const hit = (dx: number) =>
    ra.some((p) => rb.some((q) => p.x0 - dx < q.x1 + dx + DUAL_D_CLEAR && q.x0 + dx < p.x1 - dx + DUAL_D_CLEAR && p.y0 < q.y1 + DUAL_D_CLEAR && q.y0 < p.y1 + DUAL_D_CLEAR));
  for (let dx = DUAL_D_DX; dx < DUAL_D_DX + 400; dx += 5) if (!hit(dx)) return dx;
  return DUAL_D_DX + 400;
}
/** 形D：B系の線の下端から、電源切替開閉器の左右の接続点までの、最小の長さ（ケーブルが無いときの、A系と同じ） */
const DUAL_D_MARGIN = 25;
/** 引込盤の枠：上は、ケーブルの受ける側の端末の上から、この分あける。左右は、中身から、この分あける */
const BOARD_PAD = 18;
const BOARD_SIDE = 50;

/** 形DのA系：電源切替開閉器より上の記号・線を、左へずらす（中身の外形も、求め直す） */
function shiftDualDInlet(r: AreaLayout, dx: number): void {
  const t = r.taps.dualDt;
  if (!t) return;
  const above = (y: number) => y < t.y - 0.5;
  for (const sy of r.symbols) {
    if (!above(sy.y) || sy.role === 'dual-dt-pole') continue;
    sy.x -= dx;
    sy.labelAt = { ...sy.labelAt, x: sy.labelAt.x - dx };
  }
  for (const w of r.wires) {
    if (Math.max(w.y1, w.y2) > t.y + 0.5) continue;
    w.x1 -= dx;
    w.x2 -= dx;
  }
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const sy of r.symbols) {
    const rb = rotatedBox(getSymbol(sy.symbolId).box, sy.rotate);
    x0 = Math.min(x0, sy.x + rb.dx);
    x1 = Math.max(x1, sy.x + rb.dx + rb.w);
    if (sy.label.length > 0) {
      const lr = labelRect(sy.labelAt, sy.label);
      x0 = Math.min(x0, lr.x0);
      x1 = Math.max(x1, lr.x1);
    }
  }
  for (const w of r.wires) {
    x0 = Math.min(x0, w.x1, w.x2);
    x1 = Math.max(x1, w.x1, w.x2);
  }
  for (const f of r.frames) {
    x0 = Math.min(x0, f.x);
    x1 = Math.max(x1, f.x + f.w);
  }
  r.bounds = { ...r.bounds, x0: Math.min(r.bounds.x0, x0), x1: Math.max(r.bounds.x1, x1) };
}

/** その高さより下にある、記号・文字・線・枠の、左右の範囲 */
/**
 * 文字と線の重なりを、あとから直す（丸栄の読み取りで見つかった。2027-01-02）。
 * ・エリアの枠の名前：エリアへ下りる線が、名前を横切るときは、名前を、その線の右へずらす（枠の幅の中で）。
 * ・エリアどうしをつなぐケーブルの文字（「埋ケ／CVT／6600V 38mm2 - m」など）：ほかの線・記号・文字と重なるときは、
 *   つなぐ先へ下りる縦線の右 → 上へ1行ずつ、の順に、重ならない場所を探して移す（見つからなければ、そのまま）
 */
function clearTextsOffLines(symbols: PlacedSymbol[], wires: Wire[], frames: FrameMark[], texts: DrawingText[], cableTexts: { t: DrawingText; ex: number; ty: number }[]): void {
  const hitWire = (r: Rect, w: Wire) =>
    Math.max(w.x1, w.x2) > r.x0 + 0.5 && Math.min(w.x1, w.x2) < r.x1 - 0.5 && Math.max(w.y1, w.y2) > r.y0 + 0.5 && Math.min(w.y1, w.y2) < r.y1 - 0.5;
  const symRects = symbols.map((sy) => {
    const rb = rotatedBox(getSymbol(sy.symbolId).box, sy.rotate);
    return { x0: sy.x + rb.dx, y0: sy.y + rb.dy, x1: sy.x + rb.dx + rb.w, y1: sy.y + rb.dy + rb.h };
  });
  const symLabels = symbols.filter((sy) => sy.label.length > 0).map((sy) => labelRect(sy.labelAt, sy.label));
  /** 枠の名前の四角（2行のときは、1行目を上に足す。2行目が、これまでの1行の位置） */
  const titleRect = (f: FrameMark, dx: number, split?: string): Rect => {
    const lines = frameLabelLines(f.label ?? '', split);
    return labelRect({ x: f.x + dx, y: f.y - 6 - (lines.length - 1) * LABEL_LINE, anchor: 'start' }, lines);
  };
  const frameRect = (f: FrameMark): Rect => titleRect(f, f.labelDx ?? 0, f.labelSplit);
  const textRect = (t: DrawingText): Rect => labelRect({ x: t.x, y: t.y, anchor: t.anchor }, t.lines);
  /** この四角に、線・記号・記号の文字・ほかの文字・枠の名前が、かかるか（self は数えない） */
  const blocked = (r: Rect, self: DrawingText | FrameMark): boolean =>
    wires.some((w) => hitWire(r, w)) ||
    symRects.some((q) => rectsOverlap(r, q)) ||
    symLabels.some((q) => rectsOverlap(r, q)) ||
    texts.some((t) => t !== self && rectsOverlap(r, textRect(t))) ||
    frames.some((f) => f !== self && !!f.label && rectsOverlap(r, frameRect(f)));

  // 枠の名前
  for (const f of frames) {
    if (!f.label || !f.bare) continue;
    if (!wires.some((w) => hitWire(frameRect(f), w))) continue;
    /** 線を横切らない所まで、右へずらす量（枠の幅に入らなければ、undefined） */
    const shift = (split?: string): number | undefined => {
      let dx = 0;
      for (let k = 0; k < 20; k++) {
        const cross = wires.filter((w) => hitWire(titleRect(f, dx, split), w));
        if (cross.length === 0) break;
        dx = Math.max(...cross.map((w) => Math.max(w.x1, w.x2))) + 8 - f.x;
      }
      const r = titleRect(f, dx, split);
      return r.x1 <= f.x + f.w && !wires.some((w) => hitWire(r, w)) ? dx : undefined;
    };
    // 次の順に、線を横切らない書き方を探す：
    // ① エリアの名前と、形（キュービクル式など）のあいだで、2行に分ける（元の図面と同じ書き方。左の端のまま）
    // ② 1行のまま、線の右へずらす　③ 2行に分けて、線の右へずらす
    // （2行にするのは、1行目を足す上の場所に、ほかの線・記号・文字が無いときだけ）
    const cut = f.label.indexOf('　');
    const split = cut > 0 ? f.label.slice(0, cut) : undefined;
    const twoOk = (dx: number) => split !== undefined && !blocked(titleRect(f, dx, split), f);
    if (twoOk(0)) {
      f.labelSplit = split;
      continue;
    }
    const dx1 = shift();
    if (dx1 !== undefined) {
      f.labelDx = Math.round(dx1 * 10) / 10;
      continue;
    }
    const dx2 = split !== undefined ? shift(split) : undefined;
    if (dx2 === undefined || !twoOk(dx2)) continue;
    f.labelSplit = split;
    f.labelDx = Math.round(dx2 * 10) / 10;
  }

  // ケーブルの文字
  for (const c of cableTexts) {
    const t = c.t;
    if (!blocked(textRect(t), t)) continue;
    const up = (k: number) => k * LABEL_LINE;
    const cands: DrawingText[] = [
      { ...t, x: c.ex + 8, anchor: 'start' },
      ...[1, 2, 3].flatMap((k) => [{ ...t, y: t.y - up(k) }, { ...t, x: c.ex + 8, y: t.y - up(k), anchor: 'start' as const }]),
    ];
    const ok = cands.find((q) => !blocked(textRect(q), t));
    if (ok) {
      t.x = ok.x;
      t.y = ok.y;
      t.anchor = ok.anchor;
    }
  }
}

function xRangeBelow(r: AreaLayout, yTop: number): { x0: number; x1: number } {
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const sy of r.symbols) {
    const rb = rotatedBox(getSymbol(sy.symbolId).box, sy.rotate);
    if (sy.y + rb.dy + rb.h < yTop) continue;
    x0 = Math.min(x0, sy.x + rb.dx);
    x1 = Math.max(x1, sy.x + rb.dx + rb.w);
    if (sy.label.length > 0) {
      const lr = labelRect(sy.labelAt, sy.label);
      x0 = Math.min(x0, lr.x0);
      x1 = Math.max(x1, lr.x1);
    }
  }
  for (const w of r.wires) {
    if (Math.max(w.y1, w.y2) < yTop) continue;
    x0 = Math.min(x0, w.x1, w.x2);
    x1 = Math.max(x1, w.x1, w.x2);
  }
  for (const f of r.frames) {
    x0 = Math.min(x0, f.x);
    x1 = Math.max(x1, f.x + f.w);
  }
  return Number.isFinite(x0) ? { x0, x1 } : { x0: r.bounds.x0, x1: r.bounds.x1 };
}

/** 形Dの、電柱の上の部分の上端（電源切替開閉器より上の記号の、いちばん上） */
function dualDInletTop(r: AreaLayout): number {
  const lim = r.taps.dualDt?.y ?? Infinity;
  let top = Infinity;
  for (const sy of r.symbols) if (sy.y < lim - 0.5) top = Math.min(top, sy.y);
  return Number.isFinite(top) ? top : 0;
}

function layoutMulti(allItems: PlacedItem[], answers: Answers, plan?: RowsInput, mode: 'auto' | 'levels' | 'compact' = 'auto'): { drawing: DrawingLayout; measure: RowsMeasure } {
  // エリアの番号は、0から順に、すき間なく並べる（途中のエリアに、描くものが1つも無いとき（白紙の2回線受電のB系など）も、空のエリアとして数える）。
  // 以下では、エリアの並び（parts）の番号を、エリアの番号として使うため（すき間があると、つなぐ線の行き先がずれて、落ちていた。再検査 1）
  const areaNos = Array.from({ length: Math.max(0, ...allItems.map((i) => i.area ?? 0)) + 1 }, (_, i) => i);

  /** エリア1か所ぶんを配置する。2か所目以降は、役割の名前・IDを、エリアの番号つきに戻す */
  const layoutPart = (n: number, items: PlacedItem[]): AreaLayout => {
    const result = layoutArea(items, answers);
    if (n > 0) {
      const prefix = `a${n + 1}:`;
      for (const sym of result.symbols) {
        sym.role = `${prefix}${sym.role}`;
        sym.id = `${prefix}${sym.id}`;
        if (sym.parent) sym.parent = `${prefix}${sym.parent}`;
      }
    }
    return result;
  };
  // エリアごとに、主回路の縦線を x=0、いちばん上を y=0 として配置する
  const parts = areaNos.map((n) => {
    const prefix = `a${n + 1}:`;
    const strip = (r: string) => (n > 0 && r.startsWith(prefix) ? r.slice(prefix.length) : r);
    const mine = allItems.filter((i) => (i.area ?? 0) === n);
    const items = mine
      .filter((i) => i.kind !== 'link' && i.kind !== 'sendout' && i.kind !== 'tie')
      .map((i) => (n === 0 ? i : { ...i, id: strip(i.id), role: strip(i.role), parent: i.parent ? strip(i.parent) : undefined, attachTo: i.attachTo ? strip(i.attachTo) : undefined, connectFrom: i.connectFrom?.map(strip), ...(i.feedFrom ? { feedFrom: strip(i.feedFrom) } : {}) }));
    return { n, prefix, items, result: layoutPart(n, items), link: mine.find((i) => i.kind === 'link') };
  });
  /** k番目のエリアの、ある役割の機器の下の間隔を、広げて、配置し直す */
  const widenAfter = (k: number, role: (r: string) => boolean, add: number): boolean => {
    const part = parts[k]!;
    const target = part.items.find((i) => i.kind === 'series' && role(i.role));
    if (!target) return false;
    const items = part.items.map((i) => (i === target ? { ...i, gapAfter: (i.gapAfter ?? GAP) + add } : i));
    parts[k] = { ...part, items, result: layoutPart(part.n, items) };
    return true;
  };

  // 2回線受電：A系・B系の区分開閉器（PAS・PGS・UGS）の高さを、そろえる。片方にだけ、電柱のAS（引込点より上）などがあるときは、
  // 無いほうの、引込元（電柱・キャビネット）の下の線を長くして、区分開閉器を下げる（第22弾 項目3の続き）
  if (isDualPair(answers) && parts.length >= 2 && parts[1]!.n === 1) {
    const relPas = (r: AreaLayout): number | undefined => {
      const pas = r.symbols.find((sy) => /^(a\d+:)?pas$/.test(sy.role));
      if (!pas || r.symbols.length === 0) return undefined;
      return pas.y - Math.min(...r.symbols.map((sy) => sy.y));
    };
    const ra = relPas(parts[0]!.result);
    const rb = relPas(parts[1]!.result);
    if (ra !== undefined && rb !== undefined && Math.abs(ra - rb) > 0.5) {
      widenAfter(ra < rb ? 0 : 1, (r) => r === 'source-pole' || r === 'source-cabinet', Math.abs(ra - rb));
    }
    // 形A・B・C：そろえる高さ（母線・切替用LBSの出口・合流点）も、区分開閉器から同じ距離にする（あとで、そろえる高さを合わせても、区分開閉器の高さがずれないように）。
    // 区分開閉器から、そろえる高さまでが短いほうの、区分開閉器の下の線を長くする
    const form = dualFormOf(answers);
    if (form !== 'd') {
      const anchorOf = (r: AreaLayout) => (form === 'b' ? r.taps.dualLbsOut?.y : form === 'c' ? r.taps.junction?.y : r.taps.bus?.y);
      const pasY = (r: AreaLayout) => r.symbols.find((sy) => /^(a\d+:)?pas$/.test(sy.role))?.y;
      const ga = anchorOf(parts[0]!.result);
      const gb = anchorOf(parts[1]!.result);
      const pa = pasY(parts[0]!.result);
      const pb = pasY(parts[1]!.result);
      if (ga !== undefined && gb !== undefined && pa !== undefined && pb !== undefined && Math.abs(ga - pa - (gb - pb)) > 0.5) {
        widenAfter(ga - pa < gb - pb ? 0 : 1, (r) => r === 'pas', Math.abs(ga - pa - (gb - pb)));
      }
    }
  }

  // 2回線受電（形D）：A系・B系の、電柱の上の部分の上端をそろえる。B系のほうが長い（ケーブルがあるなど）ときは、
  // A系の電源切替開閉器を、その分、下げて、配置し直す（B系の線の下端が、電源切替開閉器の左右の接続点より上に来るように。第22弾 項目3）
  if (isDualPair(answers) && dualFormOf(answers) === 'd' && parts.length >= 2 && parts[1]!.n === 1) {
    for (let k = 0; k < 3; k++) {
      const ta = parts[0]!.result.taps.dualDt;
      if (!ta) break;
      // A系の上端から、電源切替開閉器の左右の接続点まで（B系の線の下端は、そこから DUAL_D_MARGIN 以上、上に来るように）
      const lenA = ta.portY - dualDInletTop(parts[0]!.result);
      const lenB = parts[1]!.result.taps.end - dualDInletTop(parts[1]!.result) + DUAL_D_MARGIN;
      if (lenB <= lenA + 0.5) break;
      // 電源切替開閉器のすぐ上の、主回路の機器の下を広げる
      const at = parts[0]!.items.findIndex((i) => i.role === 'dual-dt');
      const prev = parts[0]!.items.slice(0, Math.max(0, at)).reverse().find((i) => i.kind === 'series');
      if (at < 0 || !prev || !widenAfter(0, (r) => r === prev.role, lenB - lenA)) break;
    }
  }

  /**
   * 2回線受電で、3か所目（太陽光のキュービクルなど）が、A系の高圧母線から分岐するとき：3か所目を、A系の左隣に置く（並びは、3か所目・A系・B系）。
   * こうすると、A系とB系のあいだには、送り出しの線が入らず、母線連絡の遮断器が、A系とB系のちょうど真ん中に来る。
   * 送り出しの線（開閉器の並び・ケーブル）は、これまでの右向きの作りのまま作り、A系の左右の真ん中を軸に、左右を入れ替える（記号の向き・文字は、そのまま）。
   * 対象は、母線からの単純な分岐（地絡継電器・途中の部品が無い）だけ。それ以外は、これまでの並び方。
   */
  const mirrorLeft = ((): boolean => {
    if (plan || !isDualPair(answers) || parts.length !== 3 || parts.some((p, i) => p.n !== i)) return false;
    const lk = parts[2]!.link?.link;
    if (!lk || lk.from !== 0 || lk.tap !== 'bus') return false;
    if (parts[0]!.result.taps.bus === undefined) return false;
    const a = answers as Record<string, unknown>;
    if (String(a['a3:linkGroundRelay'] ?? 'none') !== 'none') return false;
    if (Number(a['a3:linkPartCount'] ?? 0) > 0) return false;
    return true;
  })();

  /** 枠の上端（無ければ、いちばん上の記号）。ここを、エリアどうしでそろえる */
  // エリアの上端（つなぐ線が、ここまで下りる。段の位置も、ここをそろえる）：外箱の線。ただし、2か所目以降で、外箱の線の上にPASがあるときは、そのPASの上端
  // （架空電線で受けるときは、枠の上に、ケーブルの受ける端末・構内の電柱・PASが並ぶので、そのいちばん上。第24弾 項目5）
  const topOf = (r: AreaLayout): number => {
    const fy = r.frames[0]?.y;
    if (fy === undefined) return Math.min(0, ...r.symbols.map((s) => s.y));
    const above = r.symbols.filter((s) => /(^|:)(area-pas|area-oh-head|area-ohpole\d+|cable-head-site)$/.test(s.role ?? s.id) || /(^|:)(area-pas|area-oh-head|area-ohpole\d+|cable-head-site)$/.test(s.id));
    const top = Math.min(...above.map((s) => s.y));
    return above.length > 0 && top < fy ? top : fy;
  };
  const baseTop = topOf(parts[0]!.result);

  /*
   * 段組み：どの段に置くか（rowOf）と、段ごとの枠の上端の高さ（rowTops）。
   * 指定が無いとき（はじめの1回）は、エリアの大きさから、おおよその割り付けを決める（1段で収まる図面は、1段のまま＝これまでどおり）。
   */
  /**
   * つなぎ元と同じキュービクルの中に収めるエリア（linkMerge）で、つなぎ元の母線から、まっすぐ下へ線を下ろせるもの。
   * （母線の下に記号があるときは、その記号をよけて、収めるエリアを横へずらす）
   */
  /**
   * 母線も変圧器も無いエリアから、別のエリアへ線を出すとき：主回路の末端が、CTの二次側の継電器の横線と同じ高さだと、
   * 出口の線が、継電器（試験端子・OCRなど）を突き抜ける。そのときは、出口を、この量だけ下へずらす（縦線をのばして、横線を避ける）
   */
  const END_DROP = 34;
  const endShift = parts.map((p) => {
    const t = p.result.taps;
    if (t.bus || (t.trOut ?? []).some((x) => x) || t.end === undefined) return 0;
    const band = (y: number) => y >= t.end - 3 && y <= t.end + 3;
    const crossing =
      p.result.wires.some((w) => w.x1 !== w.x2 && w.y1 === w.y2 && band(w.y1) && Math.max(w.x1, w.x2) > 4) ||
      p.result.symbols.some((sy) => {
        const rb = rotatedBox(getSymbol(sy.symbolId).box, sy.rotate);
        return sy.x + rb.dx > 4 && sy.y + rb.dy <= t.end + 3 && sy.y + rb.dy + rb.h >= t.end - 3;
      });
    // 文字（CTの定格など）が、出口の高さにかかるときも、文字の下まで、出口をずらす（見本の図面で、送り出しの横線が「CT×2」と「40/5A」のあいだを通っていた）
    const textDrop = Math.max(
      0,
      ...p.result.symbols
        .filter((sy) => sy.label.length > 0)
        .map((sy) => labelRect(sy.labelAt, sy.label))
        .filter((r) => r.x1 > 4 && r.y0 < t.end + 3 && r.y1 > t.end - 3)
        .map((r) => Math.ceil(r.y1 + 8 - t.end)),
    );
    return Math.max(crossing ? END_DROP : 0, textDrop);
  });
  /** つなぎ元の母線（母線が無いときは、主回路の末端を、母線とみなす） */
  const busOf = (pi: number): { x: number; xl: number; y: number } | undefined => {
    const t = parts[pi]?.result.taps;
    if (!t) return undefined;
    return t.bus ?? (t.end !== undefined ? { x: 0, xl: 0, y: t.end + (endShift[pi] ?? 0) } : undefined);
  };
  const directFrom: (number | null)[] = parts.map((p) => {
    const lk = p.link?.link;
    if (!lk?.merge || lk.tap !== 'bus' || lk.from >= p.n) return null;
    const src = parts.find((q) => q.n === lk.from);
    if (!src || (src.result.taps.bus === undefined && src.result.taps.end === undefined)) return null;
    return lk.from;
  });
  const directDest = new Set(parts.filter((_, i) => directFrom[i] !== null).map((p) => p.n));
  const outCount = (a: number) => (areaNos.length > 1 ? allItems.filter((i) => i.kind === 'link' && i.link && i.link.from === a && !directDest.has(i.area ?? 0)).length : 0);
  let rowOf: number[];
  let rowTops: number[];
  let order: number[];
  if (plan) {
    order = plan.order;
    rowOf = plan.rowOf;
    rowTops = plan.rowTops;
  } else {
    const ROW_GAP = 320;
    const sizes = parts.map((p) => {
      const b = p.result.bounds;
      const n = outCount(p.n);
      return { w: b.x1 - b.x0 + AREA_GAP + 70 * n, h: b.y1 - topOf(p.result) + (n > 0 ? 240 : 0) };
    });
    // つなぎ元（分岐元）のエリア。1か所目は無し
    const parentOf = parts.map((p) => (p.link?.link && p.link.link.from < p.n ? p.link.link.from : null));
    // 2回線受電で、エリアが2か所（A系・B系）だけのときは、横に並べる（母線連絡・インターロックの線を、横に引くため）
    const dualPair = isDualPair(answers) && parts.length === 2;
    // 2回線受電で、3か所目以降のエリアが、A系（1か所目）から分岐するとき：A系・B系は上の段に横並びのまま、3か所目以降は、つなぎ元の下の段に置く。
    // 1段に並べると、A系から3か所目への線が、あいだのB系の記号（電柱・区分開閉器・VCTなど）を突き抜けるため。
    // B系（2か所目）から分岐するときは、B系のすぐ右に並べればよいので、これまでどおり
    const dualMany = isDualPair(answers) && parts.length > 2 && parentOf.some((q, i) => i >= 2 && q === 0);
    // つなぎ元と同じキュービクルの中に収めるエリア（linkMerge）があるときは、そのエリアを、つなぎ元の真下の段に置く（そのほかのエリアは、これまでどおり、上の段）。
    // 外枠は、あとで、つなぎ元の枠に、まとめる
    const mergeParentOf = parts.map((p) => (p.link?.link?.merge && p.link.link.from < p.n ? p.link.link.from : null));
    const mergePlan = !plan && mergeParentOf.some((q) => q !== null) ? levelPlan(mergeParentOf) : null;
    const rp = mergePlan ? mergePlan : dualPair ? { order: [0, 1], rowOf: [0, 0], rows: 1 } : mirrorLeft ? { order: [2, 0, 1], rowOf: [0, 0, 0], rows: 1 } : (((mode !== 'auto' || dualMany) ? levelPlan(parentOf, mode === 'compact') : null) ?? planLayout(sizes, parentOf, ROW_GAP));
    order = rp.order;
    rowOf = rp.rowOf;
    rowTops = [baseTop];
    for (let r = 1; r < rp.rows; r++) {
      const mem = parts.filter((p) => rowOf[p.n] === r - 1);
      // つなぎ元の母線から、まっすぐ下ろして収めるエリアだけの段は、段のあいだを、狭くする（同じキュービクルの中なので）
      const memNow = parts.filter((p) => rowOf[p.n] === r);
      const tight = memNow.length > 0 && memNow.every((p) => directDest.has(p.n));
      // その収めるエリアが、つなぎ元より幅が狭ければ、右へ出る別の送り出しの線の並び（つなぎ元の右）とは重ならないので、その分の余白（240）は、取らない
      const fitsUnder =
        tight &&
        memNow.every((c) => {
          const par = parts.find((q) => q.n === directFrom[parts.indexOf(c)]);
          return !!par && c.result.bounds.x1 - c.result.bounds.x0 <= par.result.bounds.x1 - par.result.bounds.x0;
        });
      // 幅が狭くて収まるときは、段の全体（背の高い、ほかのエリアも含む）ではなく、つなぎ元の真下に置く（つなぎ元の下の端から、すぐ下）
      const above = fitsUnder ? memNow.map((c) => parts.find((q) => q.n === directFrom[parts.indexOf(c)])!) : mem;
      const below = Math.max(...above.map((p) => p.result.bounds.y1 - topOf(p.result) + (outCount(p.n) > 0 && !fitsUnder ? 240 : 0)));
      const up = Math.max(0, ...memNow.map((p) => topOf(p.result) - p.result.bounds.y0));
      rowTops.push(rowTops[r - 1]! + below + up + (tight ? 70 : ROW_GAP));
    }
  }
  const rowCount = rowTops.length;
  /** 段ごとに：その段が、つなぎ元の真下に収めるエリア（つなぎ元より幅が狭い）だけでできているか。そうなら、その段の位置は、背の高い、ほかのエリアではなく、つなぎ元の下の端から決める */
  const mergedParentsOfRow = (r: number): number[] | null => {
    const memNow = parts.filter((p) => rowOf[p.n] === r);
    if (memNow.length === 0 || !memNow.every((p) => directDest.has(p.n))) return null;
    const pars: number[] = [];
    for (const c of memNow) {
      const par = parts.find((q) => q.n === directFrom[parts.indexOf(c)]);
      if (!par || c.result.bounds.x1 - c.result.bounds.x0 > par.result.bounds.x1 - par.result.bounds.x0) return null;
      pars.push(par.n);
    }
    return pars;
  };
  /** エリアごとの、並べる順での位置 */
  const pos = new Array<number>(parts.length).fill(0);
  order.forEach((a, i) => {
    pos[a] = i;
  });
  /** 同じ段の、右どなり（いなければ undefined） */
  const rowNext = (a: number): number | undefined => {
    const b = order[pos[a]! + 1];
    return b !== undefined && rowOf[b] === rowOf[a] ? b : undefined;
  };

  /** エリアごとの、上下のずれ（枠の上端を、段ごとにそろえる） */
  const dys = parts.map((part) => rowTops[rowOf[part.n]!]! - topOf(part.result));

  // 2回線受電：A系・B系の母線の高さをそろえる（低いほうに合わせて、高いほうの系を下げる）。母線連絡・共通の母線を、横の線で引くため。
  // 送り出しの線の出口の高さ（linkInfos の sy）が、この下げ幅を含むよう、ケーブルの経路を決める前に行う
  const dualB = dualFormOf(answers) === 'b';
  const dualC = dualFormOf(answers) === 'c';
  const dualD = dualFormOf(answers) === 'd';
  /** そろえる高さ：形A＝母線の高さ／形B＝切替用LBSの出口の高さ／形C＝合流点の高さ／形D＝電源切替開閉器の真上の、A系・B系の線の下端 */
  const anchorY = (n: number): number | undefined =>
    dualD ? (parts[0]!.result.taps.dualDt ? dualDInletTop(parts[n]!.result) : undefined) : dualB ? parts[n]!.result.taps.dualLbsOut?.y : dualC ? parts[n]!.result.taps.junction?.y : parts[n]!.result.taps.bus?.y;
  const dualJoin = isDualPair(answers) && parts.length >= 2 && rowOf[0] === rowOf[1] && anchorY(0) !== undefined && anchorY(1) !== undefined;
  if (dualJoin) {
    const ya = anchorY(0)! + dys[0]!;
    const yb = anchorY(1)! + dys[1]!;
    if (ya < yb) dys[0]! += yb - ya;
    else if (yb < ya) dys[1]! += ya - yb;
  }
  // 形D：A系の、電源切替開閉器より上（電柱・区分開閉器など）を、左へずらす。B系は、電源切替開閉器の右に置く（第22弾 項目3）
  const dualDJoin = dualJoin && dualD && parts[0]!.result.taps.dualDt !== undefined;
  const dualDDx = dualDJoin ? dualDSpacing(parts[0]!.result, parts[1]!.result) : DUAL_D_DX;
  if (dualDJoin) shiftDualDInlet(parts[0]!.result, dualDDx);


  /*
   * エリアをつなぐケーブルの経路。
   * 分岐する位置（元のエリアの主回路の脇）から右へ出て、元のエリアの右のすきまで上へ上がり、
   * 枠の上端より上を横へ通って、つなぐ先のエリアの真上から、枠の上端まで下りる。
   * 間にほかのエリアがあっても、その上を通るので、エリアの中を横切らない。
   * 同じ位置から出る線は、1本の縦線（幹）を共有し、高さごとに横へ分かれる。
   */
  type LinkInfo = { n: number; from: number; sx: number; sy: number; /** 送り出しの段（1段目から順に）ごとの、線（ケーブル／電線）の様子。最後の段が、送り先のエリアへ向かう */ stages: { cable: boolean; dashed: boolean; label: string[] }[]; /** 変圧器の二次側から出すとき、出口の高さ（低圧の回線が無いときだけ。ここから分岐の高さまで、線を引く） */ feedFrom?: number; /** ほかの機器の開閉器の二次側から出すとき（第18弾 F-③）。dx：開閉器の列から、送り出しの並びの縦線までの距離 */ dev?: boolean; stackDx?: number; label: string[]; dashed: boolean; cable: boolean; /** 送り先名称（送り出し側の端末の近くに書く） */ name: string[]; /** 構内の電柱から分ける、架空電線（第24弾 項目5） */ ohBranch?: boolean; /** 主回路の末端から出る（母線も変圧器も無いエリア） */ chainEnd?: boolean };
  const linkInfos: LinkInfo[] = [];
  for (const part of parts) {
    const link = part.link?.link;
    if (!link || link.from >= part.n || !parts[link.from]) continue;
    // つなぎ元の母線から、まっすぐ下ろして収めるエリアは、ここでは数えない（あとで、直接、線を引く）
    if (directDest.has(part.n)) continue;
    const src = parts[link.from]!;
    const t = src.result.taps;
    const dsTop = t.dsEntry ?? t.breakerEntry;
    const breakerTop = t.breakerEntry ?? t.dsExit;
    const breakerBottom = t.breakerExit ?? t.dsExit;
    // 位置の指定が使えないとき（その機器が無いとき）は、近い位置に寄せる
    let y: number | undefined;
    // 電柱の上（区分開閉器・ASの二次側）：開閉器の出口の少し下から出す。電柱の上の開閉器が無いときは、下の「近い位置に寄せる」と同じ
    if (link.tap === 'pole' && t.poleOut !== undefined) y = t.poleOut + TAP_OFFSET;
    // 構内の電柱（架空電線の途中。第24弾 項目5）：その電柱の真ん中の高さから、右へ出す（数が大きすぎるときは、いちばん最後の電柱）
    else if (link.tap === 'premises-pole' && t.ohPoles && t.ohPoles.length > 0) y = t.ohPoles[Math.max(0, Math.min(t.ohPoles.length - 1, (link.poleNo ?? 1) - 1))]!;
    else if (link.tap === 'ds-source' && dsTop !== undefined) y = dsTop - TAP_OFFSET;
    else if (link.tap === 'ds-vcb' && breakerTop !== undefined) y = t.breakerEntry !== undefined ? t.breakerEntry - 5 : breakerTop + TAP_OFFSET;
    // 母線も変圧器も無いエリア（DS → VCB → CT だけの、高圧分岐盤など）の、VCBの負荷側：CTの下（主回路の末端）から、まっすぐ下へ出す（下の「位置が決まらないとき」と同じ）。
    // 以前は、VCBとCTのあいだから横へ出て、CTの下に、行き止まりの短い線が残っていた（丸栄の高圧分岐盤 → 第5。2027-01-02）
    else if (link.tap === 'vcb-load' && !t.bus && !(t.trOut ?? []).some((x) => x)) y = undefined;
    else if (link.tap === 'vcb-load' && breakerBottom !== undefined) {
      // VCBのすぐ下が高圧母線で、間に記号が無い（直線でつながっている）ときは、母線と同じ場所。母線の横線の途中から出す
      const sameAsBus = t.bus !== undefined && !src.result.symbols.some((s) => {
        const rb = rotatedBox(getSymbol(s.symbolId).box, s.rotate);
        const cy = s.y + rb.dy + rb.h / 2;
        return s.x + rb.dx <= 0.5 && s.x + rb.dx + rb.w >= -0.5 && cy > breakerBottom && cy < t.bus!.y;
      });
      if (!sameAsBus) y = breakerBottom + TAP_OFFSET;
    }
    // 変圧器の二次側：選んだ変圧器（台数より大きい番号は最後の台）の、下の出口から出す。三巻線変圧器（出口が決まっていない）は、高圧母線から出す
    let trTap: { x: number; y: number; bottom?: number; lv: boolean } | undefined;
    if (link.tap === 'tr-secondary' && t.trOut && t.trOut.length > 0) {
      const idx = Math.max(0, Math.min(t.trOut.length - 1, (link.trNo ?? 1) - 1));
      trTap = t.trOut[idx] ?? undefined;
    }
    // ほかの機器の開閉器の二次側：その開閉器の出口（列の位置と高さ）から出す（第18弾 F-③）
    const devPt = link.tap === 'device' && link.devRef ? t.devOut?.[link.devRef] : undefined;
    // 主回路の縦線から右へ出る線が、右にある機器（トリップコイルなど）や文字を突き抜けるときは、近くの空いた高さへずらす
    if (y !== undefined && link.tap !== 'premises-pole') y = clearRunY(src.result, y, t.bus ? t.bus.y - 8 : t.end);
    // 位置が決まらないときは、高圧母線の右端（母線が無ければ、主回路の末端）から出る
    // 変圧器の二次側から出る横線は、記号の下の端より下を通す（並行運転の変圧器は、出口が、記号の下の端より上にあるため）
    const sy = (trTap ? (trTap.bottom !== undefined ? trTap.bottom : trTap.y) + TAP_OFFSET : devPt ? devPt.y : (y ?? (t.bus ? t.bus.y : t.end + (endShift[link.from] ?? 0)))) + dys[link.from]!;
    // 構内の電柱から分けるときは、電柱の丸の右の端から出す（丸を突き抜けない。第24弾 項目5）
    const ohBranch = link.tap === 'premises-pole' && y !== undefined;
    // 主回路の末端（母線も変圧器も無いエリアの、CTの下など）から出る線：送り出しの並びを、主回路の真下に、そのまま続けて置く
    const chainEnd = y === undefined && !trTap && !devPt && !t.bus && t.end !== undefined;
    const sx = trTap ? trTap.x : devPt ? devPt.x : ohBranch ? OH_POLE_TAP_X : y !== undefined ? 0 : t.bus ? t.bus.x : 0;
    linkInfos.push({ n: part.n, from: link.from, sx, sy, stages: link.stages && link.stages.length > 0 ? link.stages : [{ cable: link.cable !== false, dashed: link.dashed, label: part.link?.label ?? [] }], feedFrom: trTap && !trTap.lv ? trTap.y + dys[link.from]! : undefined, ...(devPt ? { dev: true, stackDx: devPt.stackX - devPt.x + linkInfos.filter((l) => l.dev && l.from === link.from && l.sx === devPt.x && Math.abs(l.sy - (devPt.y + dys[link.from]!)) < 0.5).length * DEV_STACK_WIDTH } : {}), label: part.link?.label ?? [], dashed: link.dashed, cable: link.cable !== false, name: link.cable !== false ? (link.name ?? []) : [], ...(ohBranch ? { ohBranch: true } : {}), ...(chainEnd ? { chainEnd: true } : {}) });
  }
  // 同じエリアから出る線のうち、主回路の同じ縦線から、ごく近い高さ（8以内）で出るものは、間に記号が無い、同じ場所なので、同じ高さにそろえる
  // （2本の横線が、数ピクセルの間隔で並んで、太い1本に見えないように）
  for (const f of new Set(linkInfos.map((l) => l.from))) {
    const mine = linkInfos.filter((l) => l.from === f && l.feedFrom === undefined).sort((a, b) => a.sy - b.sy);
    let head: LinkInfo | undefined;
    for (const l of mine) {
      if (head && l.sx === head.sx && l.sy - head.sy < 8) l.sy = head.sy;
      else head = l;
    }
  }
  /** 同じエリアの、同じ高さから出る線の組（幹） */
  type Trunk = { from: number; sy: number; cable: boolean; links: LinkInfo[]; index: number; /** 上から出る線ほど小さい番号（記号のIDの末尾に使う。並びの順を変えても、IDが変わらないように） */ under: boolean; /** 変圧器の真下に、送り出しの並びを置く（変圧器の二次側から出す、単純な線のとき。第18弾 F-③） */ inArea: boolean; /** ほかの機器の開閉器の二次側から出る（その列のすぐ右に、並びを置く） */ devArea: boolean; oid: number; /** 同じエリアから出るケーブルの線の、左から数えた順番と、本数（同じ高さからは、近いエリアへの線が先） */ gi: number; gn: number };
  const trunks: Trunk[] = [];
  for (const li of linkInfos) {
    // ケーブルでつなぐ線は、1本ずつ、別の幹にする（ケーブルは、線ごとに別の物なので、端末も、線の数だけ描く）。
    // ふつうの線でつなぐ線は、同じ位置から出るものを、1つの幹にまとめる
    let tr = li.cable || li.stages.length > 1 ? undefined : trunks.find((x) => x.from === li.from && !x.cable && Math.abs(x.sy - li.sy) < 0.5);
    if (!tr) {
      tr = { from: li.from, sy: li.sy, cable: li.cable, links: [], index: trunks.filter((x) => x.from === li.from).length, oid: 0, under: false, inArea: false, devArea: li.dev === true, gi: 0, gn: 1 };
      trunks.push(tr);
    }
    tr.links.push(li);
  }
  // 上から出る線ほど小さい番号（記号のIDの末尾に使う）
  for (const f of new Set(trunks.map((x) => x.from))) {
    trunks.filter((x) => x.from === f).sort((a, b) => a.sy - b.sy).forEach((x, i) => { x.oid = i; x.index = i; });
  }

  /**
   * 送り出しの開閉器（DS・VCB・LBS）。送り先（線の行き先のエリア）ごとに答える。エリアどうしのすきまに、線の上に横向きに置く。
   * 同じ幹には、1組だけ描く（幹の先頭の送り先の答えを使う）。
   */
  const SEND_EXTRA = /sendout-(zct|ground-relay|trip-coil)$|sendout-part-\d+-|sendout-relay-/;
  const sendoutsOfDest = (dest: number) =>
    allItems.filter((i) => i.kind === 'sendout' && i.dest === dest && findSymbol(i.symbolId) && !SEND_EXTRA.test(i.role));
  /**
   * 送り出しの開閉器に付くDGR（ZCT・DGR・TC）。ZCTと継電器がそろっているときだけ。
   * TC が無い（送り出しに、VCB・LBS が無い）ときは、ZCT と継電器だけを描く（送り出す側のエリアの遮断器で切る形。丸栄の高圧分岐盤 → 第5）
   */
  const groundOfDest = (dest: number) => {
    const pick = (suffix: string) => allItems.find((i) => i.kind === 'sendout' && i.dest === dest && i.role.endsWith(suffix));
    const zct = pick('sendout-zct');
    const relay = pick('sendout-ground-relay');
    const coil = pick('sendout-trip-coil');
    return zct && relay ? { zct, relay, coil } : undefined;
  };
  const destOf = (tr: Trunk): number => tr.links[0]!.n;
  /**
   * 送り出しの途中に付ける部品（VT・CT・ZPD・GC）を、個数（n）ごとにまとめる。位置は、tr（変圧器の出口の次）・sw1〜sw4（開閉器の次）・line1〜line4（線の次）
   */
  type PartGroup = { dest: number; n: number; pos: string; kind: 'vt' | 'ct' | 'zpd' | 'gc'; main: PlacedItem; pf?: PlacedItem; ovgr?: PlacedItem };
  const partsOfDest = (dest: number): PartGroup[] => {
    const mine = allItems.filter((i) => i.kind === 'sendout' && i.dest === dest && /sendout-part-\d+-/.test(i.role));
    const groups: PartGroup[] = [];
    for (const it of mine) {
      const m = /sendout-part-(\d+)-(vt-pf|vt|ct|zpd|ovgr|gc)$/.exec(it.role);
      if (!m || !findSymbol(it.symbolId)) continue;
      const n = Number(m[1]);
      let g = groups.find((x) => x.n === n);
      if (m[2] === 'vt-pf' || m[2] === 'ovgr') {
        if (!g) { g = { dest, n, pos: String(it.pos ?? 'tr'), kind: m[2] === 'vt-pf' ? 'vt' : 'zpd', main: it }; groups.push(g); }
        if (m[2] === 'vt-pf') g.pf = it; else g.ovgr = it;
        continue;
      }
      if (!g) { g = { dest, n, pos: String(it.pos ?? 'tr'), kind: m[2] as PartGroup['kind'], main: it }; groups.push(g); }
      else g.main = it;
    }
    return groups.filter((g) => (g.kind !== 'vt' || (g.pf && g.main.symbolId === 'vt'))).sort((a, b) => a.n - b.n);
  };
  /** 送り出しの途中の継電器。n：つなぐ途中の機器の番号（名前だけのときは null） */
  type RelayEnt = { it: PlacedItem; n: number | null };
  const relaysOfDest = (dest: number): RelayEnt[] =>
    allItems
      .filter((i) => i.kind === 'sendout' && i.dest === dest && /sendout-relay-(?!tt-)/.test(i.role) && findSymbol(i.symbolId))
      .map((it) => {
        const m = /^part-(\d+)$/.exec(String(it.ref ?? ''));
        return { it, n: m ? Number(m[1]) : null };
      });
  /** 途中の機器n個目につなぐ継電器の、試験端子 */
  const ttOfPart = (dest: number, n: number): PlacedItem | undefined => allItems.find((i) => i.kind === 'sendout' && i.dest === dest && i.role.endsWith(`sendout-relay-tt-${n}`));
  const RELAY_ROW = 34;
  // 部品の寸法（縦の並びの縦線から見た位置）
  const PART_VT_DX = 30;
  const PART_ZPD_X = (g: PartGroup) => (g.ovgr ? 62 : 24);
  const PART_GC_DX = 30;
  /** 部品が、縦の並びの縦線から右へ伸びる幅（文字まで） */
  const partRight = (g: PartGroup): number => {
    // つなぐ継電器：機器の二次側から、右へ、試験端子 → 継電器（→ OCRのときは、TC）
    const rels = relaysOfDest(g.dest).filter((r) => r.n === g.n);
    const chain = rels.length === 0 ? 0 : 12 + (ttOfPart(g.dest, g.n) ? getSymbol('test-terminal').box.w : 0) + (rels.length > 1 ? 10 : 0) + 12 + getSymbol('relay-ocr').box.w + (rels.some((r) => /relay-ocr$/.test(r.it.role)) ? 16 + getSymbol('trip-coil').box.w + 14 : 14);
    if (g.kind === 'ct') return Math.max(getSymbol('ct').box.w / 2 + LABEL_GAP + labelWidth(g.main.label), rels.length > 0 ? 32 + chain : 0);
    if (g.kind === 'vt' && rels.length > 0) return Math.max(PART_VT_DX + getSymbol('pf').box.h + 10 + getSymbol('vt').box.w + chain, PART_VT_DX + labelWidth(g.pf!.label));
    if (g.kind === 'vt') return PART_VT_DX + getSymbol('pf').box.h + 10 + getSymbol('vt').box.w + LABEL_GAP + labelWidth(g.pf!.label);
    if (g.kind === 'zpd') return PART_ZPD_X(g) + getSymbol('zpd').box.w + LABEL_GAP + labelWidth(['ZPD']);
    return PART_GC_DX + getSymbol('gc').box.w / 2 + LABEL_GAP + labelWidth(g.main.label);
  };
  /** この幹に、送り出しの縦の並び（開閉器・ZCT・ケーブル端末）を作るか。開閉器があるときのほか、ケーブルでつなぐだけのときも、端末は、必ず下向きにするため */
  const stackedTrunk = (tr: Trunk): boolean => tr.devArea || sendoutsOfDest(destOf(tr)).length > 0 || partsOfDest(destOf(tr)).length > 0 || relaysOfDest(destOf(tr)).length > 0 || tr.cable || tr.links[0]!.stages.slice(0, -1).some((x) => x.cable);
  /** 送り出しの縦の並びを作る幹が、1本でもあるエリアか */
  const stackedArea = (area: number): boolean => trunks.some((x) => x.from === area && stackedTrunk(x));
  /**
   * 変圧器の二次側から出す線は、変圧器の真下に、開閉器・ケーブル端末の並びを置く（第18弾 F-③）。
   * そのあと、ケーブルは、まわりの記号・文字・線の、いちばん下を通って、横へ出る（ほかのものと重ならない）。
   * 次のときは、これまでどおり、エリアのすきまに置く：その変圧器の下に、低圧の回線がある／地絡継電器・途中の部品・継電器がある／同じ変圧器から、2本以上出る／
   * 変圧器の真下（並びと文字が入る幅）に、すでに記号・文字・線がある（図面の下に置いた電動機・発電機など。重ならないように、避ける）。
   * 同じエリアから出る、ほかの線が、すきまに置くものになるときは、そのエリアの線は、すべて、これまでどおり（真下に置くものと、すきまに置くものが混ざると、線が交わるため）
   */
  // 主回路の末端から出る線が、そのエリアから出る、ただ1本の線のとき：送り出しの並び（ZCT・地絡継電器も）を、主回路の真下に続けて置く
  // （DS → VCB → CT → ケーブル端末 → ZCT と、まっすぐ下りる。元の図面のとおり。2027-01-02）
  for (const tr of trunks) {
    if (tr.links.length !== 1 || !tr.links[0]!.chainEnd || !stackedTrunk(tr) || tr.devArea) continue;
    if (trunks.some((x) => x !== tr && x.from === tr.from)) continue;
    tr.inArea = true;
  }
  for (const f of new Set(trunks.map((x) => x.from))) {
    const mine = trunks.filter((x) => x.from === f && stackedTrunk(x) && !x.devArea);
    const part = parts[f];
    if (mine.length === 0 || !part || trunks.some((x) => x.from === f && !stackedTrunk(x))) continue;
    const dy = dys[f]!;
    const gscYOf = (sx: number, y0: number): number | undefined => {
      const e = part.result.taps.trOut?.find((o) => o && Math.abs(o.x - sx) < 0.5 && Math.abs(o.y + dy - y0) < 0.5);
      return e?.gscY !== undefined ? e.gscY + dy : undefined;
    };
    const ok = mine.every((tr) => {
      const li = tr.links[0]!;
      if (li.feedFrom === undefined || tr.links.length !== 1) return false;
      const dest = destOf(tr);
      if (groundOfDest(dest) || partsOfDest(dest).length > 0 || relaysOfDest(dest).length > 0) return false;
      if (mine.some((x) => x !== tr && Math.abs(x.links[0]!.sx - li.sx) < 0.5)) return false;
      // 変圧器の真下（並びと、その右の文字が入る幅）に、ほかの記号・文字・線が無いか（変圧器そのもの＝出口の点をはさんでいるものは、数えない）
      const xl = li.sx - 24;
      const xr = li.sx + 130;
      const y0 = li.feedFrom;
      const r = part.result;
      const blocked =
        r.symbols.some((sym) => {
          const rb = rotatedBox(getSymbol(sym.symbolId).box, sym.rotate);
          const top = sym.y + dy + rb.dy;
          if (sym.x + rb.dx + rb.w > xl && sym.x + rb.dx < xr && top >= y0 - 4 && top + rb.h > y0 + 1) return true;
          if (sym.label.length === 0) return false;
          const lr = labelRect({ ...sym.labelAt, y: sym.labelAt.y + dy }, sym.label);
          return lr.x1 > xl && lr.x0 < xr && lr.y0 >= y0 - 4 && lr.y1 > y0 + 1;
        }) ||
        r.wires.some((w) => {
          if (!(Math.max(w.x1, w.x2) > xl && Math.min(w.x1, w.x2) < xr && Math.max(w.y1, w.y2) + dy > y0 + 1)) return false;
          // 接地コンデンサ（GSC）を右へ分ける線（変圧器の真下の短い縦線と、右への横線）は、数えない（送り出しの並びは、その下を通る）
          const g = gscYOf(li.sx, y0);
          if (g === undefined) return true;
          const vert = Math.abs(w.x1 - w.x2) < 0.5 && Math.abs(w.x1 - li.sx) < 0.5 && Math.max(w.y1, w.y2) + dy <= g + 0.5;
          const horiz = Math.abs(w.y1 - w.y2) < 0.5 && Math.abs(w.y1 + dy - g) < 0.5 && Math.abs(Math.min(w.x1, w.x2) - li.sx) < 0.5;
          return !vert && !horiz;
        }) ||
        (r.texts ?? []).some((t) => {
          const lr = labelRect({ x: t.x, y: t.y + dy, anchor: t.anchor }, t.lines);
          return lr.x1 > xl && lr.x0 < xr && lr.y1 > y0 + 1;
        });
      return !blocked;
    });
    if (ok) for (const tr of mine) tr.inArea = true;
  }

  /**
   * 同じエリアから出る線の、左から右への並び（縦の並びの位置と、ケーブルの縦線の位置）。
   * 低い所から出る線ほど、左に置く（横線が、右の並びの上を通るので、並びを横切らない）。同じ高さからは、近いエリアへの線ほど、左。
   * 左の線ほど、縦の長さを長くして、右の線の並びの下を通り、縦線は、いちばん右の並びのさらに右（左の線ほど外側）を上がる
   * （どの線も、並び・端末を突き抜けず、できるだけ曲がらない。下へ、横へ、上へ、右へ、の順）。
   */
  for (const f of new Set(trunks.map((x) => x.from))) {
    if (!stackedArea(f)) continue;
    const mine = trunks.filter((x) => x.from === f);
    // 上の位置から近いエリアへ、下の位置から遠いエリアへ、という組み合わせ：遠いエリアへのケーブルは、上から回すと、近いケーブルと交わる。
    // そこで、遠いケーブルは、間のエリアの下を通して、送り先のすぐ手前のすきまから上げる
    for (const p of mine) {
      p.under = p.cable && rowOf[destOf(p)] === rowOf[p.from] && mine.some((q) => q.cable && q.sy < p.sy - 0.5 && pos[destOf(q)]! < pos[destOf(p)]!);
    }
    // 低い所から出る線ほど左。同じ高さからは、下を通す線（遠いエリアへ）を左に、遠い順。そのあと、上から回す線を、近い順
    const gapFirst = (a: Trunk, b: Trunk) => b.sy - a.sy || Number(b.under) - Number(a.under) || (a.under ? pos[destOf(b)]! - pos[destOf(a)]! : pos[destOf(a)]! - pos[destOf(b)]!);
    // 変圧器の真下・開閉器の列の右に置く線は、すきまに置く線より、左（ケーブルは、深く、外側の縦線を通る。すきまの線の並びの下を通るので、線が交わらない）。
    // その中では、左の列から出る線ほど、左
    const xOf = (t: Trunk) => t.links[0]!.sx + (t.devArea ? (t.links[0]!.stackDx ?? DEV_STACK_OFFSET) : 0);
    const inside = mine.filter((x) => x.inArea || x.devArea).sort((a, b) => xOf(a) - xOf(b) || a.sy - b.sy);
    // 真下の並べ方（levels）では、つなぎ先の並びの順（左から右）に、並びを置く（線が交わらないように）
    const outside = mine.filter((x) => !(x.inArea || x.devArea)).sort(mode !== 'auto' && rowCount > 1 ? (a, b) => pos[destOf(a)]! - pos[destOf(b)]! : gapFirst);
    mine.splice(0, mine.length, ...inside, ...outside);
    mine.forEach((x, i) => { x.index = i; });
    const cables = mine.filter((x) => x.cable);
    cables.forEach((x, i) => { x.gi = i; x.gn = cables.length; });
  }

  /** 送り出しの開閉器の縦の並び（DS・VCB・ZCT・端末）の、すきまの左の端からの位置と、右へ伸びる幅（DGR・TCがあると広い） */
  const stackW = (area: number) => {
    const base = trunks.some((x) => x.from === area && groundOfDest(destOf(x))) ? STACK_W_GROUND : STACK_W;
    // 送り先名称が長いときは、端末の右に書く名称が入る広さにする（縦の線にかからないように）
    const head = getSymbol('cable-head');
    const names = [
      ...trunks.filter((x) => x.from === area && x.cable).flatMap((x) => x.links.flatMap((l) => (l.name.length > 0 ? [labelWidth(l.name)] : []))),
      // 途中の段のケーブルの注記（ケーブル端末の右に書く）
      ...trunks.filter((x) => x.from === area).flatMap((x) => x.links[0]!.stages.slice(0, -1).flatMap((st) => (st.cable && st.label.length > 0 ? [labelWidth(st.label)] : []))),
    ];
    const need = names.length > 0 ? head.box.w + LABEL_GAP + Math.max(...names) + 14 : 0;
    // 途中に付ける部品（VT・ZPD・GCは横に出る）が入る広さ
    const partNeed = Math.max(0, ...trunks.filter((x) => x.from === area).flatMap((x) => partsOfDest(destOf(x)).map((g) => partRight(g) + 14)));
    const looseNeed = trunks.some((x) => x.from === area && relaysOfDest(destOf(x)).length > 0) ? 20 + getSymbol('relay-ocr').box.w + 14 : 0;
    // 並びの右に書く文字（開閉器の定格など）が、幹の縦線にかからない広さ（記号の右の端から、文字、すきま）
    const labelNeed = Math.max(0, ...trunks.filter((x) => x.from === area).flatMap((x) => sendoutsOfDest(destOf(x)).map((i) => {
      const d0 = findSymbol(i.symbolId);
      return d0 && i.label.length > 0 ? d0.box.w + LABEL_GAP + labelWidth(i.label) - (portOf(d0, 'in')?.x ?? d0.box.w / 2) + 6 : 0;
    })));
    return Math.max(base, need, partNeed, looseNeed, labelNeed);
  };
  /** エリアの手前（左）のすきまの広さ。そのエリアの左のエリアから出る線の幹と、送り出しの開閉器の並びが入る広さ */
  const gapAfter = (a: number): number => {
    // 2回線受電で、母線連絡の遮断器を、A系とB系のあいだに横向きに置くとき：遮断器が、エリアの枠に、かからない広さ
    if (a === 0 && dualJoin && !dualB && !dualC && String(answers.dualBus ?? 'split') !== 'common') {
      return Math.max(AREA_GAP, busTieSpan(allItems, String(answers.busTieCount ?? '2') === '1') + 2 * (FRAME_PAD + 40) + tieShift);
    }
    // 3か所目をA系の左隣に置くとき：A系の右のすきま（B系とのあいだ）に、送り出しの線は入らない。送り出しの線の並びは、3か所目とA系のあいだのすきまに入る
    if (mirrorLeft && a === 0) return AREA_GAP;
    if (mirrorLeft && a === 2) return trunkGap(0);
    return trunkGap(a);
  };
  /** A系から、3か所目以降のエリアへ送り出すとき、その線の並びが、すきまの左側に入る広さ（母線連絡の遮断器は、その右に置く） */
  const trunkGap = (a: number): number => {
    const mine = trunks.filter((x) => x.from === a);
    if (mine.length === 0) return AREA_GAP;
    if (stackedArea(a)) {
      const w = stackW(a);
      // ケーブルの縦線は、いちばん右の並びのさらに右を、1本ずつ GROUP_STEP ずつずらして上がる。本数が多いときも、次のエリアに食い込まない広さ
      const risers = STACK_LEFT + (mine.length - 1) * (w + STACK_STEP) + w + TRUNK_STEP + Math.max(0, mine.filter((x) => x.cable).length - 1) * GROUP_STEP + 24;
      return Math.max(AREA_GAP, STACK_LEFT + mine.length * (w + STACK_STEP) + TRUNK_STEP * mine.length + 40, risers);
    }
    // ケーブル端末（横向き）が、すきまの中に入る広さ
    const run = getSymbol('cable-head').box.h + HEAD_MARGIN + SENDOUT_GAP + 12;
    return Math.max(AREA_GAP, 2 * run, 2 * (TRUNK_STEP * mine.length + 20));
  };

  /** 2回線受電（母線連絡あり）：A系から3か所目以降へ送り出すとき、送り出しの線の並びを、母線連絡の遮断器の左に置くための、寄せる量 */
  const tieShift = !mirrorLeft && trunks.some((x) => x.from === 0) ? trunkGap(0) : 0;


  type Moved = { dx: number; dy: number; part: (typeof parts)[number] };
  const moved: Moved[] = new Array<Moved>(parts.length);
  /** 縦線をそろえる、つなぎ元の番号（parts の順）。無ければ null */
  const spineParentOf = (a: number): number | null => {
    if (mode !== 'levels' || mirrorLeft || rowOf[a]! === 0) return null;
    const link = parts[a]!.link?.link;
    if (!link || link.merge || link.tap !== 'bus' || link.from >= parts[a]!.n) return null;
    const pi = parts.findIndex((q) => q.n === link.from);
    const pp = parts[pi];
    if (!pp || pp.result.taps.bus !== undefined || rowOf[pp.n] !== rowOf[a]! - 1) return null;
    return pi;
  };
  let right = -Infinity;
  /** 段の左端の位置（いちばん上の段の、1か所目の左端にそろえる） */
  const rowLeft = parts[0]!.result.bounds.x0;
  order.forEach((a, i) => {
    const part = parts[a]!;
    const b = part.result.bounds;
    const dy = dys[a]!;
    // 段の先頭は、段の左端から。同じ段の2番目以降は、左どなりの右に、すきまをあけて
    const first = i === 0 || rowOf[a] !== rowOf[order[i - 1]!];
    // 真下の並べ方で、つなぎ元の主回路の縦線が、そこで終わる（母線も、その下の機器も無い）ときは、段の先頭のエリアの縦線を、つなぎ元の縦線の真下にそろえる
    // （つなぎ元から、まっすぐ下へ、1か所目のつなぎ先まで降りる。2か所目以降のつなぎ先だけが、横へ出る）
    const alignTo = first && i > 0 ? spineParentOf(a) : null;
    const dx = i === 0 ? 0 : dualDJoin && a === 1 && moved[0] ? moved[0]!.dx + dualDDx : alignTo !== null && moved[alignTo] ? moved[alignTo]!.dx : first ? rowLeft - b.x0 : right + gapAfter(order[i - 1]!) - b.x0;
    if (first) right = -Infinity;
    moved[a] = { dx, dy, part };
    right = Math.max(right, b.x1 + dx);
  });

  // つなぎ元の母線から、まっすぐ下ろして収めるエリア：下ろす線が、母線の下の記号（ZPDなど）に当たらない位置へ、横にずらす
  for (let i = 0; i < parts.length; i++) {
    const from = directFrom[i];
    if (from === null || from === undefined) continue;
    const pi = parts.findIndex((q) => q.n === from);
    const bus = busOf(pi);
    const par = moved[pi];
    const kid = moved[i];
    if (!bus || !par || !kid) continue;
    const spans = parts[pi]!.result.symbols
      .map((sy) => ({ sy, rb: rotatedBox(getSymbol(sy.symbolId).box, sy.rotate) }))
      .filter(({ sy, rb }) => sy.y + rb.dy > bus.y + 2)
      .map(({ sy, rb }) => [sy.x + rb.dx - 14 + par.dx, sy.x + rb.dx + rb.w + 14 + par.dx] as const);
    const xl = bus.xl + par.dx;
    const xr = bus.x + par.dx;
    const hit = (x: number) => spans.some(([u, v]) => x >= u && x <= v);
    if (hit(kid.dx)) {
      const cands: number[] = [];
      for (const [u, v] of spans) cands.push(u - 1, v + 1);
      const ok = cands.filter((x) => x >= xl && x <= xr && !hit(x)).sort((u, v) => Math.abs(u - kid.dx) - Math.abs(v - kid.dx));
      if (ok.length > 0) kid.dx = ok[0]!;
    }
  }

  const symbols: PlacedSymbol[] = [];
  const wires: Wire[] = [];
  const frames: FrameMark[] = [];
  const areaBoxes: AreaBox[] = [];
  const texts: DrawingText[] = [];
  /** エリアどうしをつなぐケーブルの文字（あとで、線と重なっていれば、置き場所を変える） */
  const cableTexts: { t: DrawingText; ex: number; ty: number }[] = [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const ext = (a: number, b: number, c: number, d: number) => {
    x0 = Math.min(x0, a);
    y0 = Math.min(y0, b);
    x1 = Math.max(x1, c);
    y1 = Math.max(y1, d);
  };
  for (const { dx, dy, part } of moved) {
    const r = part.result;
    for (const sym of r.symbols) {
      symbols.push({ ...sym, x: sym.x + dx, y: sym.y + dy, labelAt: { ...sym.labelAt, x: sym.labelAt.x + dx, y: sym.labelAt.y + dy } });
    }
    for (const w of r.wires) wires.push({ ...w, x1: w.x1 + dx, y1: w.y1 + dy, x2: w.x2 + dx, y2: w.y2 + dy });
    // 複数エリアでは、エリアの枠線が、外箱の線と同じ位置に来るので、コの字の線は描かず、名前の文字だけにする（二重に描かない）
    for (const f of r.frames) frames.push({ ...f, x: f.x + dx, y: f.y + dy, bare: true });
    ext(r.bounds.x0 + dx, r.bounds.y0 + dy, r.bounds.x1 + dx, r.bounds.y1 + dy);
    // エリアの外枠：エリアの中身（記号・文字）を、少し余白をあけて囲む。送り出しの開閉器・ケーブルの線は、枠と枠のあいだ
    // 上の端は、外箱を表す線（FrameMark）の高さ：電柱・責任分界点・PAS・その下のケーブル端末までは、枠の外（ケーブルの途中から、枠の中）
    const boxTop = r.frames.length > 0 ? Math.min(...r.frames.map((f) => f.y)) + dy : r.bounds.y0 + dy - FRAME_PAD;
    // 形DのA系：枠の左右は、枠の中身（電源切替開閉器より下）だけで決める（左へずらした電柱・区分開閉器は、枠の外）
    const xr = dualDJoin && part.n === 0 && r.frames.length > 0 ? xRangeBelow(r, boxTop - dy) : null;
    const bx0 = (xr ? xr.x0 : r.bounds.x0) + dx - FRAME_PAD;
    const by0 = boxTop;
    areaBoxes.push({ x: bx0, y: by0, w: (xr ? xr.x1 : r.bounds.x1) + dx + FRAME_PAD - bx0, h: r.bounds.y1 + dy + FRAME_PAD - by0 });
    ext(bx0, by0, bx0 + areaBoxes[areaBoxes.length - 1]!.w, by0 + areaBoxes[areaBoxes.length - 1]!.h);
  }



  /** エリア（parts の順）ごとの、areaBoxes の中の番号（収めたエリアは、つなぎ元の枠と同じ番号） */
  let boxIdxOfPart: number[] = parts.map((_, i) => i);
  // つなぎ元と同じキュービクルの中に収めるエリア（linkMerge）：そのエリア自身の外枠は描かず、つなぎ元の外枠を、広げて含める（つなぎ元の、さらに親があるときも、いちばん上の親の枠に、まとめる）
  {
    const keep = areaBoxes.map(() => true);
    for (let n = parts.length - 1; n >= 0; n--) {
      const lk = parts[n]!.link?.link;
      if (!lk?.merge || lk.from >= parts[n]!.n) continue;
      const pi = parts.findIndex((p) => p.n === lk.from);
      const a = areaBoxes[n];
      const b = areaBoxes[pi];
      if (!a || !b || pi < 0) continue;
      const x0 = Math.min(a.x, b.x);
      const y0 = Math.min(a.y, b.y);
      const x1 = Math.max(a.x + a.w, b.x + b.w);
      const y1 = Math.max(a.y + a.h, b.y + b.h);
      areaBoxes[pi] = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      keep[n] = false;
    }
    if (keep.some((k) => !k)) {
      const newIdx: number[] = [];
      let c = 0;
      keep.forEach((k, i) => {
        newIdx[i] = k ? c++ : -1;
      });
      boxIdxOfPart = parts.map((_, i) => {
        if (newIdx[i]! >= 0) return newIdx[i]!;
        const lk = parts[i]!.link?.link;
        const pi = lk ? parts.findIndex((p) => p.n === lk.from) : -1;
        return pi >= 0 ? newIdx[pi]! : 0;
      });
      const kept = areaBoxes.filter((_, i) => keep[i]);
      areaBoxes.length = 0;
      areaBoxes.push(...kept);
    }
  }

  // 末端を下へずらしたエリア：主回路の縦線を、ずらした分だけ、のばす
  for (let pi = 0; pi < parts.length; pi++) {
    const sh = endShift[pi] ?? 0;
    const end = parts[pi]!.result.taps.end;
    if (sh === 0 || end === undefined || !moved[pi]) continue;
    if (!linkInfos.some((l) => l.from === pi) && !directFrom.some((f) => f === pi)) continue;
    wires.push({ x1: moved[pi]!.dx, y1: end + moved[pi]!.dy, x2: moved[pi]!.dx, y2: end + sh + moved[pi]!.dy });
  }

  // つなぎ元の母線から、まっすぐ下へ、線を下ろす（収めるエリアの主回路の縦線の位置で。母線が、そこまで届かないときは、母線を、その位置まで伸ばす）
  for (let i = 0; i < parts.length; i++) {
    const from = directFrom[i];
    if (from === null || from === undefined) continue;
    const pi = parts.findIndex((q) => q.n === from);
    const bus = busOf(pi);
    const par = moved[pi];
    const kid = moved[i];
    if (!bus || !par || !kid) continue;
    const yb = bus.y + par.dy;
    const yt = topOf(parts[i]!.result) + kid.dy;
    const xl = bus.xl + par.dx;
    const xr = bus.x + par.dx;
    const xc = kid.dx;
    if (xc < xl - 0.5) wires.push({ x1: xc, y1: yb, x2: xl, y2: yb });
    else if (xc > xr + 0.5) wires.push({ x1: xr, y1: yb, x2: xc, y2: yb });
    wires.push({ x1: xc, y1: yb, x2: xc, y2: yt });
  }

  /** 描かないエリアの枠の番号（形Dの、電柱の上で切り替えるときの、B系の枠） */
  let dropBox: number | null = null;
  // 2回線受電：母線連絡（2台のVCBの下を、線でつなぐ）／共通の母線（A系の母線の右端と、B系の母線の左端を、線でつなぐ）
  if (dualJoin) {
    const A = moved[0]!;
    const B = moved[1]!;
    if (dualDJoin) {
      // 形D：A系（左）・B系（右）の線の下端から、電源切替開閉器の左右の接続点の高さまで下ろし、横に入れる
      const t = A.part.result.taps.dualDt!;
      const dt = symbols.find((sy) => sy.role === 'dual-dt' && !/^a\d+:/.test(sy.id));
      const dd = dt ? getSymbol(dt.symbolId) : undefined;
      const lp = dd?.ports.find((q) => q.id === 'l');
      const rp = dd?.ports.find((q) => q.id === 'r');
      if (dt && lp && rp) {
        const py = t.portY + A.dy;
        const xa = A.dx - dualDDx;
        const xb = B.dx;
        const yb = B.part.result.taps.end + B.dy;
        // 白紙で始めた案件で、A系・B系の電柱の上（引込・PAS）を、まだ答えていないときは、その側の線を引かない（どこにもつながらない線になるため。全体の再検査 15）
        const aHas = A.part.result.symbols.some((sy) => sy.role !== 'dual-dt' && sy.y < t.y);
        const bHas = B.part.result.symbols.length > 0;
        if (aHas) wires.push({ x1: xa, y1: t.inletEnd + A.dy, x2: xa, y2: py }, { x1: xa, y1: py, x2: dt.x + lp.x, y2: py });
        if (bHas) wires.push({ x1: xb, y1: yb, x2: xb, y2: py }, { x1: xb, y1: py, x2: dt.x + rp.x, y2: py });
        // 電源切替開閉器の名前：B系の横の線にかからないよう、線の下（右の線の端より右）に書く
        if (dt.label.length > 0) dt.labelAt = { x: dt.x + dd!.box.w + 12, y: py + 24, anchor: 'start' };
        // 電源切替開閉器の横の客柱：A系の横の線にかからないよう、線の下へ下げる
        const dp = symbols.find((sy) => sy.role === 'dual-dt-pole' && !/^a\d+:/.test(sy.id));
        if (dp) {
          const ny = py + 8;
          dp.labelAt = { ...dp.labelAt, y: dp.labelAt.y + (ny - dp.y) };
          dp.y = ny;
        }
        // 引込盤の中のとき：A系・B系のケーブルの受ける側の端末・電源切替開閉器・引込ケーブルの送り出し側の端末を、一点鎖線の枠（引込盤）で囲む。
        // B系のエリアの枠は、描かない（B系は、電柱の上の部分だけ）。枠の番号は、B系のものを、引込盤に使う
        const bi = boxIdxOfPart[1]!;
        if (String(answers.dualDtPlace ?? 'pole') === 'board') {
          const heads = symbols.filter((sy) => sy.role === 'dt-cable-site' || sy.role === 'a2:dt-cable-site');
          const inner = [...heads, dt, ...symbols.filter((sy) => sy.role === 'cable-head-source' || sy.role === 'dual-dt-pole')].filter((sy) => sy.role !== 'cable-head-source' || sy.y > dt.y);
          let x0b = Infinity;
          let y0b = Infinity;
          let x1b = -Infinity;
          let y1b = -Infinity;
          for (const sy of inner) {
            const rb = rotatedBox(getSymbol(sy.symbolId).box, sy.rotate);
            x0b = Math.min(x0b, sy.x + rb.dx);
            y0b = Math.min(y0b, sy.y + rb.dy);
            x1b = Math.max(x1b, sy.x + rb.dx + rb.w);
            y1b = Math.max(y1b, sy.y + rb.dy + rb.h);
            if (sy.label.length > 0) {
              const lr = labelRect(sy.labelAt, sy.label);
              x0b = Math.min(x0b, lr.x0);
              x1b = Math.max(x1b, lr.x1);
              y1b = Math.max(y1b, lr.y1);
            }
          }
          const top = (heads.length > 0 ? y0b : dt.y) - BOARD_PAD;
          // 下の辺は、受電設備の枠の名前（枠の上の文字）にかからない高さまで
          const cub = areaBoxes[boxIdxOfPart[0]!];
          const bottom = Math.min(y1b + FRAME_PAD, cub ? cub.y - 22 : Infinity);
          const box = { x: x0b - BOARD_SIDE, y: top, w: x1b - x0b + 2 * BOARD_SIDE, h: bottom - top };
          const name = String(answers.dualBoardName ?? '').trim() || '引込盤';
          areaBoxes[bi] = box;
          frames.push({ x: box.x, y: box.y, w: box.w, label: name, bare: true });
          ext(box.x, box.y - 14, box.x + box.w, box.y + box.h);
        } else {
          dropBox = bi;
        }
      }
    } else if (dualC) {
      // 形C：A系・B系の線は、合流点の高さで、横にそろう。B系の縦線の下端（合流点）から、A系の縦線まで、横の線で合流する
      const ja = A.part.result.taps.junction!;
      const jb = B.part.result.taps.junction!;
      wires.push({ x1: jb.x + B.dx, y1: jb.y + B.dy, x2: ja.x + A.dx, y2: jb.y + B.dy });
    } else if (dualB) {
      // 形B：B系の切替用LBSの出口から下へ、A系の主回路の縦線（LBSの出口の少し下）まで、合流する線を引く
      const la = A.part.result.taps.dualLbsOut!;
      const lb = B.part.result.taps.dualLbsOut!;
      const xa = la.x + A.dx;
      const xb = lb.x + B.dx;
      const y0 = lb.y + B.dy;
      const ym = la.y + A.dy + MERGE_DROP;
      wires.push({ x1: xb, y1: y0, x2: xb, y2: ym });
      wires.push({ x1: xb, y1: ym, x2: xa, y2: ym });
    } else if (String(answers.dualBus ?? 'split') === 'common') {
      const ba = A.part.result.taps.bus!;
      const bb = B.part.result.taps.bus!;
      wires.push({ x1: ba.x + A.dx, y1: ba.y + A.dy, x2: bb.xl + B.dx, y2: ba.y + A.dy });
    } else {
      // 母線連絡：A系の母線の右はしと、B系の母線の左はしのあいだに、遮断器を、横向きに置く（×印は、母線の側）
      const ba = A.part.result.taps.bus!;
      const bb = B.part.result.taps.bus!;
      placeBusTie(allItems, symbols, wires, { xa: ba.x + A.dx, xb: bb.xl + B.dx, y: ba.y + A.dy, shift: tieShift }, String(answers.busTieCount ?? '2') === '1');
    }
  }

  /** すきまの左の端（元のエリアなどの右の端）。このエリアの左の端から、すきまの広さを引いた位置 */
  const gapLeftOf = (from: number): number => {
    // 3か所目をA系の左隣に置くとき：送り出しの線は、「A系の右のすきま」に作ってから、左右を入れ替える
    if (mirrorLeft && from === 0) return moved[0]!.part.result.bounds.x1 + moved[0]!.dx;
    // 2回線受電の形D：B系（PASだけ）は、A系の上の、電源切替開閉器の横に重ねて置くので、A系の右どなりのエリアではない。
    // B系の手前を「すきま」にすると、送り出しの線が、A系の母線の下の機器に重なる（全体の再検査 15）。A系・B系の右の端から
    if (dualDJoin && from === 0 && rowNext(0) === 1) {
      const nx2 = rowNext(1);
      const edge = Math.max(moved[0]!.part.result.bounds.x1 + moved[0]!.dx, moved[1]!.part.result.bounds.x1 + moved[1]!.dx);
      const next2 = nx2 === undefined ? undefined : moved[nx2];
      return next2 ? next2.part.result.bounds.x0 + next2.dx - gapAfter(1) : edge;
    }
    const nx = rowNext(from);
    const next = nx === undefined ? undefined : moved[nx];
    return next ? next.part.result.bounds.x0 + next.dx - gapAfter(from) : moved[from]!.part.result.bounds.x1 + moved[from]!.dx;
  };
  /** 送り出しの開閉器の並び（縦）の、縦線の位置 */
  /** 主回路の縦線の真下から、そのまま下へ降りる幹か（つなぎ先の縦線を、つなぎ元の縦線の真下にそろえたもの） */
  const alignedTrunk = (tr: Trunk): boolean => {
    if (tr.links.length !== 1 || tr.cable === undefined) return false;
    const l = tr.links[0]!;
    const pi = spineParentOf(parts.findIndex((q) => q.n === l.n));
    return pi !== null && parts[pi]!.n === tr.from && Math.abs(moved[parts.findIndex((q) => q.n === l.n)]!.dx - (moved[pi]!.dx + l.sx)) < 0.5 && l.feedFrom === undefined && !l.dev;
  };
  const stackX = (tr: Trunk): number => {
    if (alignedTrunk(tr)) return moved[tr.from]!.dx + tr.links[0]!.sx;
    const before = trunks.filter((x) => x.from === tr.from && x.index < tr.index && alignedTrunk(x)).length;
    return gapLeftOf(tr.from) + STACK_LEFT + (tr.index - before) * (stackW(tr.from) + STACK_STEP);
  };
  /** 幹の、縦の線の位置（送り出しの開閉器があるときは、並びの右。無いときは、すきまの真ん中から、幹ごとに少しずつ右へ） */
  // 前のエリアの指定の位置から、このエリアの上へ、ケーブルの線を引く
  const maxLines = Math.max(1, ...linkInfos.map((l) => l.label.length));
  /** 遠くのエリアへ渡す線が通る高さの間隔（文字が入る分、広げる） */
  const laneStep = 12 + maxLines * LABEL_LINE;
  // 間にほかのエリアをはさむ線は、枠の上端から離れた高さを、1本ずつ通る（短い線ほど、低い）
  const lanes = new Map<LinkInfo, number>();
  // 段ごとに（行き先の段の、枠の上の通路を使うので）、数える。同じ段の中の、間にエリアをはさむ線を先に、段をまたぐ線を、そのあとに
  for (let r = 0; r < rowCount; r++) {
    const here = linkInfos.filter((l) => rowOf[l.n] === r);
    const same = here
      .filter((l) => rowOf[l.from] === r && pos[l.n]! - pos[l.from]! > 1 && !trunks.some((t) => t.under && t.links.includes(l)))
      .sort((a, b) => pos[a.n]! - pos[a.from]! - (pos[b.n]! - pos[b.from]!) || pos[a.from]! - pos[b.from]!);
    same.forEach((l, i) => lanes.set(l, i + 1));
    // 段をまたぐ線：横に進む距離が短いものを、枠に近い通路に（長い線が、短い線の縦線を横切らないように）
    const span = (l: LinkInfo) => Math.abs(moved[l.from]!.dx + l.sx - moved[l.n]!.dx);
    // 真下の並べ方（levels）：下りるケーブルは、左の線ほど、枠に近い通路（交わらない）
    const down = here
      .filter((l) => rowOf[l.from] !== r)
      .sort(mode !== 'auto' ? (a, b) => pos[a.n]! - pos[b.n]! : (a, b) => span(a) - span(b) || a.from - b.from || a.n - b.n);
    if (mode !== 'auto') {
      // 真下の並べ方：横に進む範囲が重ならない線は、同じ高さの通路を、いっしょに使う（通路が1本で済むので、段のあいだが狭くなる）
      const range = (l: LinkInfo): [number, number] => {
        const tr = trunks.find((t) => t.links.includes(l));
        const sxl = moved[l.from]!.dx + l.sx;
        // 送り出しの並びの位置（母線の脇に置くときは、分岐の位置。すきまに置くときは、すきまの中）から、行き先まで、横に進む
        const a = tr ? (tr.devArea ? sxl + (l.stackDx ?? DEV_STACK_OFFSET) : tr.inArea ? sxl : stackX(tr)) : sxl;
        const b = moved[l.n]!.dx;
        return [Math.min(a, b) - 30, Math.max(a, b) + 30];
      };
      const laneRanges: [number, number][][] = [];
      for (const l of down) {
        const [lo, hi] = range(l);
        let k = 0;
        while (k < laneRanges.length && laneRanges[k]!.some(([a, b]) => lo < b && a < hi)) k++;
        if (k === laneRanges.length) laneRanges.push([]);
        laneRanges[k]!.push([lo, hi]);
        lanes.set(l, same.length + k + 1);
      }
    } else {
      down.forEach((l, i) => lanes.set(l, same.length + i + 1));
    }
  }
  /**
   * 2段以上はなれた段へ行く線：間の段のエリアを突き抜けないように、いちばん右の外側（余白）を通って下りる。
   * 送り出す側の段のすぐ下の通路を、右の余白まで進み、余白を、行き先の段の上の通路まで下りて、行き先の真上へ戻る。
   */
  const farLinks = linkInfos.filter((l) => rowOf[l.n]! > rowOf[l.from]! + 1);
  /** 通路の線の数（段ごと）。余白まで進む横の線は、送り出す側の段のすぐ下の通路を使う */
  const legLane = new Map<LinkInfo, number>();
  const marginK = new Map<LinkInfo, number>();
  {
    const count = new Array<number>(rowCount).fill(0);
    for (const l of linkInfos) if (!farLinks.includes(l)) count[rowOf[l.n]!] = Math.max(count[rowOf[l.n]!]!, lanes.get(l) ?? 0);
    for (const l of farLinks) count[rowOf[l.n]!] = Math.max(count[rowOf[l.n]!]!, lanes.get(l) ?? 0);
    [...farLinks]
      .sort((a, b) => rowOf[a.from]! - rowOf[b.from]! || rowOf[b.n]! - rowOf[a.n]! || a.from - b.from || a.n - b.n)
      .forEach((l) => {
        const band = rowOf[l.from]! + 1;
        count[band] = count[band]! + 1;
        legLane.set(l, count[band]!);
      });
    // 余白の線の並び：遠い段へ行く線ほど、外側（右）
    [...farLinks].sort((a, b) => rowOf[a.n]! - rowOf[b.n]! || a.n - b.n || a.from - b.from).forEach((l, i) => marginK.set(l, i));
  }
  /** 行き先のエリアの枠の上端（段ごとにそろっている） */
  const eyOf = (area: number) => rowTops[rowOf[area]!]!;
  const tyOf = (l: LinkInfo) => eyOf(l.n) - LINK_RISE - (lanes.get(l) ?? 0) * laneStep;
  /** 遠い段へ行く線の、余白まで進む横の線の高さ（送り出す側の段のすぐ下の通路） */
  const legY = (l: LinkInfo) => rowTops[rowOf[l.from]! + 1]! - LINK_RISE - (legLane.get(l) ?? 0) * laneStep;
  /** 余白の線（遠い段へ行く線）の、縦線の位置：全部のエリア・縦の並びの、さらに右 */
  const marginX = (l: LinkInfo): number => {
    const edge = Math.max(...parts.map((p) => moved[p.n]!.part.result.bounds.x1 + moved[p.n]!.dx + (outCount(p.n) > 0 ? gapAfter(p.n) : 0)));
    return edge + 60 + (marginK.get(l) ?? 0) * 24;
  };
  /** 段 r の枠の上端から、上へ、通路として使う高さ（はみ出す端末・文字と、ケーブルが通る高さのうち、大きいほう） */
  const bandH = (r: number): number => {
    let up = 0;
    for (const part of parts) if (rowOf[part.n] === r) up = Math.max(up, topOf(part.result) - part.result.bounds.y0 + FRAME_PAD);
    const maxLane = Math.max(0, ...linkInfos.filter((l) => rowOf[l.n] === r).map((l) => lanes.get(l) ?? 0), ...farLinks.filter((l) => rowOf[l.from]! + 1 === r).map((l) => legLane.get(l) ?? 0));
    return Math.max(up, LINK_RISE + maxLane * laneStep + maxLines * LABEL_LINE + 24);
  };
  /** 段 r の縦の並びが、避ける相手として数える、いちばん下の高さ（これより下は、下の段の通路・エリアなので、数えない） */
  const capOf = (r: number): number => (r + 1 < rowCount ? rowTops[r + 1]! - bandH(r + 1) : Infinity);
  const trunkX = (tr: Trunk): number => {
    if (tr.under) {
      // 間のエリアの下を通して、送り先のエリアのすぐ手前（左のすきまの右端）から上げる
      const m = moved[destOf(tr)]!;
      return m.part.result.bounds.x0 + m.dx - 14;
    }
    // 真下の並べ方で、すぐ下の段のエリアへ、1本だけ送る線：送り出しの並びの真下から、そのまま、下へ（横へ寄り道をしない）。曲がる所が、少なくなる
    if (mode !== 'auto' && tr.links.length === 1 && stackedTrunk(tr) && rowOf[tr.links[0]!.n] === rowOf[tr.from]! + 1 && !mirrorLeft) {
      const sxl = tr.links[0]!.sx + moved[tr.from]!.dx;
      return tr.devArea ? sxl + (tr.links[0]!.stackDx ?? DEV_STACK_OFFSET) : tr.inArea ? sxl : stackX(tr);
    }
    if (stackedArea(tr.from)) {
      // 同じ位置から出るケーブルの線が2本以上：近いエリアへの線ほど、外側（右）を通る。
      // 遠いエリアへの線は、横の線が高い所を通るので、内側にしておくと、近い線の縦線と交わらない
      if (tr.cable && tr.gn > 1 && !(mode !== 'auto' && rowCount > 1)) {
        const last = trunks.find((x) => x.cable && x.from === tr.from && x.gi === tr.gn - 1)!;
        return stackX(last) + stackW(tr.from) + TRUNK_STEP + (tr.gn - 1 - tr.gi) * GROUP_STEP;
      }
      return stackX(tr) + stackW(tr.from) + TRUNK_STEP;
    }
    const nx2 = mirrorLeft && tr.from === 0 ? undefined : rowNext(tr.from);
    const next = nx2 === undefined ? undefined : moved[nx2];
    const base = next ? next.part.result.bounds.x0 + next.dx - gapAfter(tr.from) / 2 : moved[tr.from]!.part.result.bounds.x1 + moved[tr.from]!.dx + AREA_GAP / 2;
    return base + TRUNK_STEP * tr.index;
  };
  /** 左右を入れ替える、A系の左右の真ん中を軸にした値（x' ＝ 軸 － x。A系の枠の左端は、右のすきまの右端の、入れ替え先になる） */
  const mirrorAxis = (): number => moved[0]!.part.result.bounds.x0 + moved[0]!.part.result.bounds.x1 + 2 * moved[0]!.dx;

  /** 描いた幹の並び（記号・文字・線）の、いちばん下の端。左の幹ほど深く（長く）するために使う */
  const bottomOf = new Map<Trunk, number>();
  const stackLow = new Map<Trunk, number>();
  /** 送り出し側のケーブル端末（三角の印）と、そのつなぎ元（parts の順ではなく、エリアの番号）。つなぎ元の枠に含めるために覚える */
  const sendHeads: { from: number; sym: PlacedSymbol }[] = [];
  /** 段をまたぐ線の、下へ下りる部分・通路の部分の線と文字。縦の並びが、これを避けて、下へ延びないように、除く */
  const interWires = new Set<Wire>();
  const interTexts = new Set<DrawingText>();
  const wireRanges: { from: number; to: number }[] = [];
  const DROP_MARGIN = 14;
  /** 描く順：同じエリアの中では、右の幹から（左の幹の、縦の長さを、右の幹の下端に合わせて決めるため） */
  const trunkOrder = [...trunks].sort((x, y) => y.from - x.from || y.index - x.index);
  for (const tr of trunkOrder) {
    const from = moved[tr.from]!;
    const s0 = symbols.length;
    const w0 = wires.length;
    const t0 = texts.length;
    // 3か所目をA系の左隣に置くとき：A系からの送り出しの線は、3か所目が「右にある」つもりで作り（送り先の位置は、軸で入れ替えた位置にする）、作り終えたあと、左右を入れ替える
    const mirrorTrunk = mirrorLeft && tr.from === 0;
    const axisK = mirrorTrunk ? mirrorAxis() : 0;
    const savedDest = mirrorTrunk ? moved[2] : undefined;
    const savedBounds = [x0, y0, x1, y1];
    if (mirrorTrunk) moved[2] = { ...moved[2]!, dx: axisK - moved[2]!.dx };
    // 分岐する位置のx：高圧母線のときは母線の右端、それ以外は主回路の縦線
    const sx = tr.links[0]!.sx + from.dx;
    const sy0 = tr.sy;
    const sy = sy0;
    const feedFrom = tr.links[0]!.feedFrom;
    if (feedFrom !== undefined) {
      wires.push({ x1: sx, y1: feedFrom, x2: sx, y2: sy0 });
      ext(sx, feedFrom, sx, sy0);
    }
    const gx = trunkX(tr);
    // 遠い段へ行く線の縦線（幹）は、余白まで進む横の線の高さまで。それ以外は、行き先の枠の上の通路の高さまで
    const tops = tr.links.map((l) => (farLinks.includes(l) ? legY(l) : tyOf(l)));
    const topY = Math.min(...tops);
    const lowY = Math.max(...tops);

    // 送り出しの開閉器：母線から横に出た線を、90度曲げて、下向きに、ふつうの向きで、DS・VCB・ZCT・ケーブル端末を並べる。そのあと、横へ
    const sends = sendoutsOfDest(destOf(tr));
    // 縦の並びを作るか：開閉器があるとき、または、ケーブル端末があるとき（端末は、必ず、下向きに置く）
    const useStack = stackedTrunk(tr);
    // 並びの下の端（ここから、横へケーブルを引く）。縦の並びが無いときは、分岐の高さ
    let endY = sy;
    if (useStack) {
      const gr = groundOfDest(destOf(tr));
      // 変圧器の真下に置くときは、変圧器の列の位置（sx）。ほかは、エリアのすきま
      const xs = tr.devArea ? sx + (tr.links[0]!.stackDx ?? DEV_STACK_OFFSET) : tr.inArea ? sx : stackX(tr);
      // 同じエリアから、高さの違う幹が複数あるときは、2本目からは、ケーブル端末のIDに印を付ける（開閉器のIDは、送り先の番号つきなので、印は要らない）
      const sfx = tr.oid === 0 ? '' : `-${tr.links[0]!.n + 1}`;
      // 同じ位置から出る2本目以降のケーブルは、前の線の縦の並びの位置から、右へ分かれる（同じ線を、重ねて引かない）
      const prevCable = tr.cable && tr.gi > 0 ? trunks.find((x) => x.cable && x.from === tr.from && x.gi === tr.gi - 1) : undefined;
      // （前の線から分かれるのは、同じ位置（同じ変圧器の二次側など）から出る線だけ。違う変圧器の出口から出る線は、自分の出口から、横へ出る）
      const prev = prevCable && !prevCable.inArea && !tr.inArea && !prevCable.devArea && !tr.devArea && Math.abs(prevCable.sy - tr.sy) < 0.5 && Math.abs(prevCable.links[0]!.sx - tr.links[0]!.sx) < 0.5 ? prevCable : undefined;
      const startX = prev ? stackX(prev) : sx;
      // （変圧器の真下に置くときは、横へは出ない。変圧器の出口から、そのまま真下へ）
      if (!tr.inArea && Math.abs(startX - xs) > 0.5) {
        wires.push({ x1: startX, y1: sy, x2: xs, y2: sy });
        ext(startX, sy, xs, sy);
      }
      let y = sy;
      /** 縦の並びに、記号を1つ置く。入口を、いまの位置から SENDOUT_GAP 下に。出口の高さを返す */
      const stackPut = (id: string, role: string, symbolId: string, label: string[], opt: { rotate?: 0 | 180; dashedIn?: boolean } = {}): PlacedSymbol => {
        const d0 = getSymbol(symbolId);
        const ip = portOf(d0, 'in') ?? d0.ports[0]!;
        const op = portOf(d0, 'out') ?? d0.ports[d0.ports.length - 1]!;
        // 180°回した記号（途中のケーブルの、向かい側の端末）は、回したあとの入口・出口を使う
        const rot = opt.rotate ?? 0;
        const entry = rot === 180 ? { x: rotatedPort(d0.box, op.x, op.y, 180)[0], y: rotatedPort(d0.box, op.x, op.y, 180)[1] } : ip;
        const exit = rot === 180 ? { x: rotatedPort(d0.box, ip.x, ip.y, 180)[0], y: rotatedPort(d0.box, ip.x, ip.y, 180)[1] } : op;
        const entryY = y + SENDOUT_GAP;
        wires.push({ x1: xs, y1: y, x2: xs, y2: entryY, ...(opt.dashedIn ? { dashed: true } : {}) });
        const sym: PlacedSymbol = {
          id, role, symbolId, x: xs - entry.x, y: entryY - entry.y, rotate: rot, label,
          labelAt: { x: xs - entry.x + d0.box.w + LABEL_GAP, y: entryY - entry.y + 10, anchor: 'start' },
        };
        symbols.push(sym);
        ext(sym.x, sym.y, sym.x + d0.box.w, sym.y + d0.box.h);
        if (label.length > 0) {
          const lr = labelRect(sym.labelAt, label);
          ext(lr.x0, lr.y0, lr.x1, lr.y1);
        }
        y = sym.y + exit.y;
        ext(xs, entryY, xs, y);
        return sym;
      };
      // ZCTの位置：primary＝開閉器（VCB・LBS）の一次側（手前）、secondary＝二次側（すぐ後ろ）、cable（初期値）＝ケーブル端末のすぐ手前（CT → ZCT → ケーブル端末の順。第24弾 項目4）
      // cable-below＝ケーブル端末の下（ケーブルの途中）。端末の手前・下の両方の図面がある（2027-01-02 利用者の決めごと）。
      // 送り出しに開閉器（VCB・LBS）が無いときは、母線の位置は選べないので、ケーブル端末の手前
      const zctPos = gr?.zct.pos === 'cable-below' ? 'cable-below' : gr?.coil && (gr.zct.pos === 'bus-primary' || gr.zct.pos === 'bus-secondary') ? gr.zct.pos : 'cable';
      let zsym: PlacedSymbol | undefined;
      const putZct = (opt: { dashedIn?: boolean } = {}) => {
        if (gr && !zsym) zsym = stackPut(`${gr.zct.id}`, `${gr.zct.role}`, 'zct', [], opt);
      };
      let breaker: PlacedSymbol | undefined;
      // 段ごと（1段目から順に）：開閉器 → 線（ケーブルなら、端末）。最後の段のケーブルは、送り先のエリアへ向かう（端末は下向きの1つだけ。もう一方は、送り先の側）
      const stages = tr.links[0]!.stages;
      // 遮断できる開閉器（VCB・LBS）が、はじめにある段。地絡継電器・OCRのTC（トリップコイル）は、この段の開閉器につく
      const isBreaking = (id: string) => id === 'vcb' || id === 'vcb-draw' || id === 'lbs' || id === 'lbs-pf';
      const firstBreaking = stages.findIndex((_, si) => sends.some((x) => (x.stage ?? 1) === si + 1 && isBreaking(x.symbolId))) + 1;
      const groundStage = gr?.zct.stage ?? (firstBreaking || 1);
      const base = tr.from === 0 ? '' : `a${tr.from + 1}:`;
      // 送り出しの途中に付ける部品（VT・CT・ZPD・GC）。縦の並びの、いまの位置から、順に置く
      const parts = partsOfDest(destOf(tr));
      const dest0 = destOf(tr);
      const place = (it: PlacedItem, x: number, yy: number, rotate: number, label: string[], at: { x: number; y: number }): PlacedSymbol => {
        const d = getSymbol(it.symbolId);
        const sym: PlacedSymbol = { id: it.id, role: it.role, symbolId: it.symbolId, x, y: yy, rotate, label, labelAt: { x: at.x, y: at.y, anchor: 'start' } };
        symbols.push(sym);
        const rb = rotatedBox(d.box, rotate);
        ext(x + rb.dx, yy + rb.dy, x + rb.dx + rb.w, yy + rb.dy + rb.h);
        if (label.length > 0) {
          const lr = labelRect(sym.labelAt, label);
          ext(lr.x0, lr.y0, lr.x1, lr.y1);
        }
        return sym;
      };
      /** 置いた継電器（トリップコイルとつなぐため） */
      const partRelays: { sym: PlacedSymbol; it: PlacedItem }[] = [];
      /** 機器（CT・VT）の二次側（secX・secY）から、右へ、試験端子 → 継電器をつなぐ。継電器が複数のときは、縦に並べる。いちばん下の高さを返す */
      const putRelays = (g: PartGroup, secX: number, secY: number): number => {
        const rels = relaysOfDest(dest0).filter((r) => r.n === g.n);
        if (rels.length === 0) return secY;
        let x = secX;
        const tt = ttOfPart(dest0, g.n);
        if (tt) {
          const td = getSymbol('test-terminal');
          const tin = portOf(td, 'in')!;
          const tout = portOf(td, 'out')!;
          const tx = x + 12;
          place(tt, tx, secY - tin.y, 0, [], { x: tx, y: secY });
          wires.push({ x1: x, y1: secY, x2: tx + tin.x, y2: secY });
          x = tx + tout.x;
        }
        const rd = getSymbol('relay-ocr');
        const rl = portOf(rd, 'l')!;
        const jx = rels.length > 1 ? x + 10 : x;
        if (rels.length > 1) {
          wires.push({ x1: x, y1: secY, x2: jx, y2: secY });
          wires.push({ x1: jx, y1: secY, x2: jx, y2: secY + (rels.length - 1) * RELAY_ROW });
        }
        rels.forEach((r, i) => {
          const yy = secY + i * RELAY_ROW;
          const rx = jx + 12;
          const sym = place(r.it, rx - rl.x, yy - rl.y, 0, [], { x: rx, y: yy });
          wires.push({ x1: jx, y1: yy, x2: rx, y2: yy });
          partRelays.push({ sym, it: r.it });
        });
        return secY + (rels.length - 1) * RELAY_ROW + rd.box.h / 2;
      };
      const putParts = (slot: string) => {
        for (const g of parts.filter((x) => x.pos === slot)) {
          if (g.kind === 'ct') {
            const csym = stackPut(g.main.id, g.main.role, 'ct', g.main.label);
            if (relaysOfDest(dest0).some((r) => r.n === g.n)) {
              // 継電器をつなぐCT：二次側の線が、文字にかからないように、文字は、二次側の線の下に書く
              const cd = getSymbol('ct');
              const csec = portOf(cd, 'sec')!;
              csym.labelAt = { x: csym.labelAt.x, y: csym.y + csec.y + 22, anchor: 'start' };
              const lr = labelRect(csym.labelAt, g.main.label);
              ext(lr.x0, lr.y0, lr.x1, lr.y1);
              const rb = putRelays(g, csym.x + csec.x, csym.y + csec.y);
              // 継電器が縦に並んで、CTより下まで伸びるときは、縦の線を、その分だけ延ばす
              if (rb + 8 > y) {
                wires.push({ x1: xs, y1: y, x2: xs, y2: rb + 8 });
                ext(xs, y, xs, rb + 8);
                y = rb + 8;
              }
            }
            continue;
          }
          // 横に出る部品：縦の線の途中から、右へ分岐する
          const tapY = y + (g.kind === 'vt' ? 38 : 24);
          wires.push({ x1: xs, y1: y, x2: xs, y2: tapY });
          ext(xs, y, xs, tapY);
          let bottom = tapY;
          if (g.kind === 'vt') {
            // PF（左へ90°回す：入口が左、出口が右）→ VT。ラベルはVTの右
            const pfd = getSymbol('pf');
            const pin = portOf(pfd, 'in')!;
            const pout = portOf(pfd, 'out')!;
            const [ix, iy] = rotatedPort(pfd.box, pin.x, pin.y, 270);
            const [ox, oy] = rotatedPort(pfd.box, pout.x, pout.y, 270);
            const px = xs + PART_VT_DX - ix;
            const py = tapY - iy;
            const vtd = getSymbol('vt');
            const vin = portOf(vtd, 'in')!;
            const vx = px + ox + 10 - vin.x;
            const lbl = g.pf!.label;
            const ly = tapY - ((lbl.length - 1) * LABEL_LINE) / 2 + 4;
            const hasRelay = relaysOfDest(dest0).some((r) => r.n === g.n);
            // 文字は、PFのもの（主回路のVTと同じ）。位置は、VTの右に書く（継電器をつなぐときは、二次側の線にかからないよう、機器の下に書く）
            place(g.pf!, px, py, 270, lbl, hasRelay ? { x: px, y: tapY + 36 } : { x: vx + vtd.box.w + LABEL_GAP, y: ly });
            place(g.main, vx, tapY - vin.y, 0, [], { x: vx, y: tapY });
            if (hasRelay) {
              const vsec = portOf(vtd, 'sec')!;
              const rb = putRelays(g, vx + vsec.x, tapY - vin.y + vsec.y);
              bottom = Math.max(rb, tapY + 36 + (lbl.length - 1) * LABEL_LINE + 6);
            }
            wires.push({ x1: xs, y1: tapY, x2: xs + PART_VT_DX, y2: tapY });
            wires.push({ x1: px + ox, y1: py + oy, x2: vx + vin.x, y2: tapY });
            ext(xs, tapY, xs + PART_VT_DX, tapY);
            bottom = Math.max(bottom, tapY + Math.max(pfd.box.w / 2, 22));
          } else if (g.kind === 'zpd') {
            const zd = getSymbol('zpd');
            const zin = portOf(zd, 'in')!;
            const zout = portOf(zd, 'out')!;
            const zx = xs + PART_ZPD_X(g);
            const zy = tapY + HANG_GAP;
            place(g.main, zx, zy, 0, ['ZPD'], { x: zx + zd.box.w + LABEL_GAP, y: zy + 14 });
            wires.push({ x1: xs, y1: tapY, x2: zx + zin.x, y2: tapY });
            wires.push({ x1: zx + zin.x, y1: tapY, x2: zx + zin.x, y2: zy + zin.y });
            ext(xs, tapY, zx + zin.x, tapY);
            bottom = zy + zd.box.h;
            if (g.ovgr) {
              const od = getSymbol('relay-ovgr');
              const orr = portOf(od, 'r')!;
              const oy = zy + zout.y - orr.y;
              const ox = zx - 14 - orr.x;
              place(g.ovgr, ox, oy, 0, [], { x: ox, y: oy });
              wires.push({ x1: ox + orr.x, y1: zy + zout.y, x2: zx + zout.x, y2: zy + zout.y });
              ext(ox, oy, ox + od.box.w, oy + od.box.h);
            }
          } else {
            const gd = getSymbol('gc');
            const gin = portOf(gd, 'in')!;
            const gx0 = xs + PART_GC_DX - gin.x;
            const gy = tapY + HANG_GAP;
            place(g.main, gx0, gy, 0, g.main.label, { x: gx0 + gd.box.w + LABEL_GAP, y: gy + gd.box.h / 2 });
            wires.push({ x1: xs, y1: tapY, x2: xs + PART_GC_DX, y2: tapY });
            wires.push({ x1: xs + PART_GC_DX, y1: tapY, x2: xs + PART_GC_DX, y2: gy + gin.y });
            ext(xs, tapY, xs + PART_GC_DX, tapY);
            bottom = gy + gd.box.h;
          }
          // 縦の線は、部品の下まで通して、次の記号につなぐ
          const next = bottom + SENDOUT_GAP;
          wires.push({ x1: xs, y1: tapY, x2: xs, y2: next });
          ext(xs, tapY, xs, next);
          y = next;
        }
      };
      putParts('tr');
      stages.forEach((st, si) => {
        const k = si + 1;
        const last = k === stages.length;
        const hadSwitch = sends.some((x) => (x.stage ?? 1) === k);
        const stageSends = sends.filter((x) => (x.stage ?? 1) === k);
        for (const [si2, it] of stageSends.entries()) {
          const breaking = it.symbolId === 'vcb' || it.symbolId === 'vcb-draw' || it.symbolId === 'lbs' || it.symbolId === 'lbs-pf';
          const mine = breaking && k === groundStage;
          if (mine && zctPos === 'bus-primary') putZct();
          const put = stackPut(`${it.id}`, `${it.role}`, it.symbolId, it.label);
          if (mine) breaker = put;
          if (mine && zctPos === 'bus-secondary') putZct();
          // DSのあとにVCBが続く組：DSとVCBの間に付ける部品（元の図面の「DS → VT＋PF → VCB」）
          if (si2 === 0 && stageSends.length > 1 && it.symbolId.startsWith('ds')) putParts(`ds${k}`);
        }
        if (hadSwitch) putParts(`sw${k}`);
        if (last) {
          // 送り出し側のケーブル端末：頂点が下（ケーブル側）を向く、ふつうの向き。ZCTは、端末のすぐ手前（上）
          if (tr.cable) {
            if (k === groundStage && zctPos === 'cable') putZct();
            const hid0 = `${base}cable-head-send${sfx}`;
            sendHeads.push({ from: tr.from, sym: stackPut(hid0, hid0, 'cable-head', tr.links[0]!.name) });
            // ZCT がケーブル端末の下（ケーブルの途中）のとき：端末のすぐ下に置く（そこまでの線は、ケーブルの線）
            if (k === groundStage && zctPos === 'cable-below') putZct({ dashedIn: tr.links.every((l) => l.dashed) });
          }
        } else if (st.cable) {
          // 途中の段のケーブル：下向きの端末と、向かい側の端末（180°回す）を並べる。注記は、向かい側の端末の右に書く。埋設は、2つの端末のあいだを点線にする
          // （名前は、-s1 のように「s」を付ける。-1 や -3 だけだと、最終段の端末・3か所目への端末と、手で直した図面の作り直しで取り違える）
          const hs = `${base}cable-head-send${sfx}-s${k}`;
          if (k === groundStage && zctPos === 'cable') putZct();
          sendHeads.push({ from: tr.from, sym: stackPut(hs, hs, 'cable-head', []) });
          if (k === groundStage && zctPos === 'cable-below') putZct({ dashedIn: st.dashed });
          const hr = `${base}cable-head-site${sfx}-s${k}`;
          stackPut(hr, hr, 'cable-head', st.label, { rotate: 180, dashedIn: st.dashed });
        }
        if (k === groundStage && (zctPos === 'cable' || zctPos === 'cable-below') && (last ? !tr.cable || zctPos === 'cable' : !st.cable)) putZct();
        if (st.cable) putParts(`line${k}`);
      });
      // 外側の線は、内側の線の並びの下を通って、右へ出る。端末のあとを、その分、下へ延ばす（ここから先が、ケーブル）
      if (tr.cable && tr.gn > 1 && tr.gi < tr.gn - 1) {
        // 同じ高さから出る、右の線の数ぶん。また、右にある線（上から出る線）の並びの、いちばん下の端より下を通る
        const rights = trunks.filter((x) => x.cable && x.from === tr.from && x.gi > tr.gi);
        const sameRight = rights.filter((x) => Math.abs(x.sy - tr.sy) < 0.5).length;
        const rightBottom = Math.max(-Infinity, ...rights.map((x) => bottomOf.get(x) ?? -Infinity));
        let extra = Math.max(DROP_STEP * sameRight, rightBottom + DROP_MARGIN - y);
        if (tr.under) {
          // 間のエリア（と、そのすきまに出ている線）の、いちばん下より下まで、縦に長くのばす（そこから右へ、間のエリアの下を通る）
          const xl = xs + 1;
          const xr = gx - 1;
          let low = -Infinity;
          const cap = capOf(rowOf[tr.from]!);
          for (const sym of symbols.slice(0, s0)) {
            const rb = rotatedBox(getSymbol(sym.symbolId).box, sym.rotate);
            if (sym.y + rb.dy >= cap) continue;
            if (sym.x + rb.dx + rb.w > xl && sym.x + rb.dx < xr) {
              low = Math.max(low, sym.y + rb.dy + rb.h);
              if (sym.label.length > 0) low = Math.max(low, labelRect(sym.labelAt, sym.label).y1);
            }
          }
          for (const w of wires.slice(0, w0)) if (!interWires.has(w) && Math.min(w.y1, w.y2) < cap && Math.max(w.x1, w.x2) > xl && Math.min(w.x1, w.x2) < xr) low = Math.max(low, w.y1, w.y2);
          for (const t of texts.slice(0, t0)) {
            if (interTexts.has(t)) continue;
            const r = labelRect({ x: t.x, y: t.y, anchor: t.anchor }, t.lines);
            if (r.y0 >= cap) continue;
            if (r.x1 > xl && r.x0 < xr) low = Math.max(low, r.y1);
          }
          extra = Math.max(extra, low + 24 - y);
        }
        wires.push({ x1: xs, y1: y, x2: xs, y2: y + extra, dashed: tr.links.every((l) => l.dashed) });
        ext(xs, y, xs, y + extra);
        y += extra;
      }
      // 変圧器の真下に置いたとき：ケーブルは、まわりの記号・文字・線の、いちばん下を通って、横へ出る（変圧器の隣の列や、文字と重ならない）
      if (tr.inArea || tr.devArea) {
        const xl = xs + 1;
        const xr = gx - 1;
        let low = y;
        const cap = capOf(rowOf[tr.from]!);
        for (const sym of symbols.slice(0, s0)) {
          const rb = rotatedBox(getSymbol(sym.symbolId).box, sym.rotate);
          if (sym.y + rb.dy >= cap) continue;
          if (sym.x + rb.dx + rb.w > xl && sym.x + rb.dx < xr) {
            low = Math.max(low, sym.y + rb.dy + rb.h);
            if (sym.label.length > 0) {
              const lr = labelRect(sym.labelAt, sym.label);
              if (lr.x1 > xl && lr.x0 < xr) low = Math.max(low, lr.y1);
            }
          }
        }
        for (const w of wires.slice(0, w0)) if (!interWires.has(w) && Math.min(w.y1, w.y2) < cap && Math.max(w.x1, w.x2) > xl && Math.min(w.x1, w.x2) < xr) low = Math.max(low, w.y1, w.y2);
        for (const t of texts.slice(0, t0)) {
          if (interTexts.has(t)) continue;
          const r = labelRect({ x: t.x, y: t.y, anchor: t.anchor }, t.lines);
          if (r.y0 >= cap) continue;
          if (r.x1 > xl && r.x0 < xr) low = Math.max(low, r.y1);
        }
        const extra = Math.max(0, low + 24 - y);
        if (extra > 0) {
          wires.push({ x1: xs, y1: y, x2: xs, y2: y + extra, dashed: tr.cable && tr.links.every((l) => l.dashed) });
          ext(xs, y, xs, y + extra);
          y += extra;
        }
      }
      // 名前だけの継電器（つなぐ先の機器が無い・名前だけ書くと答えたもの）：縦の並びの、いちばん下に、名前を並べて書く
      {
        const loose = relaysOfDest(dest0).filter((r) => r.n === null || !parts.some((g) => g.n === r.n));
        loose.forEach((r, i) => {
          const yy = y + SENDOUT_GAP + i * RELAY_ROW;
          place(r.it, xs + 20, yy, 0, [], { x: xs + 20, y: yy });
        });
      }
      // OCRのTC（トリップコイル）：OCRがVCB・LBSにつくとき。地絡継電器（GR・DGR）のTCがあるときは、同じTCにつなぐ
      const ocrRelays = partRelays.filter((r) => /relay-ocr$/.test(r.it.role));
      const ocrRight = ocrRelays.length > 0 ? Math.max(...ocrRelays.map((r) => r.sym.x + getSymbol(r.sym.symbolId).box.w)) : -Infinity;
      const tcItemAny = allItems.find((i) => i.kind === 'sendout' && i.dest === dest0 && i.role.endsWith('sendout-trip-coil'));
      /** OCRの出力から、TCへ：右へ、TCの列まで、上下へ、TCの上か下の端子へ */
      const wireOcrToTc = (tsym: PlacedSymbol, tcX: number) => {
        const tdef = getSymbol('trip-coil');
        const tb = portOf(tdef, 'b')!;
        const tt = portOf(tdef, 't')!;
        for (const r of ocrRelays) {
          const rr = portOf(getSymbol(r.sym.symbolId), 'r')!;
          const ry = r.sym.y + rr.y;
          wires.push({ x1: r.sym.x + rr.x, y1: ry, x2: tcX, y2: ry });
          const above = ry < tsym.y + tdef.box.h / 2;
          wires.push({ x1: tcX, y1: ry, x2: tcX, y2: above ? tsym.y + tt.y : tsym.y + tb.y });
        }
      };
      if (!gr && breaker && tcItemAny && ocrRelays.length > 0) {
        // 地絡継電器が無く、OCRだけ：TCを、開閉器の高さの、OCRのさらに右に置く
        const bdef = getSymbol(breaker.symbolId);
        const linkY = breaker.y + bdef.box.h / 2;
        const tdef = getSymbol('trip-coil');
        const tl = portOf(tdef, 'l')!;
        const tt = portOf(tdef, 't')!;
        const tcX = ocrRight + 16 + tt.x;
        const tsym: PlacedSymbol = {
          id: `${tcItemAny.id}`, role: `${tcItemAny.role}`, symbolId: 'trip-coil',
          x: tcX - tt.x, y: linkY - tl.y, rotate: 0, label: [],
          labelAt: { x: tcX - tt.x, y: linkY - tl.y, anchor: 'start' },
        };
        keepLabelAbove(breaker, linkY, { x0: tsym.x, y0: tsym.y, x1: tsym.x + tdef.box.w, y1: tsym.y + tdef.box.h });
        symbols.push(tsym);
        ext(tsym.x, tsym.y, tsym.x + tdef.box.w, tsym.y + tdef.box.h);
        wires.push({ x1: breaker.x + dashedStartX(bdef, portOf(bdef, 'in')?.x ?? bdef.box.w / 2, bdef.box.h / 2), y1: linkY, x2: tsym.x + tl.x, y2: linkY, dashed: true });
        wireOcrToTc(tsym, tcX);
      }
      // 送り出しの開閉器に付くDGR：DGRは、ZCTの横。TCは、開閉器の横
      // 送り出しに、遮断できる開閉器が無いとき：継電器を、ZCTの横に置くだけ（TC・TCへの線は描かない）
      if (gr && !gr.coil && zsym) {
        const zdef = getSymbol('zct');
        const zsec = portOf(zdef, 'sec')!;
        const secX = zsym.x + zsec.x;
        const secY = zsym.y + zsec.y;
        const rdef = getSymbol(gr.relay.symbolId);
        const rl = portOf(rdef, 'l')!;
        const rsym: PlacedSymbol = {
          id: `${gr.relay.id}`, role: `${gr.relay.role}`, symbolId: gr.relay.symbolId,
          x: secX + DGR_OFFSET - rl.x, y: secY - rl.y, rotate: 0, label: [],
          labelAt: { x: secX + DGR_OFFSET - rl.x, y: secY - rl.y, anchor: 'start' },
        };
        symbols.push(rsym);
        ext(rsym.x, rsym.y, rsym.x + rdef.box.w, rsym.y + rdef.box.h);
        wires.push({ x1: secX, y1: secY, x2: rsym.x + rl.x, y2: secY });
      }
      if (gr && gr.coil && breaker && zsym) {
        const bdef = getSymbol(breaker.symbolId);
        // 点線は、開閉器の図記号の真ん中から引く
        const linkY = breaker.y + bdef.box.h / 2;
        keepLabelAbove(breaker, linkY);
        const zdef = getSymbol('zct');
        const zsec = portOf(zdef, 'sec')!;
        const secX = zsym.x + zsec.x;
        const secY = zsym.y + zsec.y;
        const rdef = getSymbol(gr.relay.symbolId);
        const rl = portOf(rdef, 'l')!;
        const rtop = portOf(rdef, 'top')!;
        const rr = portOf(rdef, 'r')!;
        const rsym: PlacedSymbol = {
          id: `${gr.relay.id}`, role: `${gr.relay.role}`, symbolId: gr.relay.symbolId,
          x: secX + DGR_OFFSET - rl.x, y: secY - rl.y, rotate: 0, label: [],
          labelAt: { x: secX + DGR_OFFSET - rl.x, y: secY - rl.y, anchor: 'start' },
        };
        symbols.push(rsym);
        ext(rsym.x, rsym.y, rsym.x + rdef.box.w, rsym.y + rdef.box.h);
        wires.push({ x1: secX, y1: secY, x2: rsym.x + rl.x, y2: secY });
        // TC：開閉器の出口の高さに、左の端子を合わせる
        const tdef = getSymbol('trip-coil');
        const tl = portOf(tdef, 'l')!;
        const tb = portOf(tdef, 'b')!;
        const tt = portOf(tdef, 't')!;
        const below = secY > linkY;
        // OCRも同じTCにつなぐときは、DGRも、右の端子から横へ出して、TCの列へつなぐ（TCの列は、OCRのさらに右）
        const side = !below || ocrRelays.length > 0;
        const tcX = Math.max(side ? rsym.x + rr.x + 12 : rsym.x + rtop.x, ocrRight + 16 + tb.x);
        const tsym: PlacedSymbol = {
          id: `${gr.coil!.id}`, role: `${gr.coil!.role}`, symbolId: 'trip-coil',
          x: tcX - (side ? tt.x : tb.x), y: linkY - tl.y, rotate: 0, label: [],
          labelAt: { x: tcX - tb.x, y: linkY - tl.y, anchor: 'start' },
        };
        keepLabelAbove(breaker, linkY, { x0: tsym.x, y0: tsym.y, x1: tsym.x + tdef.box.w, y1: tsym.y + tdef.box.h });
        symbols.push(tsym);
        ext(tsym.x, tsym.y, tsym.x + tdef.box.w, tsym.y + tdef.box.h);
        wires.push({ x1: breaker.x + dashedStartX(bdef, portOf(bdef, 'in')?.x ?? bdef.box.w / 2, bdef.box.h / 2), y1: linkY, x2: tsym.x + tl.x, y2: linkY, dashed: true });
        if (!side) {
          // DGRがTCより下：TCの下の端子から、真下のDGRの上の端子へ
          wires.push({ x1: tcX, y1: tsym.y + tb.y, x2: tcX, y2: rsym.y + rtop.y });
        } else {
          // DGRの右の端子から、右へ、上下へ、TCの端子へ（DGRがTCより上なら、TCの上の端子へ。下なら、TCの下の端子へ）
          wires.push({ x1: rsym.x + rr.x, y1: rsym.y + rr.y, x2: tcX, y2: rsym.y + rr.y });
          wires.push({ x1: tcX, y1: rsym.y + rr.y, x2: tcX, y2: below ? tsym.y + tb.y : tsym.y + tt.y });
        }
        if (ocrRelays.length > 0) wireOcrToTc(tsym, tcX);
      }
      endY = y;
    }
    // 縦の並び（開閉器・端末など）の、いちばん下の端。段の間（通路）の広さを決めるのに使う（下へ下りる線は、数えない）
    {
      let low = sy0;
      for (const sym of symbols.slice(s0)) {
        const rb = rotatedBox(getSymbol(sym.symbolId).box, sym.rotate);
        low = Math.max(low, sym.y + rb.dy + rb.h);
        if (sym.label.length > 0) low = Math.max(low, labelRect(sym.labelAt, sym.label).y1);
      }
      for (const w of wires.slice(w0)) low = Math.max(low, w.y1, w.y2);
      for (const tx of texts.slice(t0)) low = Math.max(low, labelRect({ x: tx.x, y: tx.y, anchor: tx.anchor }, tx.lines).y1);
      stackLow.set(tr, low);
    }

    const wPost = wires.length;
    const tPost = texts.length;
    const seg = (ax: number, ay: number, bx: number, by: number, dashed: boolean) => {
      if (Math.abs(ax - bx) < 0.5 && Math.abs(ay - by) < 0.5) return;
      wires.push({ x1: ax, y1: ay, x2: bx, y2: by, dashed });
      ext(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by));
    };
    const dashedTrunk = tr.links.every((l) => l.dashed);
    if (useStack) {
      // 並びの下の端から、右へ（ケーブル。ケーブルでないときは、ふつうの線）、そこから、いちばん高い横線の高さまで上へ
      seg(tr.devArea ? sx + (tr.links[0]!.stackDx ?? DEV_STACK_OFFSET) : tr.inArea ? sx : stackX(tr), endY, gx, endY, tr.cable && dashedTrunk);
      seg(gx, endY, gx, topY, tr.cable && dashedTrunk);
      // 段をまたぐ線（下の段へ行く線）は、下へ下りる
      if (lowY > endY) seg(gx, endY, gx, lowY, tr.cable && dashedTrunk);
    } else {
      // ふつうの線でつなぐとき（ケーブルでなく、開閉器も無いとき）は、端末も点線も無く、ふつうの線だけ
      seg(sx, sy, gx, sy, false);
      seg(gx, sy, gx, topY, dashedTrunk);
      if (lowY > sy) seg(gx, sy, gx, lowY, dashedTrunk);
    }
    for (const l of tr.links) {
      const m = moved[l.n]!;
      const ex = m.dx; // このエリアの主回路の縦線は x=0
      const ty = tyOf(l);
      // 線ごとの横線と、つなぐ先のエリアへの縦線
      if (farLinks.includes(l)) {
        // 遠い段へ：幹の縦線から、余白まで横へ → 余白を行き先の段の上まで下りる → 行き先の真上まで戻る → 下りる
        const ly = legY(l);
        const mx = marginX(l);
        seg(gx, ly, mx, ly, l.dashed);
        seg(mx, ly, mx, ty, l.dashed);
        seg(mx, ty, ex, ty, l.dashed);
      } else {
        seg(gx, ty, ex, ty, l.dashed);
      }
      seg(ex, ty, ex, eyOf(l.n), l.dashed);
      // ケーブルの文字：幹が1本の線だけで、開閉器も無いときは、横線（分岐の位置の手前）の上。それ以外は、横線の上、つなぐ先の近く
      const lines = l.label;
      if (lines.length === 0) continue;
      const alone = tr.links.length === 1 && !useStack && !lanes.has(l);
      const tx = alone ? gx - 8 : ex - 8;
      const tyText = (alone ? sy - 24 : ty - 6) - (lines.length - 1) * LABEL_LINE;
      const ct: DrawingText = { x: tx, y: tyText, lines, anchor: 'end' };
      texts.push(ct);
      cableTexts.push({ t: ct, ex, ty });
      const r = labelRect({ x: tx, y: tyText, anchor: 'end' }, lines);
      ext(r.x0, r.y0, r.x1, r.y1);
    }
    // 段をまたぐ線の入った幹は、そのあとの線・文字を、「下へ延びる部分」として、覚える
    if (tr.links.some((l) => rowOf[l.n] !== rowOf[tr.from])) {
      for (const w of wires.slice(wPost)) interWires.add(w);
      for (const t of texts.slice(tPost)) interTexts.add(t);
    }
    if (mirrorTrunk) {
      moved[2] = savedDest!;
      const flip = (a: 'start' | 'middle' | 'end'): 'start' | 'middle' | 'end' => (a === 'start' ? 'end' : a === 'end' ? 'start' : a);
      // 作った線・記号・文字の、左右を入れ替える（記号の絵・文字そのものは、反転しない。横向きの端末だけ、向きを逆にする）
      [x0, y0, x1, y1] = savedBounds as [number, number, number, number];
      for (const sym of symbols.slice(s0)) {
        const def = getSymbol(sym.symbolId);
        const rb = rotatedBox(def.box, sym.rotate);
        const rot = (360 - (sym.rotate % 360)) % 360;
        const rb2 = rotatedBox(def.box, rot);
        sym.x = axisK - (sym.x + rb.dx + rb.w) - rb2.dx;
        sym.rotate = rot;
        sym.labelAt = { ...sym.labelAt, x: axisK - sym.labelAt.x, anchor: flip(sym.labelAt.anchor) };
        ext(sym.x + rb2.dx, sym.y + rb2.dy, sym.x + rb2.dx + rb2.w, sym.y + rb2.dy + rb2.h);
        if (sym.label.length > 0) {
          const r = labelRect(sym.labelAt, sym.label);
          ext(r.x0, r.y0, r.x1, r.y1);
        }
      }
      for (const w of wires.slice(w0)) {
        w.x1 = axisK - w.x1;
        w.x2 = axisK - w.x2;
        ext(Math.min(w.x1, w.x2), Math.min(w.y1, w.y2), Math.max(w.x1, w.x2), Math.max(w.y1, w.y2));
      }
      for (const tx of texts.slice(t0)) {
        tx.x = axisK - tx.x;
        tx.anchor = flip(tx.anchor);
        const r = labelRect({ x: tx.x, y: tx.y, anchor: tx.anchor }, tx.lines);
        ext(r.x0, r.y0, r.x1, r.y1);
      }
      // 分岐の位置（A系の母線の右端を、入れ替えた位置）から、実際の母線の左端までを、線でつなぐ（A系の枠が左右対称でないとき、ずれる分）
      const busA = moved[0]!.part.result.taps.bus;
      if (busA) {
        const tapX = axisK - sx;
        const leftEnd = busA.xl + moved[0]!.dx;
        if (tapX < leftEnd - 0.5) {
          wires.push({ x1: leftEnd, y1: sy0, x2: tapX, y2: sy0 });
          ext(tapX, sy0, leftEnd, sy0);
        }
      }
    }
    // この組の並び（記号・文字・線）の、いちばん下の端。あとの、下の組が、この下を通るために使う
    let bottom = sy0;
    for (const sym of symbols.slice(s0)) {
      const rb = rotatedBox(getSymbol(sym.symbolId).box, sym.rotate);
      bottom = Math.max(bottom, sym.y + rb.dy + rb.h);
      if (sym.label.length > 0) bottom = Math.max(bottom, labelRect(sym.labelAt, sym.label).y1);
    }
    for (const w of wires.slice(w0)) bottom = Math.max(bottom, w.y1, w.y2);
    for (const tx of texts.slice(t0)) bottom = Math.max(bottom, labelRect({ x: tx.x, y: tx.y, anchor: tx.anchor }, tx.lines).y1);
    // 段をまたぐ線の、下へ下りる部分は、数えない（縦の並びの下端だけ）
    bottomOf.set(tr, rowCount > 1 ? (stackLow.get(tr) ?? bottom) : bottom);
    wireRanges.push({ from: w0, to: wires.length });
    // 構内の電柱から分ける線（第24弾 項目5）は、架空電線なので、太い線で描く
    if (tr.links.every((l) => l.ohBranch)) for (const w of wires.slice(w0)) w.heavy = true;
  }

  // 検査用：ケーブルの線どうし（幹が違うもの）が、端の点ではなく、途中で交わっている箇所の数
  // 別のエリアへ送り出す開閉器・変成器・継電器（DS・VCB・VT・CT・GRなど）と、送り出し側のケーブル端末（三角の印）は、つなぎ元のキュービクルの中にあるので、つなぎ元の枠に含める
  // （送り出しの線そのものは、枠の外へ出る線なので、含めない）
  const boxed: { sym: PlacedSymbol; from: number }[] = [];
  for (const sym of symbols) {
    const m = /^a(\d+):/.exec(sym.id);
    if (!m || !/sendout-/.test(sym.role)) continue;
    const lk = parts.find((p) => p.n === Number(m[1]) - 1)?.link?.link;
    if (lk) boxed.push({ sym, from: lk.from });
  }
  for (const h of sendHeads) boxed.push({ sym: h.sym, from: h.from });
  for (const { sym, from } of boxed) {
    const pi = parts.findIndex((p) => p.n === from);
    const box = pi >= 0 ? areaBoxes[boxIdxOfPart[pi]!] : undefined;
    if (!box) continue;
    const rb = rotatedBox(getSymbol(sym.symbolId).box, sym.rotate);
    let bx0 = sym.x + rb.dx;
    let by0 = sym.y + rb.dy;
    let bx1 = bx0 + rb.w;
    let by1 = by0 + rb.h;
    if (sym.label.length > 0) {
      const r = labelRect(sym.labelAt, sym.label);
      bx0 = Math.min(bx0, r.x0);
      by0 = Math.min(by0, r.y0);
      bx1 = Math.max(bx1, r.x1);
      by1 = Math.max(by1, r.y1);
    }
    const nx0 = Math.min(box.x, bx0 - FRAME_PAD);
    const ny0 = Math.min(box.y, by0 - FRAME_PAD);
    const nx1 = Math.max(box.x + box.w, bx1 + FRAME_PAD);
    const ny1 = Math.max(box.y + box.h, by1 + FRAME_PAD);
    box.x = nx0;
    box.y = ny0;
    box.w = nx1 - nx0;
    box.h = ny1 - ny0;
  }
  // エリアをつなぐ線が、枠の辺の上を（辺に沿って）通るときは、線と枠を重ねない（丸栄の読み取り：送り出しの開閉器を枠に含めたとき、
  // 枠の右辺が、送り出しの縦の線と、同じ位置に来て、ケーブルの線が、枠の線に隠れていた）。線が枠の辺を横切るのは、そのまま。
  // 枠の中身（記号・文字）に届かなければ、枠を内側へ縮めて、線を枠の外に出す（送り出しの線は、枠の外を通るもの）。届くときは、枠を外へ広げる
  const contentRects = symbols.map((sym) => {
    const rb = rotatedBox(getSymbol(sym.symbolId).box, sym.rotate);
    const r = { x0: sym.x + rb.dx, y0: sym.y + rb.dy, x1: sym.x + rb.dx + rb.w, y1: sym.y + rb.dy + rb.h };
    if (sym.label.length > 0) {
      const l = labelRect(sym.labelAt, sym.label);
      return { x0: Math.min(r.x0, l.x0), y0: Math.min(r.y0, l.y0), x1: Math.max(r.x1, l.x1), y1: Math.max(r.y1, l.y1) };
    }
    return r;
  });
  const inside = (box: AreaBox) => contentRects.filter((r) => r.x0 < box.x + box.w && r.x1 > box.x && r.y0 < box.y + box.h && r.y1 > box.y);
  for (let round = 0; round < 4; round++) {
    let changed = false;
    for (const box of areaBoxes) {
      for (const w of wires) {
        if (w.interlock) continue;
        const vertical = Math.abs(w.x1 - w.x2) < 0.5;
        const horizontal = Math.abs(w.y1 - w.y2) < 0.5;
        if (!vertical && !horizontal) continue;
        const span = vertical
          ? Math.min(Math.max(w.y1, w.y2), box.y + box.h) - Math.max(Math.min(w.y1, w.y2), box.y)
          : Math.min(Math.max(w.x1, w.x2), box.x + box.w) - Math.max(Math.min(w.x1, w.x2), box.x);
        if (span <= 2) continue;
        const rects = inside(box);
        if (vertical && Math.abs(w.x1 - (box.x + box.w)) < EDGE_CLEAR) {
          const right = w.x1 - EDGE_CLEAR;
          if (rects.every((r) => r.x1 <= right - 4)) box.w = right - box.x;
          else box.w = w.x1 + EDGE_CLEAR - box.x;
          changed = true;
        } else if (vertical && Math.abs(w.x1 - box.x) < EDGE_CLEAR) {
          const left = w.x1 + EDGE_CLEAR;
          const nx = rects.every((r) => r.x0 >= left + 4) ? left : w.x1 - EDGE_CLEAR;
          box.w += box.x - nx;
          box.x = nx;
          changed = true;
        } else if (horizontal && Math.abs(w.y1 - (box.y + box.h)) < EDGE_CLEAR) {
          const bottom = w.y1 - EDGE_CLEAR;
          if (rects.every((r) => r.y1 <= bottom - 4)) box.h = bottom - box.y;
          else box.h = w.y1 + EDGE_CLEAR - box.y;
          changed = true;
        } else if (horizontal && Math.abs(w.y1 - box.y) < EDGE_CLEAR) {
          const ny = w.y1 - EDGE_CLEAR;
          box.h += box.y - ny;
          box.y = ny;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  for (const box of areaBoxes) ext(box.x, box.y, box.x + box.w, box.y + box.h);
  let cableCrossings = 0;
  for (let a = 0; a < wireRanges.length; a++) {
    for (let b = a + 1; b < wireRanges.length; b++) {
      for (const p of wires.slice(wireRanges[a]!.from, wireRanges[a]!.to)) {
        for (const q of wires.slice(wireRanges[b]!.from, wireRanges[b]!.to)) {
          const pv = p.x1 === p.x2;
          const qv = q.x1 === q.x2;
          if (pv === qv || (!pv && p.y1 !== p.y2) || (!qv && q.y1 !== q.y2)) continue;
          const v = pv ? p : q;
          const h = pv ? q : p;
          if (v.x1 > Math.min(h.x1, h.x2) + 0.5 && v.x1 < Math.max(h.x1, h.x2) - 0.5 && h.y1 > Math.min(v.y1, v.y2) + 0.5 && h.y1 < Math.max(v.y1, v.y2) - 0.5) cableCrossings++;
        }
      }
    }
  }

  // 段組みの測定：段ごとの、いちばん下（エリア・縦の並びの下端）と、次の段の枠の上端として必要な高さ
  const needTops = [rowTops[0]!];
  for (let r = 1; r < rowCount; r++) {
    let bottom = -Infinity;
    // つなぎ元の真下に収めるエリアだけの段：つなぎ元の下の端から（背の高い、ほかのエリア・右へ出る送り出しの並びは、数えない）
    const onlyParents = mergedParentsOfRow(r);
    for (const m of moved) {
      if (rowOf[m.part.n] === r - 1 && (!onlyParents || onlyParents.includes(m.part.n))) bottom = Math.max(bottom, m.part.result.bounds.y1 + m.dy);
    }
    if (!onlyParents) for (const tr of trunks) if (rowOf[tr.from] === r - 1) bottom = Math.max(bottom, stackLow.get(tr) ?? -Infinity);
    // この段の上の通路（枠の上端より上へはみ出すもの・ケーブルが通る高さ・文字）
    needTops.push(bottom + ROW_MARGIN + bandH(r));
  }
  // インターロック線（2回線受電で、A系・B系の受電VCBのあいだ）
  const interlocks: { a: string; b: string }[] = [];
  if (dualJoin) {
    // インターロックは、必ず VCB が関わる。自動で引くのは、A系・B系の受電VCBのあいだだけ（形Bの切替用LBS・VCBでない主遮断装置には、引かない）
    const isVcb = (id: string) => ['vcb', 'vcb-draw'].includes(symbols.find((s) => s.id === id)?.symbolId ?? '');
    if (!dualB && isVcb('main-breaker') && isVcb('a2:main-breaker')) interlocks.push({ a: 'main-breaker', b: 'a2:main-breaker' });
  }
  // 2回線受電で、電柱上の構成（高圧マンションなど。主遮断装置が無い）のときは、設備は電柱の上にあるので、A系・B系の枠は描かない
  // （1回線受電の電柱上の構成と同じ。第22弾 項目3の続き）
  const drops = new Set<number>(dropBox !== null ? [dropBox] : []);
  if (isDualPair(answers) && String(answers.mainBreakerForm ?? '') === 'pole-top') {
    for (let i = 0; i < Math.min(2, parts.length); i++) if (parts[i]!.n <= 1 && parts[i]!.result.frames.length === 0) drops.add(boxIdxOfPart[i]!);
  }
  for (const i of [...drops].sort((x, y) => y - x)) areaBoxes.splice(i, 1);
  clearTextsOffLines(symbols, wires, frames, texts, cableTexts);
  for (const f of frames) if (f.labelSplit) ext(f.x, f.y - 14 - LABEL_LINE, f.x + f.w, f.y);
  for (const c of cableTexts) {
    const r = labelRect(c.t, c.t.lines);
    ext(r.x0, r.y0, r.x1, r.y1);
  }
  return { drawing: { symbols, wires, frames, areaBoxes, texts, bounds: { x0, y0, x1, y1 }, cableCrossings, ...(interlocks.length > 0 ? { interlocks } : {}) }, measure: { rows: rowCount, order, rowOf, rowTops, needTops } };
}
