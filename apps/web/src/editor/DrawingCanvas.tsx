import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { tr } from '../i18n/index.ts';
import { FONT_FAMILY, shapesToSvg } from '@zumen/symbols';
import { boldStrokeWidth, labelRect, AREA_MIN, ARROW_HEAD_HALF, LINK_STROKE, DOT_RADIUS, LABEL_FONT, LABEL_LINE, OVERLAY_RED, areaLabelAt, areaSvg, arrowFromTail, arrowLabelAt, arrowSvg, arrowTail, clampTextSize, dotSvg, linkPath, linkSvg, crossPointsAttr, groundBounds, groundFromTip, groundLabelAt, groundLabelBounds, groundSvg, groundTip, labelWidth, frameLabelLines } from '@zumen/layout';
import type { Doc, DocItem, DocSymbol, PointAssist } from './doc.ts';
import { HEAVY_WIRE_WIDTH, snap } from '@zumen/layout';
import { insertTarget } from './rewire.ts';
import { assistGroundPoint, frameLabelDx, fanSourcePort, fanTargetPort, assistMove, assistPoint, assistWireEnd, assistWireNew, defOf, drawDefOf, docBounds, INTERLOCK_TEXT, interlockShapes, liveAreaBoxes, groupOf, groupRootOf, itemBounds, itemsInRange, unconnectedFree, BOUNDARY_FREE_ID, moveItem, moveItems, moveWireEnd, resizeInfoOf, setItemRect } from './doc.ts';
import type { Issue } from './inspect.ts';
import { groundOverlapsSymbols, isHorizontalWire, markPoint, normalizeRect } from './layers.ts';
import type { AreaRect, ArrowDir, LinkShape } from '@zumen/layout';
import type { GroundAnchor, ResolvedArea, ResolvedArrow, ResolvedCross, ResolvedDot, ResolvedGround, ResolvedLink } from './layers.ts';

interface Props {
  doc: Doc;
  /** 選んでいる要素（複数のこともある。1つも無ければ空） */
  selectedIds: string[];
  onSelect: (ids: string[]) => void;
  /** ドラッグが終わったときに一度だけ呼ぶ（元に戻すの単位をドラッグ1回にするため）。複数選んでいるときは、まとめて動かす */
  /** noAuto：Alt キーを押しながら離した（線に割って入れない） */
  onMoveEnd: (ids: string[], dx: number, dy: number, noAuto?: boolean) => void;
  /** 選んでいる記号の文字だけを動かし終えたとき（記号は動かさない。第20弾 項目3） */
  onLabelMove?: (id: string, dx: number, dy: number) => void;
  /** 線の端を動かして伸縮したとき */
  onWireEnd: (id: string, end: 1 | 2, dx: number, dy: number) => void;
  /** 線を引き終えたとき */
  onAddWire: (x1: number, y1: number, x2: number, y2: number, opts?: { assist?: boolean; range?: number }) => void;
  /** 'wire' のときは2点をクリックして線を引く。'cross' のときは、開閉器をクリックして、開放の×印を付ける・外す */
  mode: 'select' | 'wire' | 'cross' | 'ground' | 'area' | 'dot' | 'arrow' | 'link' | 'fan';
  /** 'fan'（結線）のときに、記号をクリックしたとき（PASのように中に部品を抱えるものは、かたまりの親のid） */
  onFanPick?: (symbolId: string) => void;
  /** 'fan' で、クリックして選んだ記号（最初が元の記号、2つ目から下の機器。クリックした順） */
  fanPicks?: string[];
  /** レイヤーに置いた渡り線（点と点を結ぶ弧の線） */
  links?: ResolvedLink[];
  /** 'link' のとき、置く前の見本の形 */
  linkShape?: LinkShape;
  /** 'link' のとき、点を順にクリックして、点から点へ渡り線を引いたとき（引いたあと、あとの点から続けて引ける） */
  onLinkAdd?: (fromDot: string, toDot: string) => void;
  /** レイヤーに置いた赤い丸い点と、印加点の矢印 */
  dots?: ResolvedDot[];
  arrows?: ResolvedArrow[];
  /** 'dot' のとき、クリックした場所（Alt キーを押していれば、吸い付かない）。線の途中・接続点の近くなら、点が吸い付く */
  onDotAdd?: (x: number, y: number, free: boolean) => void;
  /** 選んでいる丸い点を、ドラッグして動かし終わったとき（新しい場所。free は、Alt キーで吸い付きを切ったとき） */
  onDotMove?: (dotId: string, x: number, y: number, free: boolean) => void;
  /** 'arrow' のとき、丸い点をクリックしたとき（その点に、印加点の矢印を付ける） */
  onArrowClick?: (dotId: string) => void;
  /** 'arrow' のときに、印加点をクリックして、続けて、矢印の尾の位置（向きと長さ）をクリックしたとき（2回目のクリックで、矢印を付ける。第13弾 項目36） */
  onArrowAdd?: (dotId: string, dir: ArrowDir, len: number) => void;
  /** 選んでいる矢印の、尾の端（丸）をドラッグして動かし終わったとき */
  onArrowTail?: (arrowId: string, tx: number, ty: number) => void;
  /** レイヤーに置いた赤い枠（範囲を囲む四角。充電範囲は斜線つき） */
  areas?: ResolvedArea[];
  /** 'area' のとき、ドラッグで四角を描き終えたとき（左上と大きさ。小さすぎるものは、呼ばない） */
  onAreaDraw?: (rect: AreaRect) => void;
  /** 選んでいる枠を、動かした・大きさを変え終わったとき（新しい左上と大きさ） */
  onAreaChange?: (areaId: string, rect: AreaRect) => void;
  /** レイヤーに置いた赤い接地のマーク */
  grounds?: ResolvedGround[];
  /**
   * 'ground' のとき、2回クリックで接地のマークを置く：1回目＝つなぐ場所（母線の途中・記号の接続点。近くに無ければ置けない）、
   * 2回目＝マークを置く場所（縦の線の先）。置いたとき、つなぐ場所と、マークを置く場所を知らせる
   */
  onGroundAdd?: (anchor: GroundAnchor, tipX: number, tipY: number) => void;
  /** 'ground' で、1回目のクリックが、母線の途中・記号の接続点から遠かったとき */
  onGroundMiss?: () => void;
  /** 選んでいる接地のマークの、先（丸）をドラッグして動かし終わったとき（マークを置く場所） */
  onGroundTip?: (groundId: string, tipX: number, tipY: number) => void;
  /** 選んでいる接地のマークの、根もと（丸）をドラッグして動かし終わったとき（つなぎ直す場所） */
  onGroundAnchor?: (groundId: string, anchor: GroundAnchor) => void;
  /** レイヤーに付けた赤い×印（図面のいちばん上に描く） */
  crosses?: ResolvedCross[];
  /** ×印を付けるモードで、カーソルを乗せたとき、薄く見せる×印の大きさと太さ（いま選んでいる大きさ）。無ければ見せない */
  crossPreview?: { size: number; thickness: number };
  /** 接地のマークを置くとき、薄く見せるマークの大きさの倍率（中＝1、大＝1.5。無ければ1） */
  groundScale?: number;
  /** 'cross' のときに、記号（PAS のような、中に部品を抱えるものは、かたまりの親）をクリックしたとき */
  onCrossClick?: (symbolId: string) => void;
  /** 'cross' のときに、×印そのものをクリックしたとき（その×印を外す） */
  onCrossRemove?: (crossId: string) => void;
  /** 'cross' のときに、母線（横の線）をクリックしたとき（その線の、クリックした位置＝図面のxに、×印を付ける。第13弾 項目31） */
  onCrossWire?: (wireId: string, x: number) => void;
  /** ×印・接地のマークをドラッグして動かし終わったとき（動かした量） */
  onMarkMoveEnd?: (markId: string, dx: number, dy: number) => void;
  /**
   * 元の図面を動かせない状態（レイヤーを選んでいるとき）。元の図面は薄く表示して、選ぶ・動かす・線を引くことはできない。
   * 触れるのは、activeIds に入っているもの（そのレイヤーに置いたもの）だけ
   */
  locked?: boolean;
  /** 見るだけの状態（指で操作する端末で、「編集を開始する」を押す前）。記号に触れても動かない・選べない。なぞって画面を動かすこと、2本指の拡大縮小は、できる */
  viewOnly?: boolean;
  /** 見るだけの状態で、記号・線を、指で（動かさずに）ちょんと触ったとき（第23弾 項目8：編集しようとしているときに、吹き出しで案内する）。画面の座標 */
  onViewOnlyTap?: (clientX: number, clientY: number) => void;
  activeIds?: ReadonlySet<string>;
  /** 線を引くとき、点線で引くか（引いている最中の見本の線も、同じ種類で出す） */
  wireDashed?: boolean;
  /** 引いている途中の線を、太い線（架空電線）で見せる */
  wireHeavy?: boolean;
  zoom: number;
  /** 2本指で拡大縮小したとき（指で操作する端末用） */
  onZoom?: (zoom: number) => void;
  /** 拡大縮小のボタンが、枠の真ん中を中心に拡大縮小するための窓口（描き直すたびに、ここに入る） */
  zoomRef?: React.MutableRefObject<((next: number, at?: { x: number; y: number }) => void) | null>;
  /** 押した記号を、選びに加える（外す）。Shift を押しながらのクリックと同じ（指で操作する端末の「選びに加える」。決3） */
  multiAdd?: boolean;
  /** 図面の中の範囲（図面の座標）が、見えている枠の中に入るよう、画面を動かす窓口（描き直すたびに、ここに入る） */
  revealRef?: React.MutableRefObject<((box: { x0: number; y0: number; x1: number; y1: number }) => void) | null>;
  /** 枠の端・角をつかんで、大きさを変え終わったとき（左上の位置と大きさ） */
  onResizeEnd?: (id: string, rect: { x: number; y: number; w: number; h: number }) => void;
  /** 「結線を整える」で直しきれなかったところ。赤い印で知らせる */
  issues?: Issue[];
  /** 作り直したあと、手で動かした記号が重なっているとき、その記号（と、かかっている記号）の id。赤い点線で囲む */
  overlapIds?: string[];
}

/** 吸い付く範囲の、画面上の大きさ（ピクセル）。拡大・縮小しても、同じ感覚になるよう、図面の長さには直して使う */
const SNAP_PX = 9;

/** 拡大縮小の範囲（Editor の「拡大」「縮小」ボタンと同じ） */
/** 図面の見える範囲の、最低の大きさ（図面の座標）。部品が少ないときに、大きく映りすぎないようにする */
const MIN_VIEW_W = 520;
const MIN_VIEW_H = 680;

export const ZOOM_MIN = 0.4;
export const ZOOM_MAX = 3;

/** 指で操作するときの、つまんだ・なぞった状態 */
interface Pinch {
  startDist: number;
  startZoom: number;
}

/** 動かしている最中の状態。dx・dy は吸い寄せたあとの値 */
interface Drag {
  id: string;
  /** いっしょに動かすもの（複数選んでいるとき）。1つだけのときは [id] */
  ids: string[];
  end?: 1 | 2;
  dx: number;
  dy: number;
  /** 揃った位置に引く目安の線 */
  guideX?: number;
  guideY?: number;
}

/** 端・角をつかんで大きさを変えている最中の状態 */
interface Resize {
  id: string;
  /** つかんだ場所。h＝横（l 左端／r 右端）、v＝縦（t 上端／b 下端） */
  h: 'l' | 'r' | null;
  v: 't' | 'b' | null;
  /** つかむ前の範囲と、いまの範囲 */
  from: { x: number; y: number; w: number; h: number };
  rect: { x: number; y: number; w: number; h: number };
}

/** 図面のキャンバス。記号をクリックで選び、ドラッグで動かせる */
/** 外側で、縦（横）に動かせる、いちばん近い入れ物を探す。なければ、ページ全体 */
function outerScroller(el: HTMLElement, axis: 'x' | 'y'): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const cs = getComputedStyle(p);
    const mode = axis === 'y' ? cs.overflowY : cs.overflowX;
    const room = axis === 'y' ? p.scrollHeight - p.clientHeight : p.scrollWidth - p.clientWidth;
    if ((mode === 'auto' || mode === 'scroll') && room > 1) return p;
  }
  return (document.scrollingElement as HTMLElement) ?? document.documentElement;
}

/** 図面の枠を dx, dy だけ動かし、枠が端で動かせなかった分を、外側の画面に回す */
function scrollWithOuter(sc: HTMLElement, dx: number, dy: number) {
  const l0 = sc.scrollLeft;
  const t0 = sc.scrollTop;
  sc.scrollLeft += dx;
  sc.scrollTop += dy;
  const restX = dx - (sc.scrollLeft - l0);
  const restY = dy - (sc.scrollTop - t0);
  if (Math.abs(restY) >= 0.5) outerScroller(sc, 'y').scrollTop += restY;
  if (Math.abs(restX) >= 0.5) outerScroller(sc, 'x').scrollLeft += restX;
}

export function DrawingCanvas({ zoomRef, revealRef, multiAdd = false, doc, selectedIds, onSelect, onFanPick, fanPicks = [], onMoveEnd, onLabelMove, onWireEnd, onAddWire, onResizeEnd, mode, crosses = [], crossPreview, groundScale = 1, grounds = [], areas = [], dots = [], arrows = [], links = [], linkShape = 'normal', onLinkAdd, onDotAdd, onDotMove, onArrowClick, onArrowAdd, onArrowTail, onAreaDraw, onAreaChange, onGroundAdd, onGroundMiss, onGroundTip, onGroundAnchor, onCrossClick, onCrossRemove, onCrossWire, onMarkMoveEnd, locked = false, viewOnly = false, onViewOnlyTap, activeIds, wireDashed = false, wireHeavy = false, zoom, onZoom, issues = [], overlapIds = [] }: Props) {
  const selectedId = selectedIds.length === 1 ? selectedIds[0]! : null;
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** 文字だけを動かしている最中（第20弾 項目3） */
  const [labelDrag, setLabelDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [resize, setResize] = useState<Resize | null>(null);
  /** 接地のマークを置いている途中：1回目にクリックした、つなぐ場所 */
  const [groundStart, setGroundStart] = useState<{ x: number; y: number; anchor: GroundAnchor } | null>(null);
  /** 接地のマークを置くモードで、1回目のクリックの前に、カーソルの近くで、つなげる場所の候補 */
  const [groundHover, setGroundHover] = useState<{ x: number; y: number; anchor: GroundAnchor } | null>(null);
  /** 赤い枠を、ドラッグで描いている最中（始めの角と、いまの角） */
  const [areaDraw, setAreaDraw] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  /** 選んでいる枠を、ドラッグで動かしている・大きさを変えている最中（つかんだところ・つかんだときの位置・いまの形） */
  const [areaDrag, setAreaDrag] = useState<{ id: string; grip: string; sx: number; sy: number; orig: AreaRect; cur: AreaRect } | null>(null);
  /** 丸い点を置くモードで、カーソルのところに置いたときの場所（吸い付くときは snapped） */
  const [dotHover, setDotHover] = useState<{ x: number; y: number; snapped: boolean } | null>(null);
  /** ×印を付けるモード：カーソルを乗せている開閉器の、×印が付く中心（置いたときの大きさを、薄く見せるため） */
  const [crossHover, setCrossHover] = useState<{ x: number; y: number } | null>(null);
  /** 渡り線を引いている途中：最後にクリックした点 */
  const [linkStart, setLinkStart] = useState<string | null>(null);
  /** 矢印を付けている途中：1回目にクリックした印加点（2回目のクリックまで、カーソルに合わせて、尾の位置の見本を出す） */
  const [arrowStart, setArrowStart] = useState<string | null>(null);
  /** 選んでいる丸い点を、ドラッグしている最中（いまの場所と、動き始めたときの場所） */
  const [dotDrag, setDotDrag] = useState<{ id: string; x: number; y: number; ox: number; oy: number; free: boolean } | null>(null);
  /** 選んでいる矢印の、尾の端をドラッグしている最中 */
  const [tailDrag, setTailDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  /** 選んでいる接地のマークの、根もと（root）か先（tip）の丸をドラッグしている最中 */
  const [handleDrag, setHandleDrag] = useState<{ id: string; which: 'root' | 'tip'; x: number; y: number; anchor?: GroundAnchor } | null>(null);
  /** ×印をドラッグしている最中（動かした量） */
  const [crossDrag, setCrossDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  /** 何も無いところからドラッグして、範囲で選んでいる最中。表示用の枠（図面の座標）と、動いたか・追加選択か */
  const [band, setBand] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const bandRef = useRef<{ x: number; y: number; cx: number; cy: number; additive: boolean; moved: boolean; base: string[] } | null>(null);
  /** 複数選んでいるうちの1つを、動かさずにクリックして離したとき、その1つだけの選択にする */
  const collapseTo = useRef<string | null>(null);
  /** Alt（Mac は option）キーを押しているか（押しながら離すと、線に割って入れない） */
  const altRef = useRef(false);
  /** 線を引いている途中の始点と、いまのカーソル位置 */
  const [wireStart, setWireStart] = useState<{ x: number; y: number } | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  /** 線を引くモードで、いま吸い付いている先（つなぐ先の目印を出すため）。Alt キーを押している間は無し */
  const [hint, setHint] = useState<PointAssist | null>(null);

  /* ---- 指での操作：2本指で拡大縮小・動かす／何も無いところを1本指でなぞって動かす ---- */
  /** いま画面に触れている指（touch のみ） */
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<Pinch | null>(null);
  /** 2本指の操作のあと、残った指は、離すまで何もしない */
  const ignored = useRef(new Set<number>());
  /** 何も無いところを1本指でなぞっている状態。動かしていなければ、離したときに「選択を外す」 */
  const pan = useRef<{ id: number; x: number; y: number; moved: boolean; /** 記号・線の上で触れ始めたか */ onItem?: boolean } | null>(null);
  /** 拡大縮小の前後で、指の位置がずれないよう、動かす前の位置を覚えておく */
  /** 拡大縮小の中心：画面の位置（cx, cy）と、そこにある図面の点の、図面の中での割合（u, v。0〜1）。拡大縮小のあと、その点を、同じ画面の位置に戻す */
  const anchor = useRef<{ cx: number; cy: number; u: number; v: number } | null>(null);

  // 線を引くモードに入った・出たときは、引きかけの線を捨てる（Esc で解除したときも、ここで片づく）
  useLayoutEffect(() => {
    setWireStart(null);
    setCursor(null);
    setHint(null);
    setGroundStart(null);
    setGroundHover(null);
    setHandleDrag(null);
    setAreaDraw(null);
    setAreaDrag(null);
    setDotHover(null);
    setDotDrag(null);
    setTailDrag(null);
    setLinkStart(null);
    setArrowStart(null);
  }, [mode]);

  // 接地のマークを置いている途中・丸をドラッグしている最中の Esc：その操作だけをやめる（モードは、そのまま）
  useEffect(() => {
    if (!groundStart && !arrowStart && !handleDrag && !areaDraw && !areaDrag && !dotDrag && !tailDrag && !linkStart) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.stopPropagation();
      e.preventDefault();
      setGroundStart(null);
      setArrowStart(null);
      setHandleDrag(null);
      setAreaDraw(null);
      setAreaDrag(null);
      setDotDrag(null);
      setTailDrag(null);
      setLinkStart(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [groundStart, arrowStart, handleDrag, areaDraw, areaDrag, dotDrag, tailDrag, linkStart]);

  // 接地のマークを置いている途中（1回目のクリックのあと）に、図面の外（上のボタン・右の欄など）をクリックしたら、その途中をやめる。
  // 図面の中のクリックは、2回目のクリック（マークを置く場所）なので、やめない（図面の中では、Esc キーか、右クリックでやめる）
  // （印加点の矢印を付けている途中も、同じ）
  useEffect(() => {
    if (!groundStart && !arrowStart) return;
    const onDown = (e: PointerEvent) => {
      const svg = svgRef.current;
      if (svg && e.target instanceof Node && !svg.contains(e.target) && e.button === 0) {
        setGroundStart(null);
        setArrowStart(null);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [groundStart, arrowStart]);

  const scroller = () => svgRef.current?.parentElement ?? null;

  useLayoutEffect(() => {
    const a = anchor.current;
    const sc = scroller();
    const sv = svgRef.current;
    if (!a || !sc || !sv) return;
    // 拡大縮小のあとの図面の位置を測り、中心にした点が、もとの画面の位置に戻るよう、スクロールをずらす
    // （余白・左右の中央寄せ・はみ出しがあっても、ずれない。図面の大きさの比だけで決めると、余白のぶん、ずれる）
    const r = sv.getBoundingClientRect();
    // 画面全体の大きさ（設定の130%など）で拡大していると、画面の位置（getBoundingClientRect）の1pxと、スクロールの1pxは、同じ長さでない。
    // その比（枠の見た目の幅 ÷ 枠の中の幅）で割って、スクロールの量に直す（等倍のときは、比が1で、これまでどおり）
    const k = sc.offsetWidth > 0 && sc.getBoundingClientRect().width > 0 ? sc.getBoundingClientRect().width / sc.offsetWidth : 1;
    sc.scrollLeft += (r.left + a.u * r.width - a.cx) / k;
    sc.scrollTop += (r.top + a.v * r.height - a.cy) / k;
    anchor.current = null;
  }, [zoom]);

  /**
   * 拡大縮小を、画面の位置 at を中心に行う（at が無ければ、図面を見ている枠の真ん中）。
   * Ctrl＋ホイール・2本指は、カーソル・指の位置。ボタンは、枠の真ん中。
   */
  const zoomAround = (next: number, at?: { x: number; y: number }) => {
    const sc = scroller();
    const sv = svgRef.current;
    if (!sc || !sv || !latest.current.onZoom) return;
    const rs = sc.getBoundingClientRect();
    const rv = sv.getBoundingClientRect();
    const cx = at?.x ?? rs.left + sc.clientWidth / 2;
    const cy = at?.y ?? rs.top + sc.clientHeight / 2;
    anchor.current = { cx, cy, u: rv.width > 0 ? (cx - rv.left) / rv.width : 0.5, v: rv.height > 0 ? (cy - rv.top) / rv.height : 0.5 };
    latest.current.zoom = next;
    latest.current.onZoom(next);
  };

  if (zoomRef) zoomRef.current = zoomAround;

  /**
   * 図面の座標の範囲 box を、見えている枠の中に入れる（すでに見えていれば、動かさない）。
   * 記号を足したとき、図面のいちばん下に置くので、拡大して見ていると、画面の外に出てしまう（決14）
   */
  const revealBox = (box: { x0: number; y0: number; x1: number; y1: number }) => {
    const sc = scroller();
    const sv = svgRef.current;
    const m = sv?.getScreenCTM();
    if (!sc || !sv || !m) return;
    const l = m.a * box.x0 + m.e;
    const r = m.a * box.x1 + m.e;
    const t = m.d * box.y0 + m.f;
    const b = m.d * box.y1 + m.f;
    // 見えている範囲＝図面の枠と、ブラウザの画面の、重なっているところ
    const rs = sc.getBoundingClientRect();
    const vl = Math.max(rs.left, 0);
    const vr = Math.min(rs.right, window.innerWidth);
    const vt = Math.max(rs.top, 0);
    const vb = Math.min(rs.bottom, window.innerHeight);
    const pad = 40;
    const need = (lo: number, hi: number, vlo: number, vhi: number) =>
      lo < vlo + pad ? lo - (vlo + pad) : hi > vhi - pad ? Math.min(hi - (vhi - pad), lo - (vlo + pad)) : 0;
    const dx = need(l, r, vl, vr);
    const dy = need(t, b, vt, vb);
    if (dx === 0 && dy === 0) return;
    const k = sc.offsetWidth > 0 && rs.width > 0 ? rs.width / sc.offsetWidth : 1;
    scrollWithOuter(sc, dx / k, dy / k);
  };
  if (revealRef) revealRef.current = revealBox;

  /**
   * 指で操作する端末では、つまみ（線の端・枠の角）の見た目はそのままで、指が当たったとみなす範囲だけを広げる（決10）。
   * 画面の上で、半径およそ22px（指の幅の半分ほど）になる大きさを、図面の座標に直す
   */
  const coarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
  const ppu = svgRef.current?.getScreenCTM()?.a ?? 0;
  const hitR = coarse ? Math.max(4, ppu > 0 ? 22 / ppu : 12) : 0;

  const centerOf = () => {
    const pts = [...touches.current.values()];
    return { x: (pts[0]!.x + pts[1]!.x) / 2, y: (pts[0]!.y + pts[1]!.y) / 2 };
  };
  const distOf = () => {
    const pts = [...touches.current.values()];
    return Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
  };

  /**
   * 指の操作は、図面の外側の枠（動かせる領域）全体で受ける。
   * 図面の外に指が置かれても、2本指の操作ができるように。また、記号などの処理より先に受ける（捕まえて止めることがある）
   */
  /** 画面のその位置に、記号・線があるか（見るだけのときの吹き出しのため。第23弾 項目8）。少しの余白（6）をとる */
  const hitItem = (e: { clientX: number; clientY: number }): boolean => {
    if (!svgRef.current) return false;
    const q = toDrawing(e);
    const pad = 6;
    return doc.items.some((it) => {
      if (it.kind === 'frame' || it.kind === 'text') return false;
      const b = itemBounds(it);
      return q.x >= b.x0 - pad && q.x <= b.x1 + pad && q.y >= b.y0 - pad && q.y <= b.y1 + pad;
    });
  };
  const latest = useRef({ zoom, mode, onSelect, onZoom, viewOnly, multiAdd, onViewOnlyTap, hitItem });
  latest.current = { zoom, mode, onSelect, onZoom, viewOnly, multiAdd, onViewOnlyTap, hitItem };

  useLayoutEffect(() => {
    const sc = svgRef.current?.parentElement;
    if (!sc) return;
    const stop = (e: Event) => e.stopPropagation();

    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const n = touches.current.size;
      if (n === 2) {
        // 2本目の指：動かしかけていた記号は、そのまま元に戻す（確定しない）
        setDrag(null);
        start.current = null;
        pan.current = null;
        setWireStart(null);
        setCursor(null);
        pinch.current = { startDist: Math.max(1, distOf()), startZoom: latest.current.zoom };
        stop(e);
      } else if (n > 2 || ignored.current.has(e.pointerId)) {
        stop(e);
      } else if (latest.current.viewOnly || (latest.current.mode === 'select' && !(e.target as Element).closest?.('g.item, .grip, .grip-edge'))) {
        // 1本指で、記号でないところ：なぞれば画面が動く。ちょんと触れただけなら、離したときに選択を外す
        // 見るだけのときは、記号に触れない作り（pointer-events: none）なので、触った場所に、記号・線があるかを、位置で調べる
        pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, onItem: latest.current.viewOnly ? latest.current.hitItem(e) : !!(e.target as Element).closest?.('g.item') };
      }
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      const prev = touches.current.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      touches.current.set(e.pointerId, cur);
      if (pinch.current && touches.current.size === 2) {
        stop(e);
        // 2本指：指の間隔で拡大縮小し、指の中心が動いた分だけ、画面を動かす
        const c = centerOf();
        const next = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, pinch.current.startZoom * (distOf() / pinch.current.startDist)));
        sc.scrollLeft -= (cur.x - prev.x) / 2;
        sc.scrollTop -= (cur.y - prev.y) / 2;
        const z = latest.current.zoom;
        if (latest.current.onZoom && Math.abs(next - z) > 0.01) zoomAround(next, { x: c.x, y: c.y });
        return;
      }
      if (ignored.current.has(e.pointerId) || touches.current.size > 1) {
        stop(e);
        return;
      }
      const p = pan.current;
      if (p && p.id === e.pointerId) {
        if (!p.moved && Math.hypot(cur.x - p.x, cur.y - p.y) > 6) p.moved = true;
        if (p.moved) {
          // 図面の枠で動かせる分は枠を動かし、動かせない分（スマホで、枠より外の下側が見切れているときなど）は、外側の画面を動かす
          scrollWithOuter(sc, prev.x - cur.x, prev.y - cur.y);
        }
      }
    };

    const up = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      const wasPinching = pinch.current !== null;
      touches.current.delete(e.pointerId);
      const p = pan.current;
      if (p && p.id === e.pointerId) {
        pan.current = null;
        // 「選びに加える」のあいだは、何も無いところに触れても、選びを外さない（選んだものが、うっかり消えないように）
        if (!p.moved && !latest.current.viewOnly && !latest.current.multiAdd && latest.current.mode === 'select') latest.current.onSelect([]);
        // 見るだけのときに、記号・線を、なぞらず・拡大縮小せずに触った（スクロール・拡大縮小のときは、知らせない）
        if (!p.moved && !wasPinching && p.onItem && latest.current.viewOnly) latest.current.onViewOnlyTap?.(e.clientX, e.clientY);
      }
      if (ignored.current.delete(e.pointerId)) stop(e);
      if (wasPinching) {
        stop(e);
        if (touches.current.size < 2) {
          pinch.current = null;
          for (const id of touches.current.keys()) ignored.current.add(id);
        }
      }
    };

    /**
     * Ctrl（Macでは、トラックパッドの2本指の広げ・縮めも同じ扱い）＋ホイール：
     * ブラウザ全体ではなく、図面だけを拡大縮小する。マウスのある位置を動かさずに拡大縮小する。
     * Ctrl を押していないホイールは、これまでどおり（画面を動かす）。
     */
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || !latest.current.onZoom) return;
      e.preventDefault();
      // 行単位・ページ単位で届く環境（Firefoxなど）は、ピクセルに直す
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
      const dy = Math.max(-120, Math.min(120, e.deltaY * unit));
      const z = latest.current.zoom;
      const next = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z * Math.exp(-dy * 0.002)));
      if (Math.abs(next - z) < 0.005) return;
      zoomAround(next, { x: e.clientX, y: e.clientY });
    };

    sc.addEventListener('pointerdown', down, true);
    sc.addEventListener('pointermove', move, true);
    sc.addEventListener('pointerup', up, true);
    sc.addEventListener('pointercancel', up, true);
    sc.addEventListener('wheel', wheel, { passive: false });
    return () => {
      sc.removeEventListener('wheel', wheel);
      sc.removeEventListener('pointerdown', down, true);
      sc.removeEventListener('pointermove', move, true);
      sc.removeEventListener('pointerup', up, true);
      sc.removeEventListener('pointercancel', up, true);
    };
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { altRef.current = e.altKey; };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
    };
  }, []);

  // 1つの記号を動かしていて、いま離すと、割って入る線（色で光らせる）。Alt を押している間は、無し
  const insertWire = drag && !drag.end && drag.ids.length === 1 && !altRef.current ? insertTarget(doc, drag.id, drag.dx, drag.dy) : null;
  const insertWireItem = insertWire ? doc.items.find((i) => i.id === insertWire.wire) : undefined;

  // 表示用の図面。動かしている最中も、結線をつないだまま見せる
  const view = resize
    ? setItemRect(doc, resize.id, resize.rect)
    : !drag
    ? doc
    : drag.end
      ? moveWireEnd(doc, drag.id, drag.end, drag.dx, drag.dy)
      : drag.ids.length > 1
        ? moveItems(doc, drag.ids, drag.dx, drag.dy)
        : moveItem(doc, drag.id, drag.dx, drag.dy);

  // 見える範囲は動かす前の図面から決める。動かすたびに画面が揺れないように
  const b = docBounds(doc);
  const pad = 40;
  // 部品が少ないとき（1〜3点など）に、拡大されすぎないよう、見える範囲に最低限の広さを持たせる。
  // 横は中央、縦は上に寄せる（図面は上から下へ描いていくので、下側に、次の記号を置く余白を残す）
  const rawW = b.x1 - b.x0 + pad * 2;
  const rawH = b.y1 - b.y0 + pad * 2;
  const vbW = Math.max(rawW, MIN_VIEW_W);
  const vbH = Math.max(rawH, MIN_VIEW_H);
  const vb = { x: b.x0 - pad - (vbW - rawW) / 2, y: b.y0 - pad, w: vbW, h: vbH };

  /** 吸い付く範囲（図面の長さ）。画面で SNAP_PX ピクセルになるよう、拡大率に合わせる */
  const snapRange = () => {
    const m = svgRef.current?.getScreenCTM();
    const scale = m && m.a > 0 ? m.a : 1;
    return Math.max(3, Math.min(40, SNAP_PX / scale));
  };

  /** 画面の座標を図面の座標に直す */
  const toDrawing = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const r = svg.getBoundingClientRect();
    return {
      x: vb.x + ((e.clientX - r.left) / r.width) * vb.w,
      y: vb.y + ((e.clientY - r.top) / r.height) * vb.h,
    };
  };

  /** 薄く表示していて、触れないもの（レイヤーを選んでいるときの、元の図面） */
  const inert = (id: string) => locked && !activeIds?.has(id);

  const onPointerDown = (e: React.PointerEvent, it: DocItem) => {
    // ×印を付けるモード：記号をクリックすると、×印を付ける・外す（薄く表示している元の図面の記号も、押せる）
    if (mode === 'cross') {
      if (it.kind === 'symbol') {
        e.stopPropagation();
        onCrossClick?.(groupRootOf(doc, it.id));
      } else if (it.kind === 'wire' && isHorizontalWire(it)) {
        // 母線（横の線）の途中：クリックした位置に、×印を付ける
        e.stopPropagation();
        onCrossWire?.(it.id, toDrawing(e).x);
      }
      return;
    }
    // 結線のモード：記号をクリックして、元の記号・下の機器を選ぶ（それ以外は、何もしない）
    if (mode === 'fan') {
      if (it.kind === 'symbol' && !inert(it.id)) {
        e.stopPropagation();
        onFanPick?.(groupRootOf(doc, it.id));
      }
      return;
    }
    // 接地のマークを置くモード・枠を描くモード：どこをクリックしても（記号の上でも）、図面の台紙のクリックとして扱う
    if (mode === 'ground' || mode === 'area') return;
    if (mode === 'wire' || inert(it.id)) return;
    e.stopPropagation();

    // PASのように中に部品を抱えている記号は、かたまりごと選ぶ。
    // すでにそのかたまりだけを選んでいるときだけ、もう一度押すと中の部品を選べる
    const root = groupRootOf(doc, it.id);
    const insideSelected = selectedId !== null && groupOf(doc, root).includes(selectedId);
    const pick = insideSelected ? it.id : root;

    // Shift・Ctrl・Command のどれかを押しながらクリック：選んでいなければ、選びに加える。すでに選んでいれば、選びから外す
    if (e.shiftKey || e.ctrlKey || e.metaKey || multiAdd) {
      const has = selectedIds.includes(pick) || selectedIds.includes(root);
      onSelect(has ? selectedIds.filter((s) => s !== pick && s !== root) : [...selectedIds, pick]);
      return;
    }

    // 複数選んでいるうちの1つを押したときは、選びはそのまま、まとめて動かす（動かさずに離したら、その1つだけの選びにする）
    const keepMulti = selectedIds.length > 1 && (selectedIds.includes(pick) || selectedIds.includes(root));
    collapseTo.current = keepMulti ? (selectedIds.includes(pick) ? pick : root) : null;
    if (!keepMulti) onSelect([pick]);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    start.current = toDrawing(e);
    setDrag({ id: keepMulti ? (selectedIds.includes(pick) ? pick : root) : pick, ids: keepMulti ? selectedIds : [pick], dx: 0, dy: 0 });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    altRef.current = e.altKey;
    // 文字だけを動かしている最中
    if (labelDrag && start.current) {
      const q = toDrawing(e);
      setLabelDrag({ id: labelDrag.id, dx: Math.round(q.x - start.current.x), dy: Math.round(q.y - start.current.y) });
      return;
    }
    // 範囲で選んでいる最中：少し動いたら、枠を出す
    const bd = bandRef.current;
    if (bd) {
      if (!bd.moved && Math.hypot(e.clientX - bd.cx, e.clientY - bd.cy) > 4) bd.moved = true;
      if (bd.moved) {
        const q = toDrawing(e);
        setBand({ x0: Math.min(bd.x, q.x), y0: Math.min(bd.y, q.y), x1: Math.max(bd.x, q.x), y1: Math.max(bd.y, q.y) });
      }
      return;
    }
    if (areaDraw) {
      const p = toDrawing(e);
      setAreaDraw({ ...areaDraw, x1: p.x, y1: p.y });
      return;
    }
    if (areaDrag) {
      const p = toDrawing(e);
      const dx = p.x - areaDrag.sx;
      const dy = p.y - areaDrag.sy;
      const o = areaDrag.orig;
      const sn = (v: number) => Math.round(v / 2) * 2;
      let { x, y, w, h } = o;
      const g = areaDrag.grip;
      if (g === 'move') {
        x = sn(o.x + dx);
        y = sn(o.y + dy);
      } else {
        // つかんだ辺・角だけが動く。反対側は動かさない。小さくしすぎないようにする
        if (g.includes('l')) {
          x = Math.min(sn(o.x + dx), o.x + o.w - AREA_MIN);
          w = o.x + o.w - x;
        }
        if (g.includes('r')) w = Math.max(AREA_MIN, sn(o.w + dx));
        if (g.includes('t')) {
          y = Math.min(sn(o.y + dy), o.y + o.h - AREA_MIN);
          h = o.y + o.h - y;
        }
        if (g.includes('b')) h = Math.max(AREA_MIN, sn(o.h + dy));
      }
      setAreaDrag({ ...areaDrag, cur: { x, y, w, h } });
      return;
    }
    if (dotDrag) {
      const p = toDrawing(e);
      const a = e.altKey ? null : assistGroundPoint(doc, p.x, p.y, snapRange());
      setDotDrag({ ...dotDrag, x: a ? a.x : snap(p.x), y: a ? a.y : snap(p.y), free: e.altKey });
      return;
    }
    if (tailDrag) {
      const p = toDrawing(e);
      setTailDrag({ ...tailDrag, x: p.x, y: p.y });
      return;
    }
    if (mode === 'link' || (mode === 'arrow' && arrowStart)) {
      setCursor(toDrawing(e));
      return;
    }
    if (mode === 'dot') {
      const p = toDrawing(e);
      const a = e.altKey ? null : assistGroundPoint(doc, p.x, p.y, snapRange());
      setDotHover(a ? { x: a.x, y: a.y, snapped: true } : { x: snap(p.x), y: snap(p.y), snapped: false });
      return;
    }
    if (handleDrag) {
      const p = toDrawing(e);
      if (handleDrag.which === 'root') {
        const a = e.altKey ? null : assistGroundPoint(doc, p.x, p.y, snapRange());
        setHandleDrag({ ...handleDrag, x: a ? a.x : p.x, y: a ? a.y : p.y, anchor: a?.anchor });
      } else setHandleDrag({ ...handleDrag, x: p.x, y: p.y });
      return;
    }
    if (mode === 'ground') {
      const p = toDrawing(e);
      setCursor(p);
      if (!groundStart) setGroundHover(e.altKey ? null : assistGroundPoint(doc, p.x, p.y, snapRange()));
      return;
    }
    if (crossDrag && start.current) {
      const p = toDrawing(e);
      setCrossDrag({ id: crossDrag.id, dx: snap(p.x - start.current.x), dy: snap(p.y - start.current.y) });
      return;
    }
    if (mode === 'wire') {
      const p = toDrawing(e);
      if (wireStart) setCursor(p);
      // Alt（Mac は option）キーを押している間は、吸い付けない（わざとずらしたり、突き抜けたりしたいとき）
      setHint(e.altKey ? null : wireStart ? assistWireNew(doc, wireStart.x, wireStart.y, p.x, p.y, undefined, snapRange()) : assistPoint(doc, p.x, p.y, undefined, snapRange()));
    }
    if (resize && start.current) {
      const p = toDrawing(e);
      const item = doc.items.find((i) => i.id === resize.id);
      const info = item ? resizeInfoOf(item) : null;
      if (!info) return;
      const dx = p.x - start.current.x;
      const dy = p.y - start.current.y;
      const f = resize.from;
      let { x, y, w, h } = f;
      // つかんだ端だけが動く。反対側の端は動かさない。大きさは、変えられる範囲に収めて、刻みに合わせる
      if (resize.h && info.w2) {
        const r = info.w2;
        const raw = resize.h === 'r' ? f.w + dx : f.w - dx;
        w = Math.max(r.min, Math.min(r.max, Math.round(raw / r.step) * r.step));
        if (resize.h === 'l') x = f.x + f.w - w;
      }
      if (resize.v && info.h2) {
        const r = info.h2;
        const raw = resize.v === 'b' ? f.h + dy : f.h - dy;
        h = Math.max(r.min, Math.min(r.max, Math.round(raw / r.step) * r.step));
        if (resize.v === 't') y = f.y + f.h - h;
      }
      setResize({ ...resize, rect: { x, y, w, h } });
      return;
    }
    if (!drag || !start.current) return;
    const p = toDrawing(e);
    const rawDx = p.x - start.current.x;
    const rawDy = p.y - start.current.y;
    // 複数をまとめて動かすときは、格子に合わせるだけ（ほかの記号への吸い付きは、1つを動かすときだけ）
    if (!drag.end && drag.ids.length > 1) {
      setDrag({ ...drag, dx: snap(rawDx), dy: snap(rawDy), guideX: undefined, guideY: undefined });
      return;
    }
    const a = drag.end
      ? assistWireEnd(doc, drag.id, drag.end, rawDx, rawDy, snapRange())
      : assistMove(doc, drag.id, rawDx, rawDy, snapRange());
    setDrag({ id: drag.id, ids: drag.ids, end: drag.end, dx: a.dx, dy: a.dy, guideX: a.guideX, guideY: a.guideY });
  };

  const onPointerUp = () => {
    // 文字だけを動かし終えた：動かした分を、文字の位置にする（記号は動かさない）
    if (labelDrag) {
      const { id, dx, dy } = labelDrag;
      setLabelDrag(null);
      start.current = null;
      if (dx !== 0 || dy !== 0) onLabelMove?.(id, dx, dy);
      return;
    }
    // 範囲で選び終わった：囲んだ範囲にまるごと入っている要素を選ぶ（追加のときは、いまの選びに加える）。動かしていなければ、選びを外す
    const bd = bandRef.current;
    if (bd) {
      bandRef.current = null;
      const rect = band;
      setBand(null);
      if (bd.moved && rect) {
        const found = itemsInRange(doc, rect).filter((id) => !inert(id));
        onSelect(bd.additive ? [...new Set([...bd.base, ...found])] : found);
      } else if (!bd.additive) {
        onSelect([]);
      }
      return;
    }
    if (areaDraw) {
      const r = normalizeRect(areaDraw.x0, areaDraw.y0, areaDraw.x1, areaDraw.y1);
      setAreaDraw(null);
      if (r.w >= AREA_MIN && r.h >= AREA_MIN) onAreaDraw?.(r);
      return;
    }
    if (areaDrag) {
      const { id, orig, cur } = areaDrag;
      setAreaDrag(null);
      if (cur.x !== orig.x || cur.y !== orig.y || cur.w !== orig.w || cur.h !== orig.h) onAreaChange?.(id, cur);
      return;
    }
    if (dotDrag) {
      const { id, x, y, ox, oy, free } = dotDrag;
      setDotDrag(null);
      if (Math.abs(x - ox) > 0.01 || Math.abs(y - oy) > 0.01) onDotMove?.(id, x, y, free);
      return;
    }
    if (tailDrag) {
      const { id, x, y } = tailDrag;
      setTailDrag(null);
      onArrowTail?.(id, x, y);
      return;
    }
    if (handleDrag) {
      const hd = handleDrag;
      setHandleDrag(null);
      if (hd.which === 'tip') onGroundTip?.(hd.id, hd.x, hd.y);
      else if (hd.anchor) onGroundAnchor?.(hd.id, hd.anchor);
      return;
    }
    if (crossDrag) {
      const { id, dx, dy } = crossDrag;
      setCrossDrag(null);
      start.current = null;
      if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) onMarkMoveEnd?.(id, dx, dy);
      return;
    }
    if (resize) {
      const { from, rect, id } = resize;
      setResize(null);
      start.current = null;
      if (from.x !== rect.x || from.y !== rect.y || from.w !== rect.w || from.h !== rect.h) onResizeEnd?.(id, rect);
      return;
    }
    if (drag && (Math.abs(drag.dx) > 0.01 || Math.abs(drag.dy) > 0.01)) {
      if (drag.end) onWireEnd(drag.id, drag.end, drag.dx, drag.dy);
      else onMoveEnd(drag.ids, drag.dx, drag.dy, altRef.current);
    } else if (drag && collapseTo.current) {
      onSelect([collapseTo.current]);
    }
    collapseTo.current = null;
    setDrag(null);
    start.current = null;
  };

  /** 印加点の矢印の、2回目のクリック：クリックした場所を尾の位置として、向き（8方向）と長さを決めて、矢印を付ける */
  const confirmArrow = (e: React.PointerEvent) => {
    const d = dots.find((x) => x.id === arrowStart);
    setArrowStart(null);
    setCursor(null);
    if (!d) return;
    const q = toDrawing(e);
    const { dir, len } = arrowFromTail(q.x - d.x, q.y - d.y);
    onArrowAdd?.(d.id, dir, len);
  };

  /** 線を引くモードのとき、1回目のクリックで始点、2回目で線を確定する */
  const onCanvasDown = (e: React.PointerEvent) => {
    if (viewOnly) return;
    if (mode === 'cross' || mode === 'fan') return;
    // 印加点の矢印：1回目は印加点のクリック（点のほうで受ける）。そのあと、図面のどこかをクリックすると、そこが尾の位置（2回目）
    if (mode === 'arrow') {
      if (e.button === 0 && arrowStart !== null) confirmArrow(e);
      return;
    }
    // 渡り線：点のほかをクリックすると、引きかけの線をやめる（点のクリックは、点のほうで受ける）
    if (mode === 'link') {
      setLinkStart(null);
      return;
    }
    if (mode === 'dot') {
      const q = toDrawing(e);
      onDotAdd?.(q.x, q.y, e.altKey);
      return;
    }
    if (mode === 'area') {
      // ドラッグで四角を描き始める
      const q = toDrawing(e);
      svgRef.current?.setPointerCapture?.(e.pointerId);
      setAreaDraw({ x0: q.x, y0: q.y, x1: q.x, y1: q.y });
      return;
    }
    if (mode === 'ground') {
      // 左クリックだけ（右クリックは、置いている途中のやめる操作。下の onContextMenu）
      if (e.button !== 0) return;
      const q = toDrawing(e);
      if (!groundStart) {
        // 1回目：つなぐ場所（母線の途中・記号の接続点）。近くに無ければ、何もしない
        const a = e.altKey ? null : assistGroundPoint(doc, q.x, q.y, snapRange());
        if (a) {
          setGroundStart(a);
          setCursor(q);
        } else onGroundMiss?.();
      } else {
        // 2回目：マークを置く場所（縦の線の先）
        onGroundAdd?.(groundStart.anchor, q.x, q.y);
        setGroundStart(null);
        setGroundHover(null);
      }
      return;
    }
    // レイヤーを選んでいて、置いたものが無いときは、触れるものが無いので、何もしない
    if (locked && !(activeIds && activeIds.size > 0)) return;
    if (mode !== 'wire') {
      // 指のときは、なぞれば画面が動くので、「選択を外す」のは、離したときに上の処理で行う。
      // マウス・ペンは、何も無いところからドラッグすると、範囲で選べる（離したとき、動かしていなければ、選びを外す）
      if (e.pointerType !== 'touch') {
        const q = toDrawing(e);
        const additive = e.shiftKey || e.ctrlKey || e.metaKey;
        svgRef.current?.setPointerCapture?.(e.pointerId);
        bandRef.current = { x: q.x, y: q.y, cx: e.clientX, cy: e.clientY, additive, moved: false, base: additive ? selectedIds : [] };
      }
      return;
    }
    const p = toDrawing(e);
    const free = e.altKey;
    if (!wireStart) {
      // 始点も吸い付ける（接続点・線の端・線の上）
      const a = free ? { x: snap(p.x), y: snap(p.y) } : assistPoint(doc, p.x, p.y, undefined, snapRange());
      setWireStart({ x: a.x, y: a.y });
      setCursor(p);
      setHint(null);
    } else {
      onAddWire(wireStart.x, wireStart.y, p.x, p.y, { assist: !free, range: snapRange() });
      setWireStart(null);
      setCursor(null);
      setHint(null);
    }
  };

  const selectedWire = view.items.find((i) => i.id === selectedId && i.kind === 'wire');

  return (
    <svg
      ref={svgRef}
      className={`canvas${locked ? ' locked' : ''}${viewOnly ? ' view-only' : ''}${mode === 'cross' ? ' cross-mode' : ''}${mode === 'ground' ? ' ground-mode' : ''}${mode === 'area' ? ' area-mode' : ''}${mode === 'dot' ? ' dot-mode' : ''}${mode === 'arrow' ? ' arrow-mode' : ''}${mode === 'link' ? ' link-mode' : ''}${mode === 'fan' ? ' fan-mode' : ''}`}
      viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
      style={{ height: `${zoom * 100}%` }}
      onPointerDown={onCanvasDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // 接地のマークを置くモードで、カーソルが図面の外に出たら、つなげる場所の丸と、置いたときの見本を、いったん消す
      onPointerLeave={() => {
        setDotHover(null);
        setCrossHover(null);
        if (mode === 'link' || mode === 'arrow') setCursor(null);
        if (mode !== 'ground') return;
        setGroundHover(null);
        setCursor(null);
      }}
      // Mac の Control＋クリックは、ふつう、右クリックのメニューが出る。追加選択に使うので、出さない
      onContextMenu={(e) => {
        if (e.ctrlKey && mode === 'select') e.preventDefault();
        // 接地のマークを置いている途中の右クリック：その途中をやめる（右クリックのメニューは出さない）
        if ((mode === 'ground' && groundStart) || (mode === 'arrow' && arrowStart)) {
          e.preventDefault();
          setGroundStart(null);
          setArrowStart(null);
          setCursor(null);
        }
      }}
      role="application"
      aria-label={tr('editor.canvasLabel')}
    >
      <g stroke="#000" fill="none" strokeLinecap="round" strokeLinejoin="round" color="#000">
        {/* エリアの外枠（見るだけ。つかめない）。いちばん下に描く */}
        {doc.areaFrame !== 'off' &&
          liveAreaBoxes(view).map((a, i) => (
            <rect
              key={`areabox${i}`}
              className="area-box"
              x={a.x}
              y={a.y}
              width={a.w}
              height={a.h}
              pointerEvents="none"
              {...(doc.areaFrame === 'gray' ? { stroke: '#9a9a9a', strokeWidth: 1.2 } : { strokeWidth: 1.4, strokeDasharray: '26 7 4 7' })}
            />
          ))}
        {view.items.map((it) => {
          const selected = selectedIds.includes(it.id);
          const common = {
            key: it.id,
            onPointerDown: (e: React.PointerEvent) => onPointerDown(e, it),
            // ×印を付けるモード：付けられる開閉器にカーソルを乗せたら、置いたときの×印の大きさを、薄く見せる（まだ付いていないときだけ）
            ...(mode === 'cross' && it.kind === 'wire' && isHorizontalWire(it)
              ? {
                  // 母線（横の線）にカーソルを乗せたら、その位置に付けたときの×印を、薄く見せる
                  onPointerMove: (e: React.PointerEvent) => {
                    const x = Math.max(Math.min(it.x1, it.x2), Math.min(Math.max(it.x1, it.x2), snap(toDrawing(e).x)));
                    setCrossHover({ x, y: it.y1 });
                  },
                  onPointerLeave: () => setCrossHover(null),
                }
              : {}),
            ...(mode === 'cross' && it.kind === 'symbol'
              ? {
                  onPointerEnter: () => {
                    const rootId = groupRootOf(doc, it.id);
                    const root = doc.items.find((x) => x.id === rootId);
                    const at = root && root.kind === 'symbol' ? markPoint(root) : null;
                    setCrossHover(at && !crosses.some((c) => c.symbolId === rootId) ? at : null);
                  },
                  onPointerLeave: () => setCrossHover(null),
                }
              : {}),
            className: `item${selected ? ' selected' : ''}${inert(it.id) ? ' inert' : ''}${mode === 'cross' && it.kind === 'symbol' && defOf(it).markCenter ? ' eligible' : ''}`,
          };

          if (it.kind === 'wire') {
            return (
              <g {...common}>
                <line x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} strokeWidth={it.heavy === true ? HEAVY_WIRE_WIDTH : 1} strokeDasharray={it.dashed ? '5 4' : undefined} />
                <line x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} strokeWidth={8} stroke="transparent" />
              </g>
            );
          }

          if (it.kind === 'frame') {
            return (
              <g {...common}>
                {/* エリアの枠線と同じ位置のとき（bare）は、コの字の線は描かず、名前の文字だけ（つかむための見えない線は残す）。ただし、エリアの枠線を「表示しない」にしたときは、外箱の線が無くなるので、コの字を描く */}
                {(!it.bare || doc.areaFrame === 'off') && (
                  <path
                    d={`M ${it.x} ${it.y} L ${it.x + it.w} ${it.y} M ${it.x} ${it.y} L ${it.x} ${it.y + 26} M ${it.x + it.w} ${it.y} L ${it.x + it.w} ${it.y + 26}`}
                    strokeWidth={1}
                  />
                )}
                {/* 細い線でもつかめるように、見えない太い線を重ねる */}
                <path
                  d={`M ${it.x} ${it.y} L ${it.x + it.w} ${it.y} M ${it.x} ${it.y} L ${it.x} ${it.y + 26} M ${it.x + it.w} ${it.y} L ${it.x + it.w} ${it.y + 26}`}
                  strokeWidth={18}
                  stroke="transparent"
                />
                {it.label && (
                  <text x={it.x + frameLabelDx(it)} y={it.y - 6 - (frameLabelLines(it.label, it.labelSplit).length - 1) * LABEL_LINE} fontSize={LABEL_FONT} fontFamily={FONT_FAMILY} fill="currentColor" stroke="none">
                    {frameLabelLines(it.label, it.labelSplit).map((l, i) => (
                      <tspan key={i} x={it.x + frameLabelDx(it)} dy={i === 0 ? 0 : LABEL_LINE}>
                        {l}
                      </tspan>
                    ))}
                  </text>
                )}
              </g>
            );
          }

          if (it.kind === 'text') {
            // 大きさは、縦横の比を変えず、文字と行の間隔を同じ倍率で変える。赤い文字は、レイヤーに置いたもの
            const k = clampTextSize(it.size);
            return (
              <g {...common}>
                <text
                  x={it.x}
                  y={it.y}
                  fontSize={LABEL_FONT * k}
                  fontWeight={it.bold ? 700 : undefined}
                  textAnchor={it.anchor}
                  fontFamily={FONT_FAMILY}
                  fill={it.red ? OVERLAY_RED : 'currentColor'}
                  stroke={it.bold ? (it.red ? OVERLAY_RED : 'currentColor') : 'none'} strokeWidth={it.bold ? boldStrokeWidth(LABEL_FONT * k) : undefined} strokeLinejoin="round"
                >
                  {it.lines.map((l, i) => (
                    <tspan key={i} x={it.x} dy={i === 0 ? 0 : LABEL_LINE * k}>
                      {l}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          }

          const def = drawDefOf(it, view.items);
          const cx = def.box.w / 2;
          const cy = def.box.h / 2;
          return (
            <g {...common}>
              <g
                transform={`translate(${it.x} ${it.y})${it.rotate ? ` rotate(${it.rotate} ${cx} ${cy})` : ''}`}
                {...(def.color ? { stroke: def.color, color: def.color } : {})}
                dangerouslySetInnerHTML={{ __html: shapesToSvg(def.shapes, '') }}
              />
              {it.label.length > 0 && (() => {
                // 記号を1つだけ選んでいるとき、その文字を囲み、つかんで、文字だけを動かせる（第20弾 項目3）
                const ld = labelDrag && labelDrag.id === it.id ? labelDrag : null;
                const lx = it.x + it.labelDx + (ld?.dx ?? 0);
                const ly = it.y + it.labelDy + (ld?.dy ?? 0);
                const grab = !viewOnly && !locked && mode === 'select' && selectedIds.length === 1 && selectedIds[0] === it.id;
                const lr = grab ? labelRect({ x: lx, y: ly, anchor: it.labelAnchor }, it.label) : null;
                return (
                  <>
                    <text
                      x={lx}
                      y={ly}
                      fontSize={LABEL_FONT}
                      textAnchor={it.labelAnchor}
                      fontFamily={FONT_FAMILY}
                      fill={def.color ?? 'currentColor'}
                      stroke="none"
                    >
                      {it.label.map((l, i) => (
                        <tspan key={i} x={lx} dy={i === 0 ? 0 : LABEL_LINE}>
                          {l}
                        </tspan>
                      ))}
                    </text>
                    {lr && (
                      <rect
                        className="selection label-grab"
                        x={lr.x0 - 2}
                        y={lr.y0 - 2}
                        width={lr.x1 - lr.x0 + 4}
                        height={lr.y1 - lr.y0 + 4}
                        fill="transparent"
                        pointerEvents="all"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          (e.target as Element).setPointerCapture?.(e.pointerId);
                          start.current = toDrawing(e);
                          setLabelDrag({ id: it.id, dx: 0, dy: 0 });
                        }}
                      />
                    )}
                  </>
                );
              })()}
              <rect x={it.x} y={it.y} width={def.box.w} height={def.box.h} fill="transparent" stroke="none" />
            </g>
          );
        })}

        {/* インターロック線（回路ではない点線。見るだけで、つかめない。機器を動かすとついていく） */}
        {interlockShapes(view).map((sh, i) => (
          <g key={`interlock${i}`} className="interlock-line" pointerEvents="none">
            {sh.segs.map((s, k) => (
              <line key={k} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} strokeWidth={1} strokeDasharray="12 5" />
            ))}
            <text x={sh.label.x} y={sh.label.y} textAnchor="middle" fontSize={LABEL_FONT} fill="currentColor" stroke="none" fontFamily="inherit">{INTERLOCK_TEXT}</text>
          </g>
        ))}

        {/* 離すと、この線を割って、動かしている記号が入る（Alt を押している間は出ない） */}
        {insertWireItem && insertWireItem.kind === 'wire' && (
          <line x1={insertWireItem.x1} y1={insertWireItem.y1} x2={insertWireItem.x2} y2={insertWireItem.y2} stroke="#e07000" strokeWidth={3.5} strokeLinecap="round" opacity={0.75} pointerEvents="none" />
        )}

        {/* 赤い枠（範囲を囲む四角）。線の上をつかんで動かす。選ぶと、8つの丸で、大きさを変えられる。中は素通し（中の記号や×印を、そのまま触れる）。
            枠を描くモードのままでも、置いた枠の線・丸をつかめば、動かす・大きさを変えるになる（枠の外・中の何も無い所は、次の枠を描き始める。第13弾 項目34） */}
        {areas.map((a0) => {
          const sel = selectedIds.includes(a0.id);
          const a: ResolvedArea = areaDrag && areaDrag.id === a0.id ? { ...a0, ...areaDrag.cur } : a0;
          const lat = a.label ? areaLabelAt(a, a.label) : null;
          const k = clampTextSize(a.label?.size);
          const lw = a.label ? Math.max(...a.label.lines.map((l) => labelWidth([l], LABEL_FONT * k))) : 0;
          const lx0 = lat ? (lat.anchor === 'end' ? lat.x - lw : lat.x) : 0;
          const grips: [string, number, number][] = [
            ['tl', a.x, a.y], ['t', a.x + a.w / 2, a.y], ['tr', a.x + a.w, a.y], ['r', a.x + a.w, a.y + a.h / 2],
            ['br', a.x + a.w, a.y + a.h], ['b', a.x + a.w / 2, a.y + a.h], ['bl', a.x, a.y + a.h], ['l', a.x, a.y + a.h / 2],
          ];
          const begin = (e: React.PointerEvent, grip: string) => {
            e.stopPropagation();
            (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
            const q = toDrawing(e);
            setAreaDrag({ id: a0.id, grip, sx: q.x, sy: q.y, orig: { x: a0.x, y: a0.y, w: a0.w, h: a0.h }, cur: { x: a0.x, y: a0.y, w: a0.w, h: a0.h } });
          };
          return (
            <g key={a0.id} className={`area-mark${sel ? ' selected' : ''}`}>
              <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: areaSvg({ ...a, label: undefined }, { indent: '' }) }} />
              {a.label && lat && (
                <text
                  x={lat.x}
                  y={lat.y}
                  fontSize={LABEL_FONT * k}
                  fontWeight={a.label.bold ? 700 : undefined}
                  textAnchor={lat.anchor}
                  fontFamily={FONT_FAMILY}
                  fill={OVERLAY_RED}
                  stroke={a.label.bold ? (OVERLAY_RED) : 'none'} strokeWidth={a.label.bold ? boldStrokeWidth(LABEL_FONT * k) : undefined} strokeLinejoin="round"
                >
                  {a.label.lines.map((l, i) => (
                    <tspan key={i} x={lat.x} dy={i === 0 ? 0 : LABEL_LINE * k}>
                      {l}
                    </tspan>
                  ))}
                </text>
              )}
              {/* 線の上と、文字の上だけ、つかめる（中は素通し） */}
              <rect
                x={a.x}
                y={a.y}
                width={a.w}
                height={a.h}
                fill="none"
                stroke="transparent"
                strokeWidth={10}
                pointerEvents={mode === 'select' || mode === 'area' ? 'stroke' : 'none'}
                onPointerDown={(e) => {
                  if (mode !== 'select' && mode !== 'area') return;
                  onSelect([a0.id]);
                  begin(e, 'move');
                }}
              />
              {lat && a.label && (
                <rect
                  x={lx0}
                  y={lat.y - LABEL_FONT * k}
                  width={lw}
                  height={a.label.lines.length * LABEL_LINE * k}
                  fill="transparent"
                  pointerEvents={mode === 'select' || mode === 'area' ? 'all' : 'none'}
                  onPointerDown={(e) => {
                    if (mode !== 'select' && mode !== 'area') return;
                    onSelect([a0.id]);
                    begin(e, 'move');
                  }}
                />
              )}
              {sel && (mode === 'select' || mode === 'area') && (
                <>
                  <rect className="selection" x={a.x - 5} y={a.y - 5} width={a.w + 10} height={a.h + 10} fill="none" pointerEvents="none" />
                  {grips.map(([grip, hx, hy]) => (
                    <g key={grip}>
                      {hitR > 4 && <circle className="handle-hit" cx={hx} cy={hy} r={hitR} onPointerDown={(e) => begin(e, grip)} />}
                      <circle className={`handle grip-${grip}`} cx={hx} cy={hy} r={4} onPointerDown={(e) => begin(e, grip)} />
                    </g>
                  ))}
                </>
              )}
            </g>
          );
        })}

        {/* 枠をドラッグで描いている最中の見本（薄く） */}
        {mode === 'area' && areaDraw && (() => {
          const r = normalizeRect(areaDraw.x0, areaDraw.y0, areaDraw.x1, areaDraw.y1);
          return <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: areaSvg({ ...r, hatch: false }, { indent: '', opacity: 0.5 }) }} />;
        })()}

        {/* 開放の赤い×印。付けた開閉器について動くので、ドラッグでは動かさない（選ぶ・外すだけ） */}
        {crosses.map((c) => {
          const sel = selectedIds.includes(c.id);
          return (
            <g
              key={c.id}
              className={`cross-mark${sel ? ' selected' : ''}`}
              onPointerDown={(e) => {
                if (mode === 'ground' || mode === 'area' || mode === 'dot' || mode === 'arrow' || mode === 'link') return;
                e.stopPropagation();
                if (mode === 'cross') onCrossRemove?.(c.id);
                else if (mode === 'select') {
                  // 選んで、そのままドラッグすれば、付けた開閉器の中央からずらせる
                  onSelect([c.id]);
                  (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
                  start.current = toDrawing(e);
                  setCrossDrag({ id: c.id, dx: 0, dy: 0 });
                }
              }}
            >
              <polygon points={crossPointsAttr(c.x + (crossDrag?.id === c.id ? crossDrag.dx : 0), c.y + (crossDrag?.id === c.id ? crossDrag.dy : 0), c.size, c.thickness)} fill={OVERLAY_RED} stroke="none" />
              {sel && (
                <rect
                  className="selection"
                  x={c.x + (crossDrag?.id === c.id ? crossDrag.dx : 0) - c.size / 2 - 4}
                  y={c.y + (crossDrag?.id === c.id ? crossDrag.dy : 0) - c.size / 2 - 4}
                  width={c.size + 8}
                  height={c.size + 8}
                  fill="none"
                  pointerEvents="none"
                />
              )}
            </g>
          );
        })}

        {/* 赤い接地のマーク。つないだ母線・記号について動く。選ぶと、根もと・先に丸が出て、ドラッグで直せる */}
        {grounds.map((g0) => {
          const sel = selectedIds.includes(g0.id);
          // 丸をドラッグしている最中は、動かしたあとの形で見せる
          let g = g0;
          if (handleDrag && handleDrag.id === g0.id) {
            g =
              handleDrag.which === 'tip'
                ? { ...g0, ...groundFromTip(g0.x, g0.y, handleDrag.x, handleDrag.y) }
                : { ...g0, x: handleDrag.x, y: handleDrag.y };
          }
          const bb = groundBounds(g.x, g.y, g.lead, g.drop, g.scale);
          const lb = groundLabelBounds(g.x, g.y, g.lead, g.drop, g.label, labelWidth, g.scale);
          const tip = groundTip(g.x, g.y, g.lead, g.drop);
          const lat = groundLabelAt(g.x, g.y, g.lead, g.drop, g.scale);
          const k = clampTextSize(g.label?.size);
          const x0 = Math.min(bb.x0, lb ? lb.x0 : bb.x0);
          const x1 = Math.max(bb.x1, lb ? lb.x1 : bb.x1);
          const y1 = Math.max(bb.y1, lb ? lb.y1 : bb.y1);
          return (
            <g
              key={g0.id}
              className={`ground-mark${sel ? ' selected' : ''}${g0.overlaps ? ' overlaps' : ''}`}
              onPointerDown={(e) => {
                if (mode !== 'select') return;
                e.stopPropagation();
                onSelect([g0.id]);
              }}
            >
              <g dangerouslySetInnerHTML={{ __html: groundSvg(g.x, g.y, g.lead, g.drop, { indent: '', scale: g.scale }) }} />
              {g.label && (
                <text
                  x={lat.x}
                  y={lat.y}
                  fontSize={LABEL_FONT * k}
                  fontWeight={g.label.bold ? 700 : undefined}
                  textAnchor={lat.anchor}
                  fontFamily={FONT_FAMILY}
                  fill={g.label.red ? OVERLAY_RED : 'currentColor'}
                  stroke={g.label.bold ? (g.label.red ? OVERLAY_RED : 'currentColor') : 'none'} strokeWidth={g.label.bold ? boldStrokeWidth(LABEL_FONT * k) : undefined} strokeLinejoin="round"
                >
                  {g.label.lines.map((l, i) => (
                    <tspan key={i} x={lat.x} dy={i === 0 ? 0 : LABEL_LINE * k}>
                      {l}
                    </tspan>
                  ))}
                </text>
              )}
              {/* 細い線でもつかめるように、見えない太い線・四角を重ねる */}
              {g.lead !== 0 && <line x1={g.x} y1={g.y} x2={g.x + g.lead} y2={g.y} stroke="transparent" strokeWidth={10} />}
              <line x1={g.x + g.lead} y1={g.y} x2={g.x + g.lead} y2={g.y + g.drop} stroke="transparent" strokeWidth={10} />
              <rect x={bb.x0 - 2} y={g.y + g.drop - 2} width={bb.x1 - bb.x0 + 4} height={bb.y1 - g.y - g.drop + 4} fill="transparent" stroke="none" />
              {lb && <rect x={lb.x0} y={lb.y0} width={lb.x1 - lb.x0} height={lb.y1 - lb.y0} fill="transparent" stroke="none" />}
              {g0.overlaps && <rect className="overlap-mark" x={x0 - 4} y={bb.y0 - 4} width={x1 - x0 + 8} height={y1 - bb.y0 + 8} fill="none" pointerEvents="none" />}
              {sel && (
                <>
                  <rect className="selection" x={x0 - 4} y={bb.y0 - 4} width={x1 - x0 + 8} height={y1 - bb.y0 + 8} fill="none" pointerEvents="none" />
                  {([['root', g.x, g.y], ['tip', tip.x, tip.y]] as const).map(([which, hx, hy]) => (
                    <circle
                      key={which}
                      className="handle"
                      cx={hx}
                      cy={hy}
                      r={4}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        (e.target as Element).setPointerCapture?.(e.pointerId);
                        setHandleDrag({ id: g0.id, which, x: hx, y: hy });
                      }}
                    />
                  ))}
                </>
              )}
            </g>
          );
        })}

        {/* 赤い丸い点と、印加点の矢印。点は、線の途中・接続点に吸い付く。選んで、ドラッグか矢印キーで動かす */}
        {/* 赤い渡り線（点と点を結ぶ弧の線）。点より下に描く。線をクリックして選ぶ */}
        {links.map((k) => {
          const sel = selectedIds.includes(k.id);
          const dd = (id: string) => (dotDrag && dotDrag.id === id ? dotDrag : null);
          const da = dd(k.a);
          const db = dd(k.b);
          const kk = { ...k, ...(da ? { x1: da.x, y1: da.y } : {}), ...(db ? { x2: db.x, y2: db.y } : {}) };
          return (
            <g
              key={k.id}
              className={`link-mark${sel ? ' selected' : ''}`}
              onPointerDown={(e) => {
                if (mode !== 'select') return;
                e.stopPropagation();
                onSelect([k.id]);
              }}
            >
              <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: linkSvg(kk, { indent: '' }) }} />
              {/* 細い線でもつかめるように、見えない太い線を重ねる */}
              <path d={linkPath(kk)} fill="none" stroke="transparent" strokeWidth={Math.max(10, LINK_STROKE * 4)} pointerEvents={mode === 'select' ? 'stroke' : 'none'} />
              {sel && <path className="selection-line" d={linkPath(kk)} fill="none" pointerEvents="none" />}
            </g>
          );
        })}
        {/* 渡り線を引いている途中：最後にクリックした点から、カーソルまで、いまの形の見本を薄く見せる */}
        {mode === 'link' && linkStart !== null && cursor &&
          (() => {
            const from = dots.find((d) => d.id === linkStart);
            if (!from) return null;
            return <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: linkSvg({ x1: from.x, y1: from.y, x2: cursor.x, y2: cursor.y, shape: linkShape, flip: false }, { indent: '', opacity: 0.45 }) }} />;
          })()}
        {/* 矢印を付けている途中：カーソルの位置を尾として、置いたときの矢印を、薄く見せる */}
        {mode === 'arrow' && arrowStart !== null && cursor &&
          (() => {
            const d = dots.find((x) => x.id === arrowStart);
            if (!d) return null;
            const { dir, len } = arrowFromTail(cursor.x - d.x, cursor.y - d.y);
            return <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: arrowSvg({ x: d.x, y: d.y, dir, len }, { indent: '', opacity: 0.45 }) }} />;
          })()}
        {arrows.map((a0) => {
          const sel = selectedIds.includes(a0.id);
          const dd = dotDrag && dotDrag.id === a0.dot ? dotDrag : null;
          const td = tailDrag && tailDrag.id === a0.id ? tailDrag : null;
          let a = dd ? { ...a0, x: dd.x, y: dd.y } : a0;
          if (td) a = { ...a, ...arrowFromTail(td.x - a.x, td.y - a.y) };
          const tail = arrowTail(a);
          const lat = a.label ? arrowLabelAt(a, a.label) : null;
          const k = clampTextSize(a.label?.size);
          return (
            <g
              key={a0.id}
              className={`arrow-mark${sel ? ' selected' : ''}`}
              onPointerDown={(e) => {
                if (mode !== 'select') return;
                e.stopPropagation();
                onSelect([a0.id]);
                // 矢印をつかんで動かすと、指している印加点と一緒に動く（矢印は、点を指しているため）。Alt キーで、線・接続点に吸い付かない
                (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
                setDotDrag({ id: a0.dot, x: a0.x, y: a0.y, ox: a0.x, oy: a0.y, free: false });
              }}
            >
              <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: arrowSvg(a, { indent: '' }) }} />
              {a.label && lat && (
                <text
                  x={lat.x}
                  y={lat.y}
                  fontSize={LABEL_FONT * k}
                  fontWeight={a.label.bold ? 700 : undefined}
                  textAnchor={lat.anchor}
                  fontFamily={FONT_FAMILY}
                  fill={OVERLAY_RED}
                  stroke={a.label.bold ? (OVERLAY_RED) : 'none'} strokeWidth={a.label.bold ? boldStrokeWidth(LABEL_FONT * k) : undefined} strokeLinejoin="round"
                  pointerEvents={mode === 'select' ? 'all' : 'none'}
                >
                  {a.label.lines.map((l, i) => (
                    <tspan key={i} x={lat.x} dy={i === 0 ? 0 : LABEL_LINE * k}>
                      {l}
                    </tspan>
                  ))}
                </text>
              )}
              {/* 細い線でもつかめるように、見えない太い線を重ねる */}
              <line x1={a.x} y1={a.y} x2={tail.x} y2={tail.y} stroke="transparent" strokeWidth={Math.max(10, ARROW_HEAD_HALF * 2)} pointerEvents={mode === 'select' ? 'stroke' : 'none'} />
              {sel && mode === 'select' && (
                <>
                  <line className="selection-line" x1={a.x} y1={a.y} x2={tail.x} y2={tail.y} pointerEvents="none" />
                  <circle
                    className="handle"
                    cx={tail.x}
                    cy={tail.y}
                    r={4}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.target as Element).setPointerCapture?.(e.pointerId);
                      setTailDrag({ id: a0.id, x: tail.x, y: tail.y });
                    }}
                  />
                </>
              )}
            </g>
          );
        })}
        {dots.map((d0) => {
          const sel = selectedIds.includes(d0.id);
          const d = dotDrag && dotDrag.id === d0.id ? { ...d0, x: dotDrag.x, y: dotDrag.y } : d0;
          return (
            <g
              key={d0.id}
              className={`dot-mark${sel ? ' selected' : ''}${linkStart === d0.id || arrowStart === d0.id ? ' pending' : ''}`}
              onPointerDown={(e) => {
                if (mode === 'arrow') {
                  e.stopPropagation();
                  if (e.button !== 0) return;
                  // 矢印を付けている途中なら、2回目のクリック。そうでなければ、1回目：この点に、まだ矢印が無ければ、尾の位置の見本を出し始める（すでにあれば、その矢印を選ぶ）
                  if (arrowStart !== null) confirmArrow(e);
                  else if (arrows.some((a) => a.dot === d0.id)) onArrowClick?.(d0.id);
                  else {
                    setArrowStart(d0.id);
                    setCursor({ x: d0.x, y: d0.y });
                  }
                  return;
                }
                if (mode === 'link') {
                  e.stopPropagation();
                  // 1つ目の点をクリック → 2つ目の点をクリックすると、渡り線が引かれ、そこで完成（選んだ点は解除する。第13弾 項目35）。
                  // 続けて引くときは、また新しく、1つ目の点のクリックから始める
                  if (linkStart === null) setLinkStart(d0.id);
                  else if (linkStart !== d0.id) {
                    onLinkAdd?.(linkStart, d0.id);
                    setLinkStart(null);
                    setCursor(null);
                  }
                  return;
                }
                if (mode !== 'select') return;
                e.stopPropagation();
                onSelect([d0.id]);
                (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
                setDotDrag({ id: d0.id, x: d0.x, y: d0.y, ox: d0.x, oy: d0.y, free: false });
              }}
            >
              <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: dotSvg(d, { indent: '' }) }} />
              <circle cx={d.x} cy={d.y} r={DOT_RADIUS + 5} fill="transparent" stroke="none" pointerEvents={mode === 'select' || mode === 'arrow' || mode === 'link' ? 'all' : 'none'} />
              {(sel || linkStart === d0.id) && <circle className="selection" cx={d.x} cy={d.y} r={DOT_RADIUS + 5} fill="none" pointerEvents="none" />}
            </g>
          );
        })}
        {/* ×印を付けるモード：付けたときの大きさを、薄い×印で見せる（付けてみないと、大きさが分からないため） */}
        {mode === 'cross' && crossPreview && crossHover && (
          <polygon points={crossPointsAttr(crossHover.x, crossHover.y, crossPreview.size, crossPreview.thickness)} fill={OVERLAY_RED} fillOpacity={0.4} stroke="none" pointerEvents="none" />
        )}

        {/* 丸い点を置くモード：置いたときの場所を、薄い丸で見せる（吸い付くときは、まわりに輪を付ける） */}
        {mode === 'dot' && dotHover && (
          <g pointerEvents="none">
            {dotHover.snapped && <circle className="ground-hover" cx={dotHover.x} cy={dotHover.y} r={DOT_RADIUS + 4} />}
            <g dangerouslySetInnerHTML={{ __html: dotSvg(dotHover, { indent: '', opacity: 0.45 }) }} />
          </g>
        )}

        {/* 接地のマークを置くモード：1回目の前は、つなげる場所を、薄い丸で知らせる。1回目のあとは、2回目で置いたときの形を、薄く見せる */}
        {mode === 'ground' && !groundStart && groundHover && (
          <circle className="ground-hover" cx={groundHover.x} cy={groundHover.y} r={5} pointerEvents="none" />
        )}
        {mode === 'ground' && groundStart && (
          <>
            <circle className="ground-hover" cx={groundStart.x} cy={groundStart.y} r={5} pointerEvents="none" />
            {cursor &&
              (() => {
                const { lead, drop } = groundFromTip(groundStart.x, groundStart.y, cursor.x, cursor.y);
                const bad = groundOverlapsSymbols(doc, { x: groundStart.x, y: groundStart.y, lead, drop, scale: groundScale }, groundStart.anchor);
                return (
                  <g
                    pointerEvents="none"
                    dangerouslySetInnerHTML={{
                      __html: groundSvg(groundStart.x, groundStart.y, lead, drop, { indent: '', opacity: 0.45, scale: groundScale, color: bad ? '#e07a00' : OVERLAY_RED }),
                    }}
                  />
                );
              })()}
          </>
        )}

        {/* 動かしている最中、まっすぐ揃った位置に目安の線を出す */}
        {drag?.guideX !== undefined && (
          <line className="guide" x1={drag.guideX} y1={vb.y} x2={drag.guideX} y2={vb.y + vb.h} pointerEvents="none" />
        )}
        {drag?.guideY !== undefined && (
          <line className="guide" x1={vb.x} y1={drag.guideY} x2={vb.x + vb.w} y2={drag.guideY} pointerEvents="none" />
        )}

        {selectedWire && selectedWire.kind === 'wire' && selectedIds.length === 1 && mode === 'select' && (
          <>
            {([1, 2] as const).map((end) => {
              const grab = (e: React.PointerEvent) => {
                e.stopPropagation();
                (e.target as Element).setPointerCapture?.(e.pointerId);
                start.current = toDrawing(e);
                setDrag({ id: selectedWire.id, ids: [selectedWire.id], end, dx: 0, dy: 0 });
              };
              const cx = end === 1 ? selectedWire.x1 : selectedWire.x2;
              const cy = end === 1 ? selectedWire.y1 : selectedWire.y2;
              return (
                <g key={end}>
                  {/* 指で操作する端末では、見えない大きな当たりの円を、つまみの下に重ねる（決10） */}
                  {hitR > 4 && <circle className="handle-hit" cx={cx} cy={cy} r={hitR} onPointerDown={grab} />}
                  <circle className="handle" cx={cx} cy={cy} r={4} onPointerDown={grab} />
                </g>
              );
            })}
          </>
        )}

        {mode === 'wire' && wireStart && cursor && (
          <line
            className="preview"
            x1={wireStart.x}
            y1={wireStart.y}
            x2={hint ? hint.x : Math.abs(cursor.x - wireStart.x) <= Math.abs(cursor.y - wireStart.y) ? wireStart.x : cursor.x}
            y2={hint ? hint.y : Math.abs(cursor.x - wireStart.x) <= Math.abs(cursor.y - wireStart.y) ? cursor.y : wireStart.y}
            strokeWidth={wireHeavy ? HEAVY_WIRE_WIDTH : 1}
            strokeDasharray={wireDashed ? '5 4' : undefined}
          />
        )}
        {/* 吸い付く先の目印（丸）。揃う位置のときは、目安の線 */}
        {mode === 'wire' && hint && (hint.kind === 'port' || hint.kind === 'end' || hint.kind === 'wire') && (
          <circle className="snap-mark" cx={hint.x} cy={hint.y} r={snapRange() * 0.6} pointerEvents="none" />
        )}
        {mode === 'wire' && hint?.guideX !== undefined && (
          <line className="guide" x1={hint.guideX} y1={vb.y} x2={hint.guideX} y2={vb.y + vb.h} pointerEvents="none" />
        )}
        {mode === 'wire' && hint?.guideY !== undefined && (
          <line className="guide" x1={vb.x} y1={hint.guideY} x2={vb.x + vb.w} y2={hint.guideY} pointerEvents="none" />
        )}

        {/* 結線で選んだ記号に、選んだ順の番号を出す（1＝元の記号。元の記号は下端、下の機器は上端に付ける） */}
        {mode === 'fan' &&
          fanPicks.map((pid, i) => {
            const s = doc.items.find((x): x is DocSymbol => x.kind === 'symbol' && x.id === pid);
            const p = s ? (i === 0 ? fanSourcePort(s) : fanTargetPort(s)) : null;
            if (!p) return null;
            return (
              <g key={`fan-${pid}`} className="fan-badge" pointerEvents="none">
                <circle cx={p.x} cy={p.y} r={11} />
                <text x={p.x} y={p.y + 4} textAnchor="middle">{i === 0 ? tr('fan.badgeSource') : i}</text>
              </g>
            );
          })}

        {/* 作り直したあと、手で動かした記号が重なっているところを、赤い点線で囲む */}
        {overlapIds.map((oid) => {
          const it = view.items.find((i) => i.id === oid && i.kind === 'symbol');
          if (!it) return null;
          const b = itemBounds(it);
          return <rect key={`ov-${oid}`} className="rebuilt-overlap" x={b.x0 - 3} y={b.y0 - 3} width={b.x1 - b.x0 + 6} height={b.y1 - b.y0 + 6} rx={3} pointerEvents="none" />;
        })}

        {/* 「図面に任意で配置」で浮かせた記号で、まだ線がつながっていないものに、「未接続」の注意を出す（画面だけ。印刷・PDFには出さない）。
            赤い点線の枠（停電範囲などの赤い実線の枠と区別する）・黄色い三角の「！」（印加点の赤い丸と区別する）・赤い「未接続」の文字 */}
        {!locked &&
          unconnectedFree(view).map((uid) => {
            const it = view.items.find((i) => i.id === uid && i.kind === 'symbol');
            if (!it) return null;
            const b = itemBounds(it);
            // 「！」は、枠の左上の角。右上は、記号の横の文字（CT×2など）に重なりやすい
            // （責任分界点の線は、文字が左にあるので、右上の角）
            const cx = uid === BOUNDARY_FREE_ID ? b.x1 + 14 : b.x0 - 14;
            const cy = b.y0 - 2;
            return (
              <g key={`unconn-${uid}`} className="unconn-mark">
                <rect className="unconn-frame" x={b.x0 - 5} y={b.y0 - 5} width={b.x1 - b.x0 + 10} height={b.y1 - b.y0 + 10} rx={3} pointerEvents="none" />
                <g className="unconn-badge">
                  <title>{uid === BOUNDARY_FREE_ID ? tr('warn.boundaryUnsetTip') : tr('warn.unconnectedTip')}</title>
                  <path className="unconn-tri" d={`M ${cx} ${cy - 10} L ${cx + 10} ${cy + 8} L ${cx - 10} ${cy + 8} Z`} />
                  <text className="unconn-bang" x={cx} y={cy + 6} textAnchor="middle">!</text>
                </g>
                <text className="unconn-text" x={b.x0 - 5} y={b.y1 + 17} pointerEvents="none">{uid === BOUNDARY_FREE_ID ? tr('warn.boundaryUnset') : tr('warn.unconnected')}</text>
              </g>
            );
          })}

        {/* 直しきれなかったところに、赤い印を出す */}
        {issues.map((is, i) => (
          <g key={`issue-${i}`} className="issue-mark" pointerEvents="none">
            <circle cx={is.x} cy={is.y} r={11} />
            <line x1={is.x} y1={is.y - 5} x2={is.x} y2={is.y + 1} />
            <circle cx={is.x} cy={is.y + 4.5} r={0.9} className="dot" />
          </g>
        ))}

        {selectedIds.map((sid) => {
          // かたまりを選んでいるときは、中の部品まで含めて囲う
          const ids = groupOf(view, sid);
          const boxes = view.items.filter((i) => ids.includes(i.id)).map(itemBounds);
          if (boxes.length === 0) return null;
          const bb = {
            x0: Math.min(...boxes.map((b) => b.x0)),
            y0: Math.min(...boxes.map((b) => b.y0)),
            x1: Math.max(...boxes.map((b) => b.x1)),
            y1: Math.max(...boxes.map((b) => b.y1)),
          };
          return (
            <rect
              key={`sel-${sid}`}
              className="selection"
              x={bb.x0 - 4}
              y={bb.y0 - 4}
              width={bb.x1 - bb.x0 + 8}
              height={bb.y1 - bb.y0 + 8}
              fill="none"
              pointerEvents="none"
            />
          );
        })}

        {/* 枠の端・角をつかんで、大きさを変える（外箱の線・エリアの枠）。端＝その向きだけ、角＝横と縦を同時に */}
        {selectedId && mode === 'select' && (() => {
          const it = view.items.find((i) => i.id === selectedId);
          const info = it ? resizeInfoOf(it) : null;
          if (!it || !info) return null;
          const m = svgRef.current?.getScreenCTM();
          const scale = m && m.a > 0 ? m.a : 1;
          const px = (n: number) => n / scale;
          const { x, y, w, h } = info;
          const grip = px(9);
          const hit = px(12);
          const cursorOf = (hh: 'l' | 'r' | null, vv: 't' | 'b' | null) =>
            hh && vv ? (hh === vv.replace('t', 'l').replace('b', 'r') ? 'nwse-resize' : 'nesw-resize') : hh ? 'ew-resize' : 'ns-resize';
          const start0 = (e: React.PointerEvent, hh: 'l' | 'r' | null, vv: 't' | 'b' | null) => {
            e.stopPropagation();
            (e.target as Element).setPointerCapture?.(e.pointerId);
            start.current = toDrawing(e);
            setResize({ id: it.id, h: hh, v: vv, from: { x, y, w, h }, rect: { x, y, w, h } });
          };
          const canW = !!info.w2;
          const canH = !!info.h2;
          const edges: { key: string; hh: 'l' | 'r' | null; vv: 't' | 'b' | null; x1: number; y1: number; x2: number; y2: number }[] = [];
          if (canW) {
            edges.push({ key: 'l', hh: 'l', vv: null, x1: x, y1: y, x2: x, y2: y + h });
            edges.push({ key: 'r', hh: 'r', vv: null, x1: x + w, y1: y, x2: x + w, y2: y + h });
          }
          if (canH) {
            edges.push({ key: 't', hh: null, vv: 't', x1: x, y1: y, x2: x + w, y2: y });
            edges.push({ key: 'b', hh: null, vv: 'b', x1: x, y1: y + h, x2: x + w, y2: y + h });
          }
          const pts: { key: string; hh: 'l' | 'r' | null; vv: 't' | 'b' | null; cx: number; cy: number }[] = [];
          if (canW) {
            pts.push({ key: 'l', hh: 'l', vv: null, cx: x, cy: y + h / 2 });
            pts.push({ key: 'r', hh: 'r', vv: null, cx: x + w, cy: y + h / 2 });
          }
          if (canH) {
            pts.push({ key: 't', hh: null, vv: 't', cx: x + w / 2, cy: y });
            pts.push({ key: 'b', hh: null, vv: 'b', cx: x + w / 2, cy: y + h });
          }
          if (canW && canH) {
            for (const hh of ['l', 'r'] as const) for (const vv of ['t', 'b'] as const) pts.push({ key: hh + vv, hh, vv, cx: hh === 'l' ? x : x + w, cy: vv === 't' ? y : y + h });
          }
          return (
            <g className="resize-grips">
              {edges.map((ed) => (
                <line
                  key={`e-${ed.key}`}
                  className="grip-edge"
                  x1={ed.x1}
                  y1={ed.y1}
                  x2={ed.x2}
                  y2={ed.y2}
                  strokeWidth={hit}
                  style={{ cursor: cursorOf(ed.hh, ed.vv) }}
                  onPointerDown={(e) => start0(e, ed.hh, ed.vv)}
                />
              ))}
              {pts.map((pt) => (
                <rect
                  key={`g-${pt.key}`}
                  className="grip"
                  data-grip={pt.key}
                  x={pt.cx - grip / 2}
                  y={pt.cy - grip / 2}
                  width={grip}
                  height={grip}
                  strokeWidth={px(1.5)}
                  style={{ cursor: cursorOf(pt.hh, pt.vv) }}
                  onPointerDown={(e) => start0(e, pt.hh, pt.vv)}
                />
              ))}
            </g>
          );
        })()}

        {/* 範囲で選んでいる最中の枠 */}
        {band && <rect className="band" x={band.x0} y={band.y0} width={band.x1 - band.x0} height={band.y1 - band.y0} pointerEvents="none" />}
      </g>
    </svg>
  );
}
