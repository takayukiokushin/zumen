import { flushSync } from 'react-dom';
import { pushPast } from './history.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CATEGORY_LABEL, SYMBOLS, getSymbol, labelFields, paletteCategories, sortForPalette, symbolToSvg } from '@zumen/symbols';
import type { SymbolCategory } from '@zumen/symbols';
import { COMPANY_NAME, SHEET_MARGIN, layout, layoutTitle, sheetSize } from '@zumen/layout';
import type { AreaFrameStyle, Orientation, PaperSize } from '@zumen/layout';
import { AREA_KINDS, SECTIONALIZER_SETS, SET_CONTROLS, buildComposition, MAX_CUSTOM_LAYERS, MAX_LAYER_ITEMS_PER_KIND, MAX_TEXT_LENGTH, SET_LIST_LABEL, resolveDrawingName, setDisplayName, setShortName } from '@zumen/knowledge';
import type { Answers } from '@zumen/knowledge';
import { DrawingCanvas } from './DrawingCanvas.tsx';
import { HintText } from './HintText.tsx';
import { useT, useTx } from '../i18n/useT.ts';
import { buildSheetSvg } from './exportSheet.ts';
import { UndoIcon, ZoomIcon } from '../icons.tsx';
import { chooseSheet, issueLabel, nudgeSymbolLabel, settleLabels } from './inspect.ts';
import { hasPrintProblems, printCheck } from './printCheck.ts';
import type { PrintCheck } from './printCheck.ts';
import type { HeavyApi } from './useHeavyJob.tsx';
import type { HeavyKind, HeavyRequest, HeavyResult } from './heavy.ts';
import type { Issue, IssueKind } from './inspect.ts';
import { Rich } from '../i18n/Rich.tsx';
import { WireKindWindow } from './WireKindWindow.tsx';
import { TextWindow } from './TextWindow.tsx';
import type { Pos } from './FloatingWindow.tsx';
import type { Doc, DocSymbol } from './doc.ts';
import { rebuildWithOverrides } from './overrides.ts';
import { openSavedDoc } from './openDoc.ts';
import { addSectionalizerSet, isSectionalizer, setThumb, swapSectionalizerSet, answersForSet } from './sectionalizerSets.ts';
import { SheetHandle, rememberedSheetPct } from './SheetHandle.tsx';
import { SideResizer, rememberedSideWidth, sideVars } from './SideResizer.tsx';
import { LayerMenu } from './LayerMenu.tsx';
import { addExtraCross, addLayerCrossOnWire, addLayer, addLayerArea, addLayerArrow, addLayerCross, addLayerDot, addLayerGround, carryOver, confirmLayerReview, layerNeedsReview, addLayerLink, canAddLayerLink, editLink, linkBetween, resolveLinks, addLayerText, arrowOn, canAddLayerArea, canAddLayerArrow, canAddLayerDot, canAddLayerGround, editArea, editArrow, moveLayerDots, resolveArrows, resolveDots, setArrowTail, setDotPoint, editGround, flipGround, moveAreas, resolveAreas, resolveGrounds, setGroundTip, toggleGroundLead, moveLayerCrosses, resetCross, canAddLayerCross, canAddLayerText, canMark, crossOn, resolveCrosses, setCrossSize, carryLayers, customCount, layerInfos, layerItemsAsDocItems, layerNameProblem, layerOf, layerTitle, moveLayerItems, removeLayer, removeLayerItems, renameLayer, setLayerItems, setLayerOrientation, updateLayerText } from './layers.ts';
import type { LayerItem } from './layers.ts';
import { moveRelayName, relayNameOf, withRelayNames } from './relayNames.ts';
import { useSettings } from '../settings/settings.tsx';
import { sheetAreasOf, sheetCrossesOf, sheetGroundsOf, sheetPointsOf } from './layerSheet.ts';
import { AREA_LABEL_POSITIONS, LINK_SHAPES, CROSS_SIZE_IDS, CROSS_SPECS, GROUND_SCALES, GROUND_SIZE_IDS, GROUND_STEP, arrowTail, groundTip } from '@zumen/layout';
import type { AreaRect, ArrowDir, CrossSize, GroundSize, LinkShape } from '@zumen/layout';
import type { GroundAnchor } from './layers.ts';
import { TextStyleControls } from './TextStyleControls.tsx';
import { useDialogs } from '../Dialogs.tsx';
import { cableViolations, newCableViolation } from './hvCable.ts';
import { cableInsertRefused, moveWithInsert } from './rewire.ts';
import { addFan, groupRootOf, addInterlock, canInterlock, interlockBetween, removeInterlock, unsetBoundary, unconnectedFree, BOUNDARY_FREE_ID, dedupeIds, refreshFans, addSymbol, addText, addWire, digest, docBounds, itemBounds, fromLayout, dropRedundantStub, moveItem, moveItems, moveLabel, moveWireEnd, removeItem, removeItems, replaceSymbol, resetLabelFromFields, setLabel, resizeInfoOf, setItemRect, setLabelValue, setTextStyle, setWireKind, tidyDoc } from './doc.ts';

/** 赤い枠の種類の、画面の言葉と、文字を書く位置の、画面の言葉 */
const AREA_KIND_LABEL = { outage: 'area.kind.outage', live: 'area.kind.live', applied: 'area.kind.applied' } as const;
/** 尾の向きのボタンの並び（3×3。真ん中は、矢印の先の点なので、空ける） */
/** 尾の向きのボタンに出す矢印（尾のある向き） */
const LINK_SHAPE_LABEL = { straight: 'link.shape.straight', gentle: 'link.shape.gentle', normal: 'link.shape.normal', round: 'link.shape.round' } as const;
const AREA_POS_LABEL = { tl: 'area.pos.tl', tr: 'area.pos.tr', bl: 'area.pos.bl', br: 'area.pos.br' } as const;

/** ×印の大きさの、画面の言葉 */
const CROSS_LABEL = { S: 'cross.small', M: 'cross.mid', L: 'cross.large' } as const;

/** 操作を戻す／進めるための履歴 */
export interface History {
  past: Doc[];
  present: Doc;
  future: Doc[];
}

const commit = (h: History, next: Doc): History => ({ past: pushPast(h.past, h.present), present: next, future: [] });
/** 矢印キーで1回に動かす距離（図面の座標。格子の間隔 2 の倍数） */
const ARROW_STEP = 4;
/** Shift キーを押しながら矢印キーを押したときは、この倍数だけ大きく動かす */
const ARROW_SHIFT_TIMES = 5;
/** 矢印キーを、この時間（ミリ秒）以内に続けて押したら、1回の操作にまとめる */
const ARROW_MERGE_MS = 800;
const ARROW_MOVE: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const undo = (h: History): History =>
  h.past.length === 0 ? h : { past: h.past.slice(0, -1), present: h.past[h.past.length - 1]!, future: [h.present, ...h.future] };
const redo = (h: History): History =>
  h.future.length === 0 ? h : { past: pushPast(h.past, h.present), present: h.future[0]!, future: h.future.slice(1) };

interface EditorProps {
  answers: Answers;
  /** 保存してあった図面（無ければ回答から自動生成する） */
  initialDoc?: Doc | null;
  /**
   * 図面が変わったときに知らせる（保存のため）。
   * auto が true のときは、図面を開いたときに、いまの回答・作図の決まりで自動で作り直しただけ（利用者は何も変えていない）。
   * そのときは、「未保存の変更」の印を付けない（開いただけで未保存になり、移るたびに確認が出るのを防ぐ。決14）
   */
  onDocChange?: (doc: Doc, auto?: boolean) => void;
  /** 時間のかかる処理（結線を整える・縮小・拡大）を、別の流れで動かす窓口（App が持つ。ほかの画面に移っても、続く） */
  heavy: HeavyApi;
  /**
   * 前に図面の画面を開いていたときの「操作を戻す」の記録（App が預かる）。
   * ほかのタブへ移って戻っても、記録が消えないようにする（決1）
   */
  keptHistory?: History | null;
  /** 「操作を戻す」の記録が変わったとき、App に預ける */
  onHistory?: (h: History) => void;
  /** ほかの人が編集中で、見るだけのとき。拡大・印刷プレビュー・印刷はできる（決6） */
  lockedView?: boolean;
  /** 「設備を入力して作成」へ移る。key があれば、その入力欄まで動かす（印刷前の確認の「戻って直す」から。決2） */
  onGoToField?: (key?: string) => void;
  /** 区分開閉器を「区分開閉器」リストで差し替えたとき、入力（区分開閉器の種類・SOG・内蔵）も合わせて書き換える（第23弾 項目13） */
  onAnswersPatch?: (patch: Answers) => void;
}

/** 指で操作する端末（スマホ・タブレット）か。マウスのあるパソコンは false */
function useTouchDevice(): boolean {
  const query = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null);
  const [touch, setTouch] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const m = query();
    if (!m) return;
    const on = () => setTouch(m.matches);
    on();
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, []);
  return touch;
}

/** 「記号を追加・差し替え」の、「区分開閉器」リスト（完成形のセット）の、分類の値と、見出し */
const SET_LIST = 'sectionalizer-sets' as const;

/** 「編集を開始」を押す前の吹き出し（第23弾 項目8）：この時間のうちに、この回数、記号・線を触ったら出す。出している時間 */
const EDIT_TIP_WINDOW_MS = 6000;
const EDIT_TIP_TAPS = 2;
const EDIT_TIP_SHOW_MS = 3000;

export function Editor({ answers, initialDoc, onDocChange, heavy, keptHistory, onHistory, lockedView = false, onGoToField, onAnswersPatch }: EditorProps) {
  const t = useT();
  const tx = useTx();
  const composition = useMemo(() => buildComposition(answers), [answers]);
  /** いまのヒアリング回答の印。これが変わったら、図面の中身も変わるはず */
  const basis = useMemo(
    () => digest(JSON.stringify(composition.map((i) => [i.role, i.symbolId, i.label, i.unit ?? 0]))),
    [composition],
  );
  const generated = useMemo(() => {
    return fromLayout(layout(composition, answers), basis);
  }, [composition, answers, basis]);

  /** 保存してあった図面を、新しい形に直したか（開いたとき、知らせを出す） */
  const onWireUpgraded = useRef(false);
  const [history, setHistory] = useState<History>(() => {
    const fresh = startHistory();
    // 前に開いていたときの記録があれば、引き継ぐ（決1）。
    // 図面がそのまま（最後に知らせた図面と同じ）なら、記録をそのまま使う。
    // ほかの画面にいるあいだに図面が変わった（時間のかかる処理が終わった・入力に書き戻した）ときは、その前の図面まで戻れるようにする
    if (keptHistory && initialDoc) {
      if (keptHistory.present === initialDoc) return keptHistory;
      if (keptHistory.past.length > 0) return { past: pushPast(keptHistory.past, keptHistory.present), present: fresh.present, future: [] };
    }
    return fresh;
  });
  function startHistory(): History {
    // 手で直していない図面は、いつでも回答から作り直してよい。手で直したものは、手で直した内容を残したまま、回答が変わっていれば、作り直す（下の useEffect）。
    // 開くときの手順（古い形の記号を新しい形に直す・整える など）は、openSavedDoc にまとめてある（古い案件の検査と同じ手順）
    const { doc, upgraded } = openSavedDoc(generated, initialDoc);
    if (upgraded) onWireUpgraded.current = true;
    return { past: [], present: doc, future: [] };
  }
  // 「操作を戻す」の記録を、App に預ける（タブを移って戻ったときに、引き継ぐ）
  useEffect(() => {
    onHistory?.(history);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history]);
  /** 選んでいる要素（複数のこともある） */
  const [selection, setSelection] = useState<string[]>([]);
  /** 1つだけ選んでいるときの、その要素のid（右の「選んだもの」の欄などは、1つのときだけ出す） */
  const selectedId = selection.length === 1 ? selection[0]! : null;
  const setSelectedId = useCallback((id: string | null) => setSelection(id ? [id] : []), []);
  const [zoom, setZoom] = useState(1);
  /** 拡大・縮小のボタンは、図面を見ている枠の真ん中を中心に、拡大・縮小する（DrawingCanvas が窓口を入れる） */
  const zoomApi = useRef<((next: number, at?: { x: number; y: number }) => void) | null>(null);
  /** 図面の中の範囲を、画面に入れる窓口（DrawingCanvas が入れる） */
  const revealApi = useRef<((box: { x0: number; y0: number; x1: number; y1: number }) => void) | null>(null);
  /** 足した記号を、描き直しが終わってから、画面に入れる（図面が広がるので、描き直す前には測れない） */
  const revealSoon = (box: { x0: number; y0: number; x1: number; y1: number }) =>
    requestAnimationFrame(() => requestAnimationFrame(() => revealApi.current?.(box)));
  const stepZoom = (delta: number) => {
    const next = Math.round(Math.max(0.4, Math.min(3, zoom + delta)) * 100) / 100;
    if (zoomApi.current) zoomApi.current(next);
    else setZoom(next);
  };
  /** 「区分開閉器」リスト（完成形のセット。第20弾 項目6）は、記号の分類ではないので、別の値で表す */
  const [paletteCategory, setPaletteCategory] = useState<SymbolCategory | typeof SET_LIST>('switchgear');
  const [setNote, setSetNote] = useState<string | null>(null);
  const [mode, setMode] = useState<'select' | 'wire' | 'cross' | 'ground' | 'area' | 'dot' | 'arrow' | 'link' | 'fan'>('select');
  /** 結線で、クリックして選んだ記号（最初が元の記号、2つ目から下の機器。クリックした順） */
  const [fanPicks, setFanPicks] = useState<string[]>([]);
  const [fanNote, setFanNote] = useState<string | null>(null);
  /** 赤い枠を描くときの種類（停電範囲・充電範囲・印加範囲）。最初に入れる文字と、斜線の有無が決まる */
  const [areaKind, setAreaKind] = useState<string>(AREA_KINDS[0]!.id);
  /** 渡り線を引くときの形（直線／ゆるい弧／普通の弧／すごく丸い弧） */
  const [linkShape, setLinkShape] = useState<LinkShape>('normal');
  /** 開放の×印を付けるときの大きさ（小・中・大） */
  const [crossSize, setCrossSize_] = useState<CrossSize>('M');
  /** 接地のマークの大きさ（これから置くもの。中・大） */
  const [groundSize, setGroundSize] = useState<GroundSize>('M');
  /** 線を引くときの種類（false＝実線、true＝点線）。埋設ケーブル・TCなどは点線 */
  const [wireDashed, setWireDashed] = useState(false);
  /** 「線を引く」の、実線・点線の窓の位置。動かした位置を覚えておく（次に開くときも、同じ位置） */
  const [wireWinPos, setWireWinPos] = useState<Pos | null>(null);
  /** 文字の設定の窓の位置（動かしたあとも、覚えておく） */
  const [textWinPos, setTextWinPos] = useState<Pos | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement>(null);
  /** 用紙のまま（図枠つき）で見るか。印刷の見た目をそのまま確かめられる */
  const [sheetView, setSheetView] = useState(false);
  /**
   * 指で操作する端末（スマホ・タブレット）では、図面タブを開いた直後は「見るだけ」。
   * 「編集を開始」を押すと編集でき（同じボタンが、「編集を終了」に変わる）、「編集を終了」で見るだけに戻る（パソコンは、いつも編集できる）
   */
  const touchDevice = useTouchDevice();
  const [editing, setEditing] = useState(false);
  /** 「選びに加える」（指で操作する端末で、記号を2つ以上選ぶ）が入っているか。決3 */
  const [multiPick, setMultiPick] = useState(false);
  // ほかの人が編集中のときは、いつも見るだけ（「編集を開始」も出さない。拡大・印刷はできる。決6）
  const viewOnly = lockedView || (touchDevice && !editing);
  /**
   * 「編集を開始」を押す前に、記号・線を触ったときの吹き出し（第23弾 項目8）。
   * 6秒のうちに2回触ったら（編集しようとしていると思われるとき）、触った場所に、3秒だけ出す。なぞる・拡大縮小では出さない
   */
  const [editTip, setEditTip] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const tipTaps = useRef<number[]>([]);
  const tipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onViewOnlyTap = (x: number, y: number) => {
    const now = Date.now();
    tipTaps.current = [...tipTaps.current.filter((t0) => now - t0 < EDIT_TIP_WINDOW_MS), now];
    if (tipTaps.current.length < EDIT_TIP_TAPS) return;
    tipTaps.current = [];
    // 画面の端で触っても、吹き出しが画面からはみ出さないように、横は内側に寄せる。上の端に近いときは、指の下に出す
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const half = Math.min(vw * 0.4, 160) + 8;
    setEditTip({ x: Math.max(half, Math.min(vw - half, x)), y, below: y < 110 });
    if (tipTimer.current) clearTimeout(tipTimer.current);
    tipTimer.current = setTimeout(() => setEditTip(null), EDIT_TIP_SHOW_MS);
  };
  useEffect(() => () => {
    if (tipTimer.current) clearTimeout(tipTimer.current);
  }, []);
  // 編集を始めたら、吹き出しは消す
  useEffect(() => {
    if (!viewOnly) setEditTip(null);
  }, [viewOnly]);
  /**
   * いま見ている・編集しているレイヤー。null は単線結線図。
   * 図面を開くたびに、必ず単線結線図から始まる（誤って、別のレイヤーを編集しないように）。保存はしない
   */
  const [activeLayer, setActiveLayer] = useState<string | null>(null);
  /**
   * レイヤーごとの、「操作を戻す」の履歴（元の図面の履歴とは別。切り替えても残る。画面を閉じる・開き直すと消える）。
   * 各レイヤーに置いたものの、昔の状態を覚えておく
   */
  const [layerHist, setLayerHist] = useState<Record<string, { past: LayerItem[][]; future: LayerItem[][] }>>({});
  const { ask, input, pick } = useDialogs();
  /** スマホ（幅の狭い画面）で、ほかの操作のボタン列・記号パレットを開いているか */
  const [moreOpen, setMoreOpen] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  /** 右の「記号を追加・差し替え」の枠の幅（ドラッグで変える。画面を開いているあいだは覚えている） */
  const [sideW, setSideW] = useState(rememberedSideWidth);
  /** スマホの「記号を追加」の枠（下から出る枠）の高さ（画面の高さに対する%）。つまみで変えて、覚える */
  const [sheetPct, setSheetPct] = useState(rememberedSheetPct);
  /** 「結線を整える」で直しきれなかったところ */
  const [issues, setIssues] = useState<Issue[] | null>(null);
  /** 印刷前の確認で「戻って直す」を押したときの、直すところ（帯に一覧で出す。決2） */
  const [printFix, setPrintFix] = useState<PrintCheck | null>(null);
  /** 直すところの1件を押したとき：その場所を選んで、画面に入れる */
  const focusAt = (x: number, y: number, itemId?: string) => {
    if (itemId && docRef.current.items.some((i) => i.id === itemId)) setSelection([itemId]);
    revealSoon({ x0: x - 40, y0: y - 40, x1: x + 40, y1: y + 40 });
  };
  const [tidyNote, setTidyNote] = useState<string | null>(null);
  /** 「レイアウトを縮小」で、これ以上縮められないときの知らせ */
  const [layoutNote, setLayoutNote] = useState<string | null>(null);
  /** 入力内容が変わって、手で直した図面を作り直したときの知らせ（「操作を戻す」で元に戻せる） */
  const [rebuiltNote, setRebuiltNote] = useState<{ kept: boolean; dormant: number; overlaps: number; overlapIds: string[]; alignedIds: string[]; lost: boolean } | null>(null);
  /** 高圧ケーブルの途中に、ZCT 以外をつなごうとして、断ったときの知らせ（第18弾 D） */
  const [cableNote, setCableNote] = useState<string | null>(null);
  /** 開いた図面に、すでに、高圧ケーブルの途中へのつなぎがあるとき、その場所（赤い印を出す）。知らせを閉じると消える */
  const [cableAlert, setCableAlert] = useState<Issue[] | null>(null);
  /** 直前に矢印キーで動かした要素と時刻（続けて押したときに、操作を1つにまとめる） */
  const lastArrow = useRef<{ id: string; at: number } | null>(null);
  /** 直前の、まとめられる操作（文字の大きさのつまみを動かし続けるなど）の種類と時刻 */
  const lastEdit = useRef<{ key: string; at: number } | null>(null);

  const doc = history.present;
  const docRef = useRef(doc);
  docRef.current = doc;
  /** 選んでいるレイヤー（消されて無いときは、単線結線図） */
  const activeId = activeLayer !== null && layerTitle(doc, activeLayer) !== null ? activeLayer : null;
  /** レイヤーを選んでいるあいだは、元の図面を動かせない（そのレイヤーに置いたものだけを、変えられる） */
  const locked = activeId !== null;
  /** 元の図面を編集できない状態（印刷プレビュー中、または、レイヤーを選んでいるとき） */
  const frozen = sheetView || locked || viewOnly;
  /**
   * 画面と印刷に出す図面。レイヤーを選んでいるときは、元の図面に、そのレイヤーに置いた文字を重ねる
   * （元の図面と同じ描き方・同じ大きさの計算で扱うため、図面の文字の形にして渡す）。
   */
  const layerDocItems = useMemo(() => (activeId !== null ? layerItemsAsDocItems(doc, activeId) : []), [doc, activeId]);
  const { settings: displaySettings } = useSettings();
  const showRelayNames = displaySettings.relayNames;
  const viewDoc = useMemo<Doc>(() => {
    const base = layerDocItems.length > 0 ? { ...doc, items: [...doc.items, ...layerDocItems] } : doc;
    // 設定で「継電器の名前を表示」のとき、名前の文字を足した図面にする（保存する図面は変えない）
    return withRelayNames(base, showRelayNames);
  }, [doc, layerDocItems, showRelayNames]);
  /**
   * 印刷する図面（印刷プレビューも、この図面）。継電器の名前は、作るときに記号の意味を分かりやすくするための、画面の補助なので、
   * 標準では印刷しない。名前を表示している人が、印刷の前に「印刷する」を選んだときだけ、名前を入れて印刷する（利用者が決めた）
   */
  const [printRelay, setPrintRelay] = useState(false);
  const printDoc = useMemo<Doc>(() => {
    const base = layerDocItems.length > 0 ? { ...doc, items: [...doc.items, ...layerDocItems] } : doc;
    return withRelayNames(base, showRelayNames && printRelay);
  }, [doc, layerDocItems, showRelayNames, printRelay]);
  /** レイヤーに付けた赤い×印（付けた開閉器が図面にあるもの） */
  const layerCrosses = useMemo(() => (activeId !== null ? resolveCrosses(doc, activeId) : []), [doc, activeId]);
  /** レイヤーに置いた赤い接地のマーク */
  const layerGrounds = useMemo(() => (activeId !== null ? resolveGrounds(doc, activeId) : []), [doc, activeId]);
  const sheetGrounds = useMemo(() => sheetGroundsOf(layerGrounds), [layerGrounds]);
  const selectedGround = locked ? (layerGrounds.find((g) => g.id === selectedId) ?? null) : null;
  /** レイヤーに置いた赤い枠 */
  const layerAreas = useMemo(() => (activeId !== null ? resolveAreas(doc, activeId) : []), [doc, activeId]);
  const sheetAreas = useMemo(() => sheetAreasOf(layerAreas), [layerAreas]);
  const selectedArea = locked ? (layerAreas.find((a) => a.id === selectedId) ?? null) : null;
  /** レイヤーに置いた赤い丸い点と、印加点の矢印 */
  const layerDots = useMemo(() => (activeId !== null ? resolveDots(doc, activeId) : []), [doc, activeId]);
  /** レイヤーに置いた渡り線 */
  const layerLinks = useMemo(() => (activeId !== null ? resolveLinks(doc, activeId) : []), [doc, activeId]);
  const selectedLink = locked ? (layerLinks.find((k) => k.id === selectedId) ?? null) : null;
  const layerArrows = useMemo(() => (activeId !== null ? resolveArrows(doc, activeId) : []), [doc, activeId]);
  const sheetPoints = useMemo(() => sheetPointsOf(layerDots, layerArrows, layerLinks), [layerDots, layerArrows, layerLinks]);
  const selectedDot = locked ? (layerDots.find((d) => d.id === selectedId) ?? null) : null;
  const selectedArrow = locked ? (layerArrows.find((a) => a.id === selectedId) ?? null) : null;
  const sheetCrosses = useMemo(() => sheetCrossesOf(layerCrosses), [layerCrosses]);
  /** レイヤーを選んでいるときに、触れるもの（そのレイヤーに置いたもの）の id */
  const activeIds = useMemo(() => new Set([...layerDocItems.map((i) => i.id), ...layerCrosses.map((c) => c.id), ...layerGrounds.map((g) => g.id), ...layerAreas.map((a) => a.id), ...layerDots.map((d) => d.id), ...layerArrows.map((a) => a.id), ...layerLinks.map((k) => k.id)]), [layerDocItems, layerCrosses, layerGrounds, layerAreas, layerDots, layerArrows, layerLinks]);
  const selectedCross = locked ? (layerCrosses.find((c) => c.id === selectedId) ?? null) : null;
  const sheetTitle = {
    site: String(answers.customerNameForTitleBlock ?? answers.siteName ?? ''),
    // レイヤーを選んでいるときは、タイトルの「図面名称」の部分だけが、そのレイヤーの名前になる（事業場名などは、そのまま）
    name: activeId !== null ? (layerTitle(doc, activeId) ?? '') : resolveDrawingName(answers),
    // 右下は常に社名（作成者や図面番号は図面に入れない方針）
    footer: COMPANY_NAME,
  };
  const selected = viewDoc.items.find((i) => i.id === selectedId && (!locked || activeIds.has(i.id))) ?? null;
  /** 印刷・保存用の1枚のSVG（図枠と表題欄つき） */
  // 向きは、利用者が選んだもの（なければ、図面の形に合わせた自動の判定）。
  // 図面を描く台紙の大きさ（A4・A3）は、図面の大きさで内部的に決まる（画面には出さない。実際の用紙は、印刷の設定画面で選ぶ）
  const auto = useMemo(() => chooseSheet(printDoc, sheetTitle), [printDoc, sheetTitle.site, sheetTitle.name, sheetTitle.footer]);
  // 向きは、元の図面と、レイヤーごとに別々に決める
  const wantOrientation = activeId !== null ? layerOf(doc, activeId)?.orientation : doc.orientation;
  const chosen = useMemo(
    () => (wantOrientation ? chooseSheet(printDoc, sheetTitle, wantOrientation) : auto),
    [printDoc, auto, wantOrientation, sheetTitle.site, sheetTitle.name, sheetTitle.footer],
  );
  const paper: PaperSize = chosen.paper;
  const orientation: Orientation = chosen.orientation;
  const sheetSvg = useMemo(
    () => buildSheetSvg(printDoc, sheetTitle, paper, orientation, sheetCrosses, sheetGrounds, sheetAreas, sheetPoints),
    [printDoc, sheetCrosses, sheetGrounds, sheetAreas, sheetPoints, sheetTitle.site, sheetTitle.name, sheetTitle.footer, paper, orientation],
  );
  /** 図面を描く台紙の縦横の比（印刷プレビューの形）。実際の用紙の大きさは、印刷の設定画面で決まる */
  const sheetMm = sheetSize(paper, orientation);
  /** 表題まわりの高さ。事業場名称が長くて2行になると高くなり、そのぶん図面を少し縮めて収める */
  const titleH = layoutTitle(sheetTitle, sheetMm.w, SHEET_MARGIN).titleH;

  const selectedSymbol = selected?.kind === 'symbol' ? (selected as DocSymbol) : null;
  /**
   * 「記号を追加」で、いま足したばかりの記号。足した記号は選んだ状態になるが、続けて一覧を押したときは、差し替えではなく、もう1つ足す
   * （以前は、2つ目を押すと、1つ目が差し替わっていた。最終デバッグ第3回 ユ3）。図面の上で記号を選び直すと、ふつうの差し替えに戻る
   */
  const justAdded = useRef<string | null>(null);
  useEffect(() => {
    if (selection.length !== 1 || selection[0] !== justAdded.current) justAdded.current = null;
  }, [selection]);
  const replaceTarget = selectedSymbol && selectedSymbol.id !== justAdded.current ? selectedSymbol : null;

  const apply = useCallback(
    (next: Doc) => {
      // 手で直した印を付ける。どの回答から作った図面かは、そのまま持ち越す。結線の線は、いまの記号の位置に合わせて引き直す
      const stamped: Doc = { ...refreshFans(dedupeIds(next)), edited: true, basis: doc.basis };
      setHistory((h) => commit(h, stamped));
      onDocChange?.(stamped);
    },
    [onDocChange, doc.basis],
  );

  /**
   * アプリが自分で整えた結果を入れる（「結線を整える」・用紙の設定）。
   *
   * これは利用者が手で描き変えたわけではないので、**「手で直した」印は付けない**。
   * 付けてしまうと、そのあとヒアリングの回答を変えても図面が作り直されなくなり、
   * 「ケーブルの長さに『約』を付けたのに図面が変わらない」といったことが起きる。
   */
  const applyAuto = useCallback(
    (next: Doc) => {
      const stamped: Doc = { ...dedupeIds(next), edited: doc.edited, basis: doc.basis };
      setHistory((h) => commit(h, stamped));
      onDocChange?.(stamped);
    },
    [onDocChange, doc.edited, doc.basis],
  );

  /**
   * レイヤーを足す・名前を変える・消す・向きを決める。
   * 元の図面を手で直したわけではないので「手で直した」印は付けず、「操作を戻す」の履歴にも入れない
   * （履歴は元の図面だけのもの。戻したとき、レイヤーは、いまのものを引き継ぐ）。
   */
  const applyLayers = useCallback(
    (next: Doc) => {
      const stamped: Doc = { ...next, edited: doc.edited, basis: doc.basis };
      setHistory((h) => ({ ...h, present: stamped }));
      onDocChange?.(stamped);
    },
    [onDocChange, doc.edited, doc.basis],
  );

  /** 操作を戻す／進める（元の図面だけ。レイヤーは、いまのものを引き継ぐ） */
  const stepHistory = (kind: 'undo' | 'redo') =>
    setHistory((h) => {
      const n = kind === 'undo' ? undo(h) : redo(h);
      const present = carryLayers(n.present, h.present);
      onDocChange?.(present);
      return { ...n, present };
    });

  /** レイヤーを切り替える。選んでいた要素や、線を引くモードは、いったんやめる */
  /** 「元の図面が変わっています」を、もう知らせたレイヤー（開くたびに出さないため） */
  const reviewShown = useRef(new Set<string>());
  /**
   * 印刷する。その前に、残っている点（未入力の必須項目・図面の点検・入力画面の注意・責任分界点の位置が未設定）を点検して、
   * 1つでもあれば、まとめて知らせて、確認する（印刷を止めるのではなく、確認だけ。最初に選ばれているのは「戻って直す」）。
   * 何も無ければ、確認を出さず、そのまま印刷画面を開く（最終デバッグ 使11・提1。以前は、責任分界点の位置が未設定のときだけ確認していた）
   */
  const printNow = async () => {
    const c = printCheck(answers, doc, paper, orientation, titleH);
    if (hasPrintProblems(c)) {
      const lines = [t('print.check.intro')];
      if (c.missingCount > 0) lines.push(t('print.check.missing', { n: c.missingCount, examples: c.missingLabels.slice(0, 3).map((l) => tx(l)).join('、') }));
      if (c.issues.length > 0) {
        const counts = new Map<IssueKind, number>();
        for (const i of c.issues) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1);
        const list = [...counts].map(([k, n]) => t('editor.issueCount', { label: issueLabel(k), n })).join(' / ');
        lines.push(t('print.check.issues', { n: c.issues.length, list }));
      }
      if (c.notices.length > 0) {
        const first = tx(c.notices[0]!);
        lines.push(t('print.check.notices', { n: c.notices.length, example: first.length > 40 ? `${first.slice(0, 40)}…` : first }));
      }
      if (c.boundaryUnset) lines.push(t('print.check.boundary'));
      if (c.unconnected > 0) lines.push(t('print.check.unconnected', { n: c.unconnected }));
      lines.push(t('print.check.ask'));
      if (!(await ask({ title: t('print.check.title'), message: lines, confirmLabel: t('print.check.go'), cancelLabel: t('print.check.back') }))) {
        // 「戻って直す」：直すところを、図面の上の帯に一覧で出し、図面には赤い印を出す（押すと、その場所へ移る。決2）
        setPrintFix(c);
        setIssues(c.issues.length > 0 ? c.issues : null);
        setTidyNote(null);
        // 印刷プレビューのままだと、赤い印が出ず、直せない。プレビューを閉じて、図面に戻す（最終デバッグ第3回 ユ6）
        setSheetView(false);
        return;
      }
    }
    setPrintFix(null);
    // 継電器の名前を表示している人には、名前も印刷するかを聞く（最初は「印刷しない」。標準では印刷しない文字であることを添える）
    if (showRelayNames) {
      const r = await pick({
        title: t('print.relay.title'),
        message: [t('print.relay.msg1'), t('print.relay.msg2')],
        options: [{ id: 'relay', label: t('print.relay.opt') }],
        confirmLabel: t('print.relay.go'),
      });
      if (r === null) return;
      if (r.includes('relay')) flushSync(() => setPrintRelay(true));
    }
    window.print();
    setPrintRelay(false);
  };
  const selectLayer = (id: string | null) => {
    // 元の図面が変わっていて、まだ確認していないレイヤーを開くとき：一度だけ、知らせる（帯は、「確認した」を押すまで残る）
    if (id !== null && !viewOnly && layerNeedsReview(docRef.current, id)) {
      const key = `${id}:${layerOf(docRef.current, id)?.seen ?? ''}`;
      if (!reviewShown.current.has(key)) {
        reviewShown.current.add(key);
        void ask({ title: t('layer.review.title'), message: [t('layer.review.popup'), t('layer.review.popupHint')], confirmLabel: t('layer.review.confirm'), cancelLabel: t('layer.review.later') }).then((ok) => {
          if (ok) applyLayers(confirmLayerReview(docRef.current, id));
        });
      }
    }
    setActiveLayer(id);
    setSelection([]);
    setMode('select');
    setLayerNote(null);
  };

  /** 同じ種類の操作が、短い間に続いているか（続いていれば、「操作を戻す」では1つにまとめて戻す） */
  const isMerged = (key: string | undefined): boolean => {
    if (key === undefined) {
      lastEdit.current = null;
      return false;
    }
    const now = Date.now();
    const last = lastEdit.current;
    lastEdit.current = { key, at: now };
    return !!last && last.key === key && now - last.at < ARROW_MERGE_MS;
  };
  /** 元の図面の文字の大きさのように、続けて変える操作は、まとめて1回の操作にする */
  const applyMerged = (next: Doc, key: string) => {
    if (isMerged(key)) {
      const stamped: Doc = { ...next, edited: true, basis: doc.basis };
      setHistory((h) => ({ ...h, present: stamped }));
      onDocChange?.(stamped);
    } else apply(next);
  };

  /* ---- レイヤーに置いたものの編集（レイヤーごとに、「操作を戻す」の履歴を持つ） ---- */

  /** 置いたものを入れ替える。merge が true のときは、直前の操作と1つにまとめる（矢印キーで続けて動かすとき） */
  const commitLayer = (layerId: string, items: LayerItem[], merge = false) => {
    const cur = layerOf(docRef.current, layerId)?.items ?? [];
    setLayerHist((h) => {
      const e = h[layerId] ?? { past: [], future: [] };
      return { ...h, [layerId]: { past: merge ? e.past : pushPast(e.past, cur), future: [] } };
    });
    applyLayers(setLayerItems(docRef.current, layerId, items));
  };
  /** 動かす・文字を変える・消す、など、レイヤーの置いたものを変える操作を、履歴に残して行う */
  const editLayer = (change: (d: Doc) => Doc, mergeKey?: string) => {
    if (activeId === null) return;
    const next = change(docRef.current);
    commitLayer(activeId, layerOf(next, activeId)?.items ?? [], isMerged(mergeKey));
  };
  const stepLayer = (kind: 'undo' | 'redo') => {
    if (activeId === null) return;
    const e = layerHist[activeId];
    const cur = layerOf(doc, activeId)?.items ?? [];
    if (!e) return;
    if (kind === 'undo' && e.past.length > 0) {
      setLayerHist({ ...layerHist, [activeId]: { past: e.past.slice(0, -1), future: [cur, ...e.future] } });
      applyLayers(setLayerItems(doc, activeId, e.past[e.past.length - 1]!));
    } else if (kind === 'redo' && e.future.length > 0) {
      setLayerHist({ ...layerHist, [activeId]: { past: pushPast(e.past, cur), future: e.future.slice(1) } });
      applyLayers(setLayerItems(doc, activeId, e.future[0]!));
    } else return;
    setSelection([]);
  };
  const layerEntry = activeId !== null ? layerHist[activeId] : undefined;
  const canUndo = locked ? (layerEntry?.past.length ?? 0) > 0 : history.past.length > 0;
  const canRedo = locked ? (layerEntry?.future.length ?? 0) > 0 : history.future.length > 0;
  /** レイヤーに文字を足す（上限を超えるときは、知らせるだけ） */
  const [layerNote, setLayerNote] = useState<string | null>(null);
  const addLayerTextHere = () => {
    if (activeId === null) return;
    if (!canAddLayerText(docRef.current, activeId)) {
      setLayerNote(t('layer.itemLimit', { n: MAX_LAYER_ITEMS_PER_KIND }));
      return;
    }
    setLayerNote(null);
    const b = docBounds(docRef.current);
    const r = addLayerText(docRef.current, activeId, (b.x0 + b.x1) / 2, b.y1 + 40, '注記');
    if (!r) return;
    commitLayer(activeId, layerOf(r.doc, activeId)?.items ?? []);
    setSelectedId(r.id);
  };

  /** 開閉器をクリックしたとき：×印を付ける。すでに付いていれば、外す */
  const toggleCross = (symbolId: string) => {
    if (activeId === null) return;
    const d0 = docRef.current;
    const sym = d0.items.find((i) => i.kind === 'symbol' && i.id === symbolId);
    if (!sym || sym.kind !== 'symbol' || !canMark(sym)) {
      setLayerNote(t('cross.notSwitch'));
      return;
    }
    setLayerNote(null);
    const existing = crossOn(d0, activeId, symbolId);
    if (existing) {
      editLayer((d) => removeLayerItems(d, activeId, [existing.id]));
      setSelection([]);
      return;
    }
    if (!canAddLayerCross(d0, activeId)) {
      setLayerNote(t('layer.itemLimit.cross', { n: MAX_LAYER_ITEMS_PER_KIND }));
      return;
    }
    const r = addLayerCross(d0, activeId, symbolId, crossSize);
    if (r) commitLayer(activeId, layerOf(r.doc, activeId)?.items ?? []);
  };

  /** 母線（横の線）の途中に×印を付ける（クリックした位置。選んでいる大きさ。第13弾 項目31） */
  const addCrossOnWire = (wireId: string, x: number) => {
    if (activeId === null) return;
    const d0 = docRef.current;
    if (!canAddLayerCross(d0, activeId)) {
      setLayerNote(t('layer.itemLimit.cross', { n: MAX_LAYER_ITEMS_PER_KIND }));
      return;
    }
    setLayerNote(null);
    const r = addLayerCrossOnWire(d0, activeId, wireId, x, crossSize);
    if (r) commitLayer(activeId, layerOf(r.doc, activeId)?.items ?? []);
  };

  /** 赤い枠を置く（ドラッグで描いた四角と、選んでいる種類） */
  const addArea = (rect: AreaRect) => {
    if (activeId === null) return;
    const d0 = docRef.current;
    if (!canAddLayerArea(d0, activeId)) {
      setLayerNote(t('layer.itemLimit.area', { n: MAX_LAYER_ITEMS_PER_KIND }));
      return;
    }
    setLayerNote(null);
    const r = addLayerArea(d0, activeId, rect, areaKind);
    if (!r) return;
    commitLayer(activeId, layerOf(r.doc, activeId)?.items ?? []);
    setSelectedId(r.id);
  };

  /** 赤い丸い点を置く（線の途中・接続点の近くなら吸い付く。Alt キーで吸い付きを切れる） */
  const addDot = (x: number, y: number, free: boolean) => {
    if (activeId === null) return;
    const d0 = docRef.current;
    if (!canAddLayerDot(d0, activeId)) {
      setLayerNote(t('layer.itemLimit.dot', { n: MAX_LAYER_ITEMS_PER_KIND }));
      return;
    }
    setLayerNote(null);
    const r = addLayerDot(d0, activeId, x, y, free);
    if (!r) return;
    commitLayer(activeId, layerOf(r.doc, activeId)?.items ?? []);
    setSelectedId(r.id);
  };

  /** 点から点へ、渡り線を引く（同じ2つの点を結ぶ線が、すでにあるときは、その線を選ぶ） */
  const addLink = (from: string, to: string) => {
    if (activeId === null) return;
    const d0 = docRef.current;
    const have = linkBetween(d0, activeId, from, to);
    if (have) {
      setLayerNote(t('link.exists'));
      setSelectedId(have.id);
      return;
    }
    if (!canAddLayerLink(d0, activeId)) {
      setLayerNote(t('layer.itemLimit.link', { n: MAX_LAYER_ITEMS_PER_KIND }));
      return;
    }
    setLayerNote(null);
    const r = addLayerLink(d0, activeId, from, to, linkShape);
    if (!r) return;
    commitLayer(activeId, layerOf(r.doc, activeId)?.items ?? []);
    setSelectedId(r.id);
  };

  /** 丸い点に、印加点の矢印を付ける（1つの点に1本まで。すでにあれば、その矢印を選ぶ） */
  const addArrowTo = (dotId: string, shape?: { dir: ArrowDir; len: number }) => {
    if (activeId === null) return;
    const d0 = docRef.current;
    const have = arrowOn(d0, activeId, dotId);
    if (have) {
      setLayerNote(t('arrow.exists'));
      setSelectedId(have.id);
      return;
    }
    if (!canAddLayerArrow(d0, activeId)) {
      setLayerNote(t('layer.itemLimit.arrow', { n: MAX_LAYER_ITEMS_PER_KIND }));
      return;
    }
    setLayerNote(null);
    const r = addLayerArrow(d0, activeId, dotId, shape);
    if (!r) return;
    commitLayer(activeId, layerOf(r.doc, activeId)?.items ?? []);
    setSelectedId(r.id);
  };

  /** 接地のマークを置く（つなぐ場所と、マークを置く場所＝縦の線の先） */
  const addGround = (anchor: GroundAnchor, tx: number, ty: number) => {
    if (activeId === null) return;
    const d0 = docRef.current;
    if (!canAddLayerGround(d0, activeId)) {
      setLayerNote(t('layer.itemLimit.ground', { n: MAX_LAYER_ITEMS_PER_KIND }));
      return;
    }
    setLayerNote(null);
    const r = addLayerGround(d0, activeId, anchor, tx, ty, groundSize);
    if (!r) return;
    commitLayer(activeId, layerOf(r.doc, activeId)?.items ?? []);
    setSelectedId(r.id);
  };

  const addLayerFlow = async () => {
    const name = await input({
      title: t('layer.add.title'),
      message: [t('layer.add.help', { n: MAX_CUSTOM_LAYERS })],
      confirmLabel: t('layer.add.ok'),
      validate: (v) => {
        const p = layerNameProblem(docRef.current, v);
        return p ? t(p) : null;
      },
    });
    if (name === null) return;
    const r = addLayer(docRef.current, name);
    if (!r) return;
    applyLayers(r.doc);
    selectLayer(r.id);
  };
  const renameLayerFlow = async (id: string) => {
    const cur = layerTitle(docRef.current, id) ?? '';
    const name = await input({
      title: t('layer.rename.title'),
      defaultValue: cur,
      validate: (v) => {
        const p = layerNameProblem(docRef.current, v, id);
        return p ? t(p) : null;
      },
    });
    if (name === null) return;
    const next = renameLayer(docRef.current, id, name);
    if (next) applyLayers(next);
  };
  const removeLayerFlow = async (id: string) => {
    const cur = layerTitle(docRef.current, id) ?? '';
    if (!(await ask({ title: t('layer.remove.title'), message: [t('layer.remove.confirm', { name: cur })], confirmLabel: t('layer.remove'), danger: true }))) return;
    const next = removeLayer(docRef.current, id);
    if (!next) return;
    applyLayers(next);
    setLayerHist(({ [id]: _gone, ...rest }) => rest);
    if (activeLayer === id) selectLayer(null);
  };

  /**
   * ヒアリングの回答から作り直す。手で直した内容は、自動で作った図面の上に重ねて、残す
   * （直前の図面は履歴に残るので、「操作を戻す」で戻せる）。
   * 手で直した内容を取り出せない古い図面（自動で作った図面の控えが無いもの）は、残せない。
   */
  const regenerate = (auto = false) => {
    const legacy = doc.edited === true && !doc.base;
    const { doc: fresh, report } = legacy ? { doc: generated, report: { kept: false, dormant: 0, overlaps: 0, overlapIds: [], alignedIds: [] } } : rebuildWithOverrides(generated, doc);
    // 印刷の向きとレイヤーは、作り直しても、引き継ぐ
    const withOrientation: Doc = carryOver(fresh, doc);
    setHistory((h) => commit(h, withOrientation));
    onDocChange?.(withOrientation, auto);
    setSelection([]);
    return { ...report, lost: legacy };
  };

  /** 時間のかかる処理（結線を整える・縮小・拡大）を、別の流れで始める。押したらすぐ、画面の中央に「しばらくお待ちください」が出る */
  const startHeavy = (kind: HeavyKind) => heavy.start({ kind, doc, paper, orientation, titleH });

  /**
   * 処理が終わったときの、図面への反映と知らせ（この画面を開いているとき）。
   * ほかの画面を見ているあいだに終わったときは、App が図面に反映して、吹き出しで知らせる（useHeavyJob.tsx）。
   */
  const onHeavyDone = (_req: HeavyRequest, res: HeavyResult) => {
    if (res.kind === 'tidy') {
      const r = res.result;
      applyAuto(r.doc);
      const done = Object.entries(r.fixed)
        .filter(([, n]) => n > 0)
        .map(([k, n]) => t('editor.issueCount', { label: issueLabel(k as IssueKind), n }));
      setIssues(r.issues);
      setTidyNote(done.length > 0 ? t('editor.tidyDone', { list: done.join(' / ') }) : t('editor.tidyNone'));
    } else if (res.kind === 'shrink') {
      setTidyNote(null);
      setIssues(null);
      if (!res.result.changed) {
        setLayoutNote(t('editor.layoutLimit'));
        return;
      }
      setLayoutNote(null);
      apply(res.result.doc);
    } else {
      setTidyNote(null);
      setIssues(null);
      setLayoutNote(null);
      if (res.result.changed) apply(res.result.doc);
    }
  };
  useEffect(() => {
    heavy.bind(onHeavyDone);
    return () => heavy.bind(null);
  });

  useEffect(() => {
    if (onWireUpgraded.current) setSetNote(t('editor.onWireUpgraded'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 図面を開いたとき、高圧ケーブルの途中に、ZCT 以外がつながっていないか見て、あれば、赤い印と知らせを出す（動かさない）（第18弾 D） */
  useEffect(() => {
    const vs = cableViolations(doc);
    setCableAlert(vs.length > 0 ? vs.map((v) => ({ kind: 'cableMid' as const, message: '', x: v.x, y: v.y, itemId: v.itemId })) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 入力内容が変わったら、ボタンを押さなくても、自動で図面に反映する。
   * （どの回答から作った図面かは、Doc.basis に覚えてある。違っていたら、いまの回答で作り直す）
   * 手で直した図面のときは、作り直したことを知らせる（「操作を戻す」で、元の図面に戻せる）。
   * 動くのは、この画面を開いたときと、回答が変わったときだけ。「操作を戻す」で古い図面に戻したときは、
   * 戻した図面をそのまま見せる（すぐに作り直さない）。
   */
  /** 図面を開いてから、まだ一度も、回答から作り直していないか */
  const firstRebuild = useRef(true);
  useEffect(() => {
    if (doc.basis === undefined || doc.basis === basis) {
      firstRebuild.current = false;
      return;
    }
    const edited = doc.edited === true;
    // 図面を開いた直後の作り直しは、自動（回答が変わっていれば、回答の変更で、すでに未保存の印が付いている）
    const r = regenerate(firstRebuild.current);
    firstRebuild.current = false;
    if (edited) setRebuiltNote(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basis]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 印刷プレビュー中と、レイヤーを選んでいるあいだは、元の図面を編集できない（Delete や 元に戻す のキーも効かせない）
      if (sheetView || viewOnly) return;
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
      if (locked && activeId !== null) {
        // レイヤーを選んでいるあいだは、そのレイヤーに置いたものだけを、戻す・消す・動かす
        if (e.key === 'Escape' && (mode === 'cross' || mode === 'ground' || mode === 'area' || mode === 'dot' || mode === 'arrow' || mode === 'link') && !e.isComposing) {
          e.preventDefault();
          setMode('select');
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          stepLayer(e.shiftKey ? 'redo' : 'undo');
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          // Windows でおなじみの「やり直し」（Ctrl+Y）。最終デバッグ第3回 ユ25
          e.preventDefault();
          stepLayer('redo');
        } else if ((e.key === 'Delete' || e.key === 'Backspace') && selection.length > 0) {
          e.preventDefault();
          editLayer((d) => removeLayerItems(d, activeId, selection));
          setSelection([]);
        } else if (selection.length > 0 && mode === 'select' && !e.ctrlKey && !e.metaKey && !e.altKey && e.key in ARROW_MOVE) {
          e.preventDefault();
          // 文字は動かし、×印は、付けた開閉器の中央からずらす
          const textIds = selection.filter((id) => layerDocItems.some((i) => i.id === id));
          const crossIds = selection.filter((id) => layerCrosses.some((c) => c.id === id));
          // 接地のマークは、先（マークを置く場所）を動かして、横棒・縦の長さを変える
          const groundsSel = layerGrounds.filter((g) => selection.includes(g.id));
          const areaIds = selection.filter((id) => layerAreas.some((a) => a.id === id));
          const dotIds = selection.filter((id) => layerDots.some((d) => d.id === id));
          // 印加点の矢印は、尾の端を動かして、向き・長さを変える
          const arrowsSel = layerArrows.filter((a) => selection.includes(a.id));
          if (textIds.length + crossIds.length + groundsSel.length + areaIds.length + dotIds.length + arrowsSel.length === 0) return;
          const [ux, uy] = ARROW_MOVE[e.key]!;
          const step = e.shiftKey ? ARROW_STEP * ARROW_SHIFT_TIMES : ARROW_STEP;
          editLayer((d) => {
            let n = moveLayerDots(moveAreas(moveLayerCrosses(moveLayerItems(d, activeId, textIds, ux * step, uy * step), activeId, crossIds, ux * step, uy * step), activeId, areaIds, ux * step, uy * step), activeId, dotIds, ux * step, uy * step);
            for (const a of arrowsSel) {
              const tl = arrowTail(a);
              n = setArrowTail(n, activeId, a.id, tl.x + ux * step, tl.y + uy * step);
            }
            for (const g of groundsSel) {
              const tp = groundTip(g.x, g.y, g.lead, g.drop);
              n = setGroundTip(n, activeId, g.id, tp.x + ux * step, tp.y + uy * step);
            }
            return n;
          }, `arrow:${selection.join(',')}`);
        }
        return;
      }
      // 線を引くモードは、Esc キーで解除する（引きかけの線も、取りやめ）
      if (e.key === 'Escape' && mode === 'wire' && !e.isComposing) {
        e.preventDefault();
        setMode('select');
        return;
      }
      // 結線：Esc＝選びを取りやめる（選んでいるものが無ければ、モードをやめる）。Enter＝結線を確定する
      if (mode === 'fan' && !e.isComposing) {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (fanPicks.length > 0) setFanPicks([]);
          else setMode('select');
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          commitFan(false);
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        stepHistory(e.shiftKey ? 'redo' : 'undo');
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        stepHistory('redo');
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selection.length > 0) {
        e.preventDefault();
        apply(selection.length === 1 ? removeItem(doc, selection[0]!) : removeItems(doc, selection));
        setSelection([]);
      } else if (selection.length > 0 && mode === 'select' && !e.ctrlKey && !e.metaKey && !e.altKey && e.key in ARROW_MOVE) {
        // 選んでいる要素（複数のときは、まとめて）を、矢印キーの向きに動かす（マウスでドラッグするのと同じ動かし方）
        e.preventDefault();
        const [ux, uy] = ARROW_MOVE[e.key]!;
        const step = e.shiftKey ? ARROW_STEP * ARROW_SHIFT_TIMES : ARROW_STEP;
        const moved = selection.length === 1 ? moveItem(doc, selection[0]!, ux * step, uy * step) : moveItems(doc, selection, ux * step, uy * step);
        const next: Doc = { ...settleLabels(moved, selection), edited: true, basis: doc.basis };
        const now = Date.now();
        const last = lastArrow.current;
        const arrowKey = selection.join(',');
        lastArrow.current = { id: arrowKey, at: now };
        if (last && last.id === arrowKey && now - last.at < ARROW_MERGE_MS) {
          // 続けて押している間は、1回の操作として扱う（「操作を戻す」を1回押せば、押す前に戻る）
          setHistory((h) => ({ ...h, present: next }));
          onDocChange?.(next);
        } else {
          setHistory((h) => commit(h, next));
          onDocChange?.(next);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, selection, apply, sheetView, viewOnly, locked, activeId, layerHist, mode, fanPicks, layerDocItems, layerCrosses, layerGrounds, layerAreas, layerDots, layerArrows]);

  /** 結線で、記号をクリックしたとき：1つ目は元の記号、2つ目からは下の機器。もう一度クリックすると、選びから外す */
  const onFanPick = (id: string) => {
    setFanNote(null);
    setFanPicks((p) => (p.includes(id) ? (id === p[0] ? [] : p.filter((x) => x !== id)) : [...p, id]));
  };
  /** 結線を確定する（元の記号と、下の機器が1つ以上あるとき）。leave が true なら、そのあと結線のモードをやめる */
  const commitFan = (leave: boolean) => {
    if (fanPicks.length >= 2) {
      const r = addFan(doc, fanPicks[0]!, fanPicks.slice(1));
      if (r.added > 0) apply(r.doc);
      else setFanNote(t('fan.none'));
      setFanPicks([]);
    }
    if (leave) setMode('select');
  };

  // 自動作図のためだけに用意した差し替え版（PASの枠を広げたものなど）は、
  // 手で選ぶものではないので一覧に出さない
  // 同じ仲間（VCBの固定式と引き出し型・PAS／PGS／UGS／AS／GSなど）が、隣り合うように、仕分けた順に並べる（PALETTE_ORDER）
  const palette = paletteCategory === SET_LIST ? [] : sortForPalette(paletteCategory, SYMBOLS.filter((s) => s.category === paletteCategory && !(s.altOf && s.optional)));
  // 「区分開閉器」のリストは、「責任分界点」と「開閉器・遮断器」のあいだ
  const categories: (SymbolCategory | typeof SET_LIST)[] = paletteCategories().flatMap((c) => (c === 'boundary' ? [c, SET_LIST] : [c]));
  const onSetClick = (set: (typeof SECTIONALIZER_SETS)[number]) => {
    // 区分開閉器（PAS・PGS・UGS）を選んでいるときだけ、その中身（内蔵機器・継電器・制御線）を、入れ替える。
    // 区分開閉器の中の部品（ZCTなど）や、継電器を選んでいるときも、その区分開閉器ごと入れ替える（第23弾 項目13：新しい組を、別に足してしまわないように）
    const rootOfSel = selectedSymbol ? doc.items.find((i) => i.id === groupRootOf(doc, selectedSymbol.id)) : undefined;
    const swapTarget = selectedSymbol && isSectionalizer(selectedSymbol) ? selectedSymbol : isSectionalizer(rootOfSel) ? rootOfSel : null;
    if (swapTarget) {
      const swapped = swapSectionalizerSet(doc, swapTarget.id, set);
      if (swapped) {
        apply(swapped);
        // 入力の画面の、区分開閉器の種類・SOG（GR／DGR）・内蔵（VT・LA）も、差し替えたものに合わせる（自動で作った区分開閉器のときだけ）
        const patch = answersForSet(swapTarget.id, set);
        if (patch) onAnswersPatch?.(patch);
        setSetNote(t('editor.set.swapped', { name: setDisplayName(set, tx) }));
      } else setSetNote(t('editor.set.swapRefused'));
      return;
    }
    const { doc: next, id } = addSectionalizerSet(doc, set);
    apply(next);
    setSelectedId(id);
    setSetNote(t('editor.set.added', { name: setDisplayName(set, tx) }));
    // 足したセットまで、画面を動かす（決14）
    const it = next.items.find((i) => i.id === id);
    if (it) revealSoon(itemBounds(it));
  };

  const onPaletteClick = (symbolId: string) => {
    // 「その他図記号」（正相・逆相）は、印として置くもの：選んでいる記号の差し替えにはしない（機器を、印に差し替えてしまわないように）
    const isMark = (id: string) => getSymbol(id).category === 'other';
    const selectedSymbol = replaceTarget;
    if (selectedSymbol && !isMark(symbolId) && !isMark(selectedSymbol.symbolId)) {
      // 線の上に乗せる記号（VCT・CT・ZCT）と、ほかの記号（接続点で線をつなぐ記号）は、差し替えられない（形のつなぎ方が違う）
      if (!!getSymbol(selectedSymbol.symbolId).onWire !== !!getSymbol(symbolId).onWire) {
        setCableNote(t('editor.onWireRefused'));
        return;
      }
      const next = replaceSymbol(doc, selectedSymbol.id, symbolId);
      // 高圧ケーブルの途中にある ZCT を、ZCT 以外に差し替えるときは、断る
      if (newCableViolation(doc, next)) setCableNote(t('editor.cableRefused'));
      else apply(next);
    } else {
      const b = docBounds(doc);
      // 記号の真ん中を、図面のいちばん下から60下に置く。背の高い記号（接地端子盤など）は、上の端が図面に重ならないよう、もう少し下げる
      const { doc: next, id } = addSymbol(doc, symbolId, (b.x0 + b.x1) / 2, b.y1 + Math.max(60, getSymbol(symbolId).box.h / 2 + 20));
      const placed = nudgeSymbolLabel(next, id);
      apply(placed);
      justAdded.current = id;
      setSelectedId(id);
      // スマホ：下から出る「記号を追加」の窓が高いと、足した記号が、窓に隠れて見えない。窓を低くして、図面を見えるようにする（最終デバッグ第3回 ユ4）
      if (document.documentElement.dataset.uw?.split(' ').includes('700')) setSheetPct((p) => Math.min(p, 35));
      // 図面のいちばん下に置くので、拡大して見ているときは、画面の外になる。足した記号まで、画面を動かす（決14）
      const it = placed.items.find((i) => i.id === id);
      if (it) revealSoon(itemBounds(it));
    }
  };

  return (
    <div className="editor">
      <div className={`editor-bar${moreOpen ? ' more-open' : ''}${locked ? ' layer-on' : ''}`}>
        <div className="tools">
          {/* ボタンは、用途ごとに、見出し付きのグループにまとめる。スマホでは、見出しを消し、「sec」の付いたものを「ほかの操作」の中にしまう */}
          {/* 指で操作する端末：「編集を開始」を押すまでは、見るだけ（押すと、編集のボタンが出る）。ボタンは1つで、押すと、同じ位置で「編集を終了」に変わる。編集中は、図面の外枠を、オレンジ色の線で囲む（editing-frame） */}
          {touchDevice && !lockedView && (
            <div className="tool-group edit-mode-group">
              <div className="tool-row">
                <button
                  type="button"
                  className="btn edit-toggle primary"
                  title={viewOnly ? t('editor.editStartHelp') : undefined}
                  onClick={() => {
                    if (viewOnly) {
                      setEditing(true);
                      return;
                    }
                    setEditing(false);
                    setMultiPick(false);
                    setSelection([]);
                    setMode('select');
                    setFanPicks([]);
                  }}
                >
                  {viewOnly ? t('editor.editStart') : t('editor.editDone')}
                </button>
              </div>
            </div>
          )}

          {!viewOnly && (
          <>
          <div className="tool-group">
            <span className="cap">{t('editor.group.history')}</span>
            <div className="tool-row">
              <button
                type="button"
                className="btn with-icon"
                title={t('editor.undo.help')}
                onClick={() => (locked ? stepLayer('undo') : stepHistory('undo'))}
                disabled={sheetView || !canUndo}
              >
                <UndoIcon />
                {t('editor.undo')}
              </button>
              <button
                type="button"
                className="btn with-icon"
                title={t('editor.redo.help')}
                onClick={() => (locked ? stepLayer('redo') : stepHistory('redo'))}
                disabled={sheetView || !canRedo}
              >
                <UndoIcon redo />
                {t('editor.redo')}
              </button>
            </div>
          </div>

          <div className="tool-group">
            <span className="cap">{t('editor.group.edit')}</span>
            <div className="tool-row">
              <button
                type="button"
                className="btn danger"
                disabled={sheetView || selection.length === 0}
                onClick={() => {
                  if (selection.length === 0) return;
                  if (locked && activeId !== null) editLayer((d) => removeLayerItems(d, activeId, selection));
                  else apply(selection.length === 1 ? removeItem(doc, selection[0]!) : removeItems(doc, selection));
                  setSelection([]);
                }}
              >
                {t('editor.delete')}
              </button>
              {/* 指で操作する端末には、Shift キーが無いので、「選びに加える」の切り替えで、2つ以上を選べるようにする（インターロック線・まとめて動かす。決3） */}
              {touchDevice && !locked && (
                <button
                  type="button"
                  // スマホ（幅が狭い）では、ボタンの帯が3段にならないよう、「ほかの操作」を開いたときに出す（sec）
                  className={`btn sec${multiPick ? ' on' : ''}`}
                  aria-pressed={multiPick}
                  title={t('editor.multiPickHelp')}
                  disabled={sheetView}
                  onClick={() => setMultiPick((v) => !v)}
                >
                  {t('editor.multiPick')}
                </button>
              )}
              {selection.length > 1 && <span className="multi-note">{selection.length}{t('editor.multiSelected')}</span>}
              {(() => {
                // インターロック線（回路ではない点線）：機器を2つ選ぶと、そのあいだに引ける。すでに引いてあれば、消せる
                if (sheetView || viewOnly || locked || selection.length !== 2) return null;
                const [ia, ib] = selection as [string, string];
                const bothSymbols = [ia, ib].every((id) => doc.items.some((x) => x.id === id && x.kind === 'symbol'));
                if (!bothSymbols) return null;
                const has = interlockBetween(doc, ia, ib);
                if (!has && !canInterlock(doc, ia, ib)) return null;
                return (
                  <button
                    type="button"
                    className="sec"
                    title={t('editor.interlockHint')}
                    onClick={() => apply(has ? removeInterlock(doc, ia, ib) : addInterlock(doc, ia, ib))}
                  >
                    {has ? t('editor.interlockRemove') : t('editor.interlockAdd')}
                  </button>
                );
              })()}
              <button
                type="button"
                className="sec"
                disabled={sheetView}
                onClick={() => {
                  if (locked) {
                    addLayerTextHere();
                    return;
                  }
                  const b = docBounds(doc);
                  const { doc: next, id } = addText(doc, (b.x0 + b.x1) / 2, b.y1 + 40, '注記');
                  apply(next);
                  setSelectedId(id);
                }}
              >
                {t('editor.addNote')}
              </button>
              <button
                type="button"
                className={`sec${mode === 'wire' ? ' on' : ''}`}
                aria-pressed={mode === 'wire'}
                disabled={frozen}
                onClick={() => {
                  setMode((m) => (m === 'wire' ? 'select' : 'wire'));
                  setSelection([]);
                }}
              >
                {t('editor.drawWire')}
              </button>
              <button
                type="button"
                className={`sec${mode === 'fan' ? ' on' : ''}`}
                aria-pressed={mode === 'fan'}
                disabled={frozen}
                title={t('editor.fanHelp')}
                onClick={() => {
                  // 結線のモードをやめるときは、選んでいる分を確定する
                  if (mode === 'fan') commitFan(true);
                  else {
                    setMode('fan');
                    setSelection([]);
                    setFanPicks([]);
                    setFanNote(null);
                  }
                }}
              >
                {t('editor.fan')}
              </button>
            </div>
          </div>

          </>
          )}

          {/* レイヤーに置く赤い印の道具。停電範囲図・絶縁耐力試験範囲図・追加したレイヤーを選んでいるときだけ出す（単線結線図では出さない。第13弾 項目27） */}
          {locked && !viewOnly && (
          <div className="tool-group sec">
            <span className="cap">{t('editor.group.marks')}</span>
            <div className="tool-row">
              <button
                type="button"
                className={`${locked ? '' : 'dim'}${mode === 'cross' ? ' on' : ''}`.trim()}
                aria-pressed={mode === 'cross'}
                aria-disabled={!locked || sheetView}
                title={t('layer.tool.crossHelp')}
                onClick={() => {
                  if (sheetView) return;
                  if (!locked) {
                    setLayerNote(t('layer.tool.notHere'));
                    return;
                  }
                  setLayerNote(null);
                  setSelection([]);
                  setMode((m) => (m === 'cross' ? 'select' : 'cross'));
                }}
              >
                {t('layer.tool.cross')}
              </button>
              <button
                type="button"
                className={`${locked ? '' : 'dim'}${mode === 'ground' ? ' on' : ''}`.trim()}
                aria-pressed={mode === 'ground'}
                aria-disabled={!locked || sheetView}
                title={t('layer.tool.groundHelp')}
                onClick={() => {
                  if (sheetView) return;
                  if (!locked) {
                    setLayerNote(t('layer.tool.notHere'));
                    return;
                  }
                  setLayerNote(null);
                  setSelection([]);
                  setMode((m) => (m === 'ground' ? 'select' : 'ground'));
                }}
              >
                {t('layer.tool.ground')}
              </button>
              <button
                type="button"
                className={`${locked ? '' : 'dim'}${mode === 'area' ? ' on' : ''}`.trim()}
                aria-pressed={mode === 'area'}
                aria-disabled={!locked || sheetView}
                title={t('layer.tool.areaHelp')}
                onClick={() => {
                  if (sheetView) return;
                  if (!locked) {
                    setLayerNote(t('layer.tool.notHere'));
                    return;
                  }
                  setLayerNote(null);
                  setSelection([]);
                  setMode((m) => (m === 'area' ? 'select' : 'area'));
                }}
              >
                {t('layer.tool.area')}
              </button>
              <button
                type="button"
                className={`${locked ? '' : 'dim'}${mode === 'dot' ? ' on' : ''}`.trim()}
                aria-pressed={mode === 'dot'}
                aria-disabled={!locked || sheetView}
                title={t('layer.tool.dotHelp')}
                onClick={() => {
                  if (sheetView) return;
                  if (!locked) {
                    setLayerNote(t('layer.tool.notHere'));
                    return;
                  }
                  setLayerNote(null);
                  setSelection([]);
                  setMode((m) => (m === 'dot' ? 'select' : 'dot'));
                }}
              >
                {t('layer.tool.dot')}
              </button>
              <button
                type="button"
                className={`${locked ? '' : 'dim'}${mode === 'arrow' ? ' on' : ''}`.trim()}
                aria-pressed={mode === 'arrow'}
                aria-disabled={!locked || sheetView}
                title={t('layer.tool.arrowHelp')}
                onClick={() => {
                  if (sheetView) return;
                  if (!locked) {
                    setLayerNote(t('layer.tool.notHere'));
                    return;
                  }
                  setLayerNote(null);
                  setSelection([]);
                  setMode((m) => (m === 'arrow' ? 'select' : 'arrow'));
                }}
              >
                {t('layer.tool.arrow')}
              </button>
              <button
                type="button"
                className={`${locked ? '' : 'dim'}${mode === 'link' ? ' on' : ''}`.trim()}
                aria-pressed={mode === 'link'}
                aria-disabled={!locked || sheetView}
                title={t('layer.tool.linkHelp')}
                onClick={() => {
                  if (sheetView) return;
                  if (!locked) {
                    setLayerNote(t('layer.tool.notHere'));
                    return;
                  }
                  setLayerNote(null);
                  setSelection([]);
                  setMode((m) => (m === 'link' ? 'select' : 'link'));
                }}
              >
                {t('layer.tool.link')}
              </button>
            </div>
          </div>
          )}

          {/* 「ほかの操作」の出し入れ。スマホでは、ボタンだけ（グループの枠・見出しは出ない）。パソコンでも、よく使わないもの（整える・レイヤー）を、ここに入れる。
              閉じているときも、中に何があるか分かるよう、見出しに「整える・レイヤー」と書く（第21弾 項目19の3 案C） */}
          <div className="tool-group more-group">
            <span className="cap">{t('editor.group.more')}</span>
            <div className="tool-row">
              <button type="button" className="tools-toggle more-toggle" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>
                {moreOpen ? t('editor.moreClose') : t('editor.more')}
              </button>
            </div>
          </div>
          {!viewOnly && (
          // 印刷プレビュー中は、中の欄が使えないので、ほかのボタンと同じく薄くする（最終デバッグ第3回 ユ22）。
          // レイヤーを選んでいるときは、中の「選んでいるもの」で、レイヤーに置いた文字などを変えるので、押せるまま
          <button type="button" className="tools-toggle" aria-expanded={sideOpen} disabled={sheetView} onClick={() => setSideOpen((v) => !v)}>
            {t('editor.sideOpen')}
          </button>
          )}

          {!viewOnly && (
          <div className="tool-group sec more-only">
            <span className="cap">{t('editor.group.tidy')}</span>
            <div className="tool-row">
              <button
                type="button"
                className="btn sec"
                title={t('editor.tidy.help')}
                disabled={frozen || heavy.busy !== null}
                aria-busy={heavy.busy === 'tidy'}
                onClick={() => startHeavy('tidy')}
              >
                {t('editor.tidy')}
              </button>
              <button
                type="button"
                className="btn"
                // スマホでは、出さない（ボタンが多すぎて、分かりにくいため。第23弾 項目12）
                data-hide-phone=""
                title={t('editor.layoutShrinkHelp')}
                disabled={frozen || heavy.busy !== null}
                aria-busy={heavy.busy === 'shrink'}
                onClick={() => startHeavy('shrink')}
              >
                {t('editor.layoutShrink')}
              </button>
              <button
                type="button"
                className="btn"
                data-hide-phone=""
                title={t('editor.layoutExpandHelp')}
                disabled={frozen || heavy.busy !== null}
                aria-busy={heavy.busy === 'expand'}
                onClick={() => startHeavy('expand')}
              >
                {t('editor.layoutExpand')}
              </button>
            </div>
          </div>
          )}

          {/* エリアの外枠の線（受電設備エリアが2か所以上のときだけ）。標準は一点鎖線。薄い灰色の実線・表示しない、も選べる */}
          {!viewOnly && (doc.areaBoxes?.length ?? 0) > 0 && (
            <div className="tool-group sec area-line-group">
              <span className="cap">{t('editor.areaLine')}</span>
              <div className="tool-row">
                <label className="tool-select" title={t('editor.areaLine.help')}>
                  <select
                    aria-label={t('editor.areaLine')}
                    value={doc.areaFrame ?? 'chain'}
                    disabled={frozen}
                    onChange={(e) => {
                      const v = e.target.value as AreaFrameStyle;
                      const { areaFrame: _drop, ...rest } = doc;
                      applyAuto(v === 'chain' ? rest : { ...rest, areaFrame: v });
                    }}
                  >
                    <option value="chain">{t('editor.areaLine.chain')}</option>
                    <option value="gray">{t('editor.areaLine.gray')}</option>
                    <option value="off">{t('editor.areaLine.off')}</option>
                  </select>
                </label>
              </div>
            </div>
          )}

          {/* レイヤー（図面の種類）の切り替え。パソコンでは「ほかの操作」の中。見出しは、一覧の上の説明の文字（第13弾 項目28）。 */}
          <div className="tool-group sec more-only layer-group">
            <div className="tool-row print-row">
              <div className="layer-field">
                <span className="layer-field-cap">{t('editor.layerChange')}</span>
              <div className="layer-row">
              <LayerMenu
                infos={layerInfos(doc)}
                review={new Set(layerInfos(doc).filter((i) => layerNeedsReview(doc, i.id)).map((i) => i.id))}
                activeId={activeId}
                full={customCount(doc) >= MAX_CUSTOM_LAYERS}
                onSelect={selectLayer}
                onAdd={() => void addLayerFlow()}
                onRename={(id) => void renameLayerFlow(id)}
                onRemove={(id) => void removeLayerFlow(id)}
                readOnly={viewOnly}
              />
              {locked && (
                <button type="button" className="btn primary layer-back" onClick={() => selectLayer(null)}>
                  {t('layer.backToBase')}
                </button>
              )}
              </div>
              </div>
            </div>
          </div>

          <div className="tool-group sec print-group">
            <span className="cap">{t('editor.group.print')}</span>
            <div className="tool-row">
              <button
                type="button"
                className="btn"
                aria-pressed={sheetView}
                title={t('editor.sheetTitle')}
                onClick={() => {
                  setSheetView((v) => !v);
                  setMode('select');
                }}
              >
                {t('editor.sheetOpen')}
              </button>
              <button type="button" title={t('editor.print.help')} onClick={() => void printNow()}>
                {t('editor.print')}
              </button>
            </div>
          </div>

          <div className="tool-group zoom-group">
            <span className="cap">{t('editor.group.view')}</span>
            <div className="tool-row">
              <button type="button" className="with-icon" aria-label={t('editor.zoomOut')} disabled={sheetView} onClick={() => stepZoom(-0.2)}>
                <ZoomIcon kind="out" />
                <span className="zoom-text">{t('editor.zoomOut')}</span>
              </button>
              <span className="zoom">{Math.round(zoom * 100)}%</span>
              <button type="button" className="with-icon" aria-label={t('editor.zoomIn')} disabled={sheetView} onClick={() => stepZoom(0.2)}>
                <ZoomIcon kind="in" />
                <span className="zoom-text">{t('editor.zoomIn')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {locked && !viewOnly && layerNeedsReview(doc, activeId!) && (
        <p className="layer-note review" role="alert">
          <b>{t('layer.review.title')}</b>
          <span className="hint">{t('layer.review.banner')}</span>
          <button type="button" className="btn primary" onClick={() => applyLayers(confirmLayerReview(docRef.current, activeId!))}>
            {t('layer.review.confirm')}
          </button>
        </p>
      )}

      {layerNote && (
        <p className="layer-note" role="status">
          <b>{layerNote}</b>
          <button type="button" className="btn primary" onClick={() => setLayerNote(null)}>
            {t('common.close')}
          </button>
        </p>
      )}

      {setNote && (
        <p className="layer-note" role="status">
          <b>{setNote}</b>
          <button type="button" className="btn primary" onClick={() => setSetNote(null)}>
            {t('common.close')}
          </button>
        </p>
      )}

      {cableNote && (
        <p className="layer-note" role="status">
          <b>{cableNote}</b>
          <button type="button" className="btn primary" onClick={() => setCableNote(null)}>
            {t('common.close')}
          </button>
        </p>
      )}

      {cableAlert && (
        <p className="layer-note" role="status">
          <b>{t('editor.cableFound', { n: cableAlert.length })}</b>
          <button type="button" className="btn primary" onClick={() => setCableAlert(null)}>
            {t('common.close')}
          </button>
        </p>
      )}

      {rebuiltNote && (
        <p className="stale-note" role="status">
          <Rich text={t('editor.rebuilt')} />
          {rebuiltNote.lost ? (
            <span className="hint">{t('editor.rebuiltLost')}</span>
          ) : rebuiltNote.kept ? (
            <span className="hint">
              {t('editor.rebuiltKept')}
              {rebuiltNote.dormant > 0 && ` ${t('editor.rebuiltDormant', { n: rebuiltNote.dormant })}`}
              {rebuiltNote.overlaps > 0 && ` ${t('editor.rebuiltOverlap', { n: rebuiltNote.overlaps })}`}
              {rebuiltNote.alignedIds.length > 0 && ` ${t('editor.rebuiltAligned', { n: rebuiltNote.alignedIds.length })}`}
              {` ${t('editor.rebuiltUndo')}`}
            </span>
          ) : (
            <span className="hint">{t('editor.rebuiltUndo2')}</span>
          )}
          <button type="button" className="btn primary" onClick={() => setRebuiltNote(null)}>
            {t('common.close')}
          </button>
        </p>
      )}

      {layoutNote && (
        <p className="tidy-note" role="status">
          <b>{layoutNote}</b>
          <button type="button" className="btn primary" onClick={() => setLayoutNote(null)}>
            {t('common.close')}
          </button>
        </p>
      )}

      {/* 印刷前の確認で「戻って直す」を押したときの、直すところの一覧（押すと、その場所へ移る。決2） */}
      {printFix && (
        <div className="tidy-note has-left print-fix" role="status">
          <b>{t('print.fix.title')}</b>
          <ul className="issue-list">
            {printFix.missingCount > 0 && (
              <li>
                <span className="tag">{t('print.fix.missingTag')}</span>
                <span>{t('print.fix.missing', { n: printFix.missingCount })}</span>
                {onGoToField && (
                  <button type="button" className="btn" onClick={() => onGoToField(printFix.missingKeys[0])}>
                    {t('print.fix.goMissing')}
                  </button>
                )}
              </li>
            )}
            {printFix.boundaryUnset && (
              <li>
                <span className="tag">{t('print.fix.boundaryTag')}</span>
                <span>{t('print.fix.boundary')}</span>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const id = unsetBoundary(docRef.current)[0];
                    const it = id ? docRef.current.items.find((i) => i.id === id) : undefined;
                    if (it) {
                      setSelection([it.id]);
                      revealSoon(itemBounds(it));
                    }
                  }}
                >
                  {t('print.fix.goBoundary')}
                </button>
              </li>
            )}
            {printFix.unconnected > 0 && (
              <li>
                <span className="tag">{t('print.fix.unconnectedTag')}</span>
                <span>{t('print.fix.unconnected', { n: printFix.unconnected })}</span>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const id = unconnectedFree(docRef.current).find((x) => x !== BOUNDARY_FREE_ID);
                    const it = id ? docRef.current.items.find((i) => i.id === id) : undefined;
                    if (it) {
                      setSelection([it.id]);
                      revealSoon(itemBounds(it));
                    }
                  }}
                >
                  {t('print.fix.goUnconnected')}
                </button>
              </li>
            )}
            {printFix.issues.slice(0, 20).map((is, i) => (
              <li key={`i${i}`}>
                <span className="tag">{issueLabel(is.kind)}</span>
                <button type="button" className="link-btn print-fix-go" title={t('print.fix.goIssue')} onClick={() => focusAt(is.x, is.y, is.itemId)}>
                  {is.message}
                </button>
              </li>
            ))}
            {printFix.issues.length > 20 && <li>{t('editor.issuesMore', { n: printFix.issues.length - 20 })}</li>}
            {printFix.notices.length > 0 && (
              <li>
                <span className="tag">{t('print.fix.noticeTag')}</span>
                <span>{t('print.fix.notices', { n: printFix.notices.length })}</span>
                {onGoToField && (
                  <button type="button" className="btn" onClick={() => onGoToField()}>
                    {t('print.fix.goNotices')}
                  </button>
                )}
              </li>
            )}
          </ul>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              setPrintFix(null);
              setIssues(null);
            }}
          >
            {t('common.close')}
          </button>
        </div>
      )}

      {tidyNote && (
        <p className={`tidy-note${issues && issues.length > 0 ? ' has-left' : ''}`}>
          <b>{tidyNote}</b>
          {issues && issues.length > 0 ? (
            <>
              <span>{t('editor.issuesLeft', { n: issues.length })}</span>
              <ul className="issue-list">
                {issues.slice(0, 8).map((is, i) => (
                  <li key={i}>
                    <span className="tag">{issueLabel(is.kind)}</span>
                    {is.message}
                  </li>
                ))}
                {issues.length > 8 && <li>{t('editor.issuesMore', { n: issues.length - 8 })}</li>}
              </ul>
            </>
          ) : (
            <span>{t('editor.issuesNone')}</span>
          )}
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              setTidyNote(null);
              setIssues(null);
            }}
          >
            {t('common.close')}
          </button>
        </p>
      )}

      {mode === 'wire' && (
        <p className="mode-hint">{t('editor.wireHint')}</p>
      )}

      {mode === 'fan' && !sheetView && (
        <p className="mode-hint cross-hint" role="status">
          <span>{fanNote ?? (fanPicks.length === 0 ? t('fan.hint0') : t('fan.hint1', { n: Math.max(0, fanPicks.length - 1) }))}</span>
          <button type="button" className="btn" disabled={fanPicks.length < 2} onClick={() => commitFan(false)}>
            {t('fan.commit')}
          </button>
          <button type="button" className="btn" disabled={fanPicks.length === 0} onClick={() => setFanPicks([])}>
            {t('fan.clear')}
          </button>
          <button type="button" className="btn primary" onClick={() => commitFan(true)}>
            {t('fan.done')}
          </button>
        </p>
      )}

      {mode === 'area' && locked && !sheetView && (
        <p className="mode-hint cross-hint">
          <HintText text={t('area.hint')} />
          <span className="cross-size-pick">
            <span className="lbl">{t('area.kind')}</span>
            <span className="seg" role="group" aria-label={t('area.kind')}>
              {AREA_KINDS.map((k) => (
                <button key={k.id} type="button" className="btn" aria-pressed={areaKind === k.id} onClick={() => setAreaKind(k.id)}>
                  {t(AREA_KIND_LABEL[k.id])}
                </button>
              ))}
            </span>
          </span>
          <button type="button" className="btn primary" onClick={() => setMode('select')}>
            {t('area.done')}
          </button>
        </p>
      )}

      {mode === 'dot' && locked && !sheetView && (
        <p className="mode-hint cross-hint">
          <HintText text={t('dot.hint')} />
          <button type="button" className="btn primary" onClick={() => setMode('select')}>
            {t('dot.done')}
          </button>
        </p>
      )}

      {mode === 'link' && locked && !sheetView && (
        <p className="mode-hint cross-hint">
          <HintText text={t('link.hint')} />
          <span className="cross-size-pick">
            <span className="lbl">{t('link.shape')}</span>
            <span className="seg" role="group" aria-label={t('link.shape')}>
              {LINK_SHAPES.map((k) => (
                <button key={k.id} type="button" className="btn" aria-pressed={linkShape === k.id} onClick={() => setLinkShape(k.id)}>
                  {t(LINK_SHAPE_LABEL[k.id])}
                </button>
              ))}
            </span>
          </span>
          <button type="button" className="btn primary" onClick={() => setMode('select')}>
            {t('link.done')}
          </button>
        </p>
      )}

      {mode === 'arrow' && locked && !sheetView && (
        <p className="mode-hint cross-hint">
          <HintText text={t('arrow.hint')} />
          <button type="button" className="btn primary" onClick={() => setMode('select')}>
            {t('arrow.done')}
          </button>
        </p>
      )}

      {mode === 'ground' && locked && !sheetView && (
        <p className="mode-hint cross-hint">
          <HintText text={t('ground.hint')} />
          <span className="cross-size-pick">
            <span className="lbl">{t('ground.size')}</span>
            <span className="seg" role="group" aria-label={t('ground.size')}>
              {GROUND_SIZE_IDS.map((sz) => (
                <button key={sz} type="button" className="btn" aria-pressed={groundSize === sz} onClick={() => setGroundSize(sz)}>
                  {t(CROSS_LABEL[sz])}
                </button>
              ))}
            </span>
          </span>
          <button type="button" className="btn primary" onClick={() => setMode('select')}>
            {t('ground.done')}
          </button>
        </p>
      )}

      {mode === 'cross' && locked && !sheetView && (
        <p className="mode-hint cross-hint">
          <HintText text={t('cross.hint')} />
          <span className="cross-size-pick">
            <span className="lbl">{t('cross.size')}</span>
            <span className="seg" role="group" aria-label={t('cross.size')}>
              {CROSS_SIZE_IDS.map((sz) => (
                <button key={sz} type="button" className="btn" aria-pressed={crossSize === sz} onClick={() => setCrossSize_(sz)}>
                  {t(CROSS_LABEL[sz])}
                </button>
              ))}
            </span>
          </span>
          <button type="button" className="btn primary" onClick={() => setMode('select')}>
            {t('cross.done')}
          </button>
        </p>
      )}

      {sheetView && (
        <p className="preview-note" role="status">
          <span>{t('editor.sheetNoEdit')}</span>
          {/* 縦・横は、印刷プレビューのときだけ出す。上のボタンの列に入れると、出たときに列が折り返して、ボタンがずれるので、プレビュー中の帯に置く */}
          <span className="paper-pick" role="group" title={t('editor.orientation.help')}>
            {(['portrait', 'landscape'] as Orientation[]).map((o) => (
              <button
                key={o}
                type="button"
                className="btn"
                aria-pressed={orientation === o}
                onClick={() => (activeId !== null ? applyLayers(setLayerOrientation(doc, activeId, o)) : applyAuto({ ...doc, orientation: o }))}
              >
                {o === 'portrait' ? t('editor.portrait') : t('editor.landscape')}
              </button>
            ))}
          </span>
          <button type="button" className="btn primary" onClick={() => setSheetView(false)}>
            {t('editor.sheetClose')}
          </button>
        </p>
      )}

      {/* 印刷の向きだけを指定する。用紙の大きさは、印刷の設定画面（プリンター）で決まり、図面は、その用紙いっぱいに収まる */}
      <style>{`@page { size: ${orientation}; margin: 0; }
        .print-root { position: fixed; inset: 0; }
        .print-root svg { width: 100%; height: 100%; }`}</style>
      <div className="print-root" aria-hidden="true" dangerouslySetInnerHTML={{ __html: sheetSvg }} />

      {/* 「線を引く」のあいだだけ、図面の上に出す、線の種類の窓（道具の並びは、広げない） */}
      {mode === 'wire' && !sheetView && (
        <WireKindWindow
          dashed={wireDashed}
          onChange={setWireDashed}
          onClose={() => {
            setMode('select');
            setSelection([]);
          }}
          pos={wireWinPos}
          onPos={setWireWinPos}
          anchor={canvasWrapRef}
        />
      )}

      {/* 図面に書く文字（メモ）を選んでいるあいだ、図面の上に出す、文字の設定の窓。動かせる（第13弾 項目38） */}
      {selected && selected.kind === 'text' && !sheetView && !viewOnly && (
        <TextWindow
          key={locked ? 'layer-text' : 'base-text'}
          lines={selected.lines}
          onLines={(lines) => {
            if (locked && activeId !== null) editLayer((d) => updateLayerText(d, activeId, selected.id, { lines }));
            else apply(setLabel(doc, selected.id, lines));
          }}
          size={selected.size}
          bold={!!selected.bold}
          red={locked ? !!selected.red : null}
          onSize={(n) => {
            if (locked && activeId !== null) editLayer((d) => updateLayerText(d, activeId, selected.id, { size: n }), `size:${selected.id}`);
            else applyMerged(setTextStyle(doc, selected.id, { size: n }), `size:${selected.id}`);
          }}
          onBold={(b) => {
            if (locked && activeId !== null) editLayer((d) => updateLayerText(d, activeId, selected.id, { bold: b }));
            else apply(setTextStyle(doc, selected.id, { bold: b }));
          }}
          onRed={(r) => {
            if (locked && activeId !== null) editLayer((d) => updateLayerText(d, activeId, selected.id, { red: r }));
          }}
          onClose={() => setSelection([])}
          pos={textWinPos}
          onPos={setTextWinPos}
          anchor={canvasWrapRef}
        />
      )}

      <div className={`editor-body${(touchDevice || locked) && !viewOnly && !sheetView ? ' editing-frame' : ''}${sideOpen && !viewOnly ? ' sheet-open' : ''}${viewOnly && viewDoc.items.length > 0 ? ' view-only' : ''}`} style={{ ...sideVars(sideW), '--sheet-pct': String(sheetPct) } as React.CSSProperties}>
        {/* レイヤー（停電範囲図など）を編集しているあいだは、光る枠の左上の隅に、どのレイヤーを編集中かを、四角で囲んで出す（枠と同じ色が、同じように流れる） */}
        {locked && !viewOnly && !sheetView && activeId !== null && (
          <div className="layer-edit-badge" role="status">
            {t('layer.editingBadge', { name: layerTitle(doc, activeId) ?? '' })}
          </div>
        )}
        {/* スマホ・タブレットで、編集を開始しているあいだは、光る枠の左上の内側に、小さく「編集中」と出す（第23弾 項目10。レイヤーの札が出るときは、そちらを出す） */}
        {touchDevice && !locked && !viewOnly && !sheetView && (
          <div className="edit-badge" role="status">
            {t('editor.editingBadge')}
          </div>
        )}
        <div className={`canvas-wrap${!sheetView && activeId === null && viewDoc.items.length === 0 ? ' is-blank' : ''}`} ref={canvasWrapRef}>
          {sheetView ? (
            <div
              className="sheet-view"
              style={{ aspectRatio: `${sheetMm.mmW} / ${sheetMm.mmH}` }}
              dangerouslySetInnerHTML={{ __html: sheetSvg }}
            />
          ) : (
          <>
          {activeId === null && viewDoc.items.length === 0 && (viewOnly ? <p className="canvas-blank-note"><span>{t(lockedView ? 'editor.lockedViewNote' : 'editor.blankNoteView')}</span></p> : <p className="canvas-blank-note"><span className="wide-only">{t('editor.blankNote')}</span><span className="narrow-only">{t('editor.blankNoteNarrow')}</span></p>)}
          {/* ほかの場所で編集中のときだけ、図面の下に文字で出す。「編集を開始」を押す前の「見るだけ」の説明文は出さない（ボタンが目立つため。第23弾 項目8）。
              代わりに、記号・線を何回か触ったとき（編集しようとしているとき）だけ、触った場所に吹き出しを出す */}
          {lockedView && viewDoc.items.length > 0 && <p className="view-only-note" role="status">{t('editor.lockedViewNote')}</p>}
          {editTip && (
            <p className={editTip.below ? 'edit-tip below' : 'edit-tip'} role="status" style={{ left: editTip.x, top: editTip.y }}>
              {t('editor.editTip')}
            </p>
          )}
          <DrawingCanvas
            onViewOnlyTap={touchDevice && !lockedView ? onViewOnlyTap : undefined}
            doc={viewDoc}
            selectedIds={selection}
            onSelect={setSelection}
            onMoveEnd={(ids, dx, dy, noAuto) => {
              if (locked && activeId !== null) editLayer((d) => moveLayerItems(d, activeId, ids, dx, dy));
              // 1つの記号を、別の線の上で離したときは、線を割って入れる（Alt を押しながらのときは、入れない）
              else {
                if (!noAuto && ids.length === 1 && cableInsertRefused(doc, ids[0]!, dx, dy)) setCableNote(t('editor.cableRefused'));
                const next = moveWithInsert(doc, ids, dx, dy, (d) => (ids.length === 1 ? moveItem(d, ids[0]!, dx, dy) : moveItems(d, ids, dx, dy)), noAuto);
                // 動かした記号の文字は、標準の位置に戻し、そこでも重なるときだけ、重ならない場所へ逃がす（手で動かした文字も、標準に戻る）
                // 線の上に乗せる記号（CT・VCT）を、高圧ケーブルの線の上へ動かしたときは、断る（ZCTは、ケーブルに付けてよい）
                if (!noAuto && ids.length === 1 && newCableViolation(doc, next)) setCableNote(t('editor.cableRefused'));
                apply(settleLabels(dropRedundantStub(next, ids), ids));
              }
            }}
            onLabelMove={(id, dx, dy) => {
              // 継電器の名前（設定で出している文字）は、記号に位置を覚えさせる。ほかの文字は、これまでどおり
              const v = viewDoc.items.find((i) => i.id === id);
              const real = doc.items.find((i) => i.id === id);
              if (showRelayNames && v?.kind === 'symbol' && real?.kind === 'symbol' && real.label.length === 0 && relayNameOf(real.symbolId) !== '') {
                apply(moveRelayName(doc, id, v, dx, dy));
              } else {
                apply(moveLabel(doc, id, dx, dy));
              }
            }}
            onWireEnd={(id, end, dx, dy) => {
              const next = moveWireEnd(doc, id, end, dx, dy);
              // 線の端を、高圧ケーブルの途中へ動かしたときは、断る
              if (newCableViolation(doc, next)) setCableNote(t('editor.cableRefused'));
              else apply(next);
            }}
            onResizeEnd={(id, rect) => apply(setItemRect(doc, id, rect))}
            onAddWire={(x1, y1, x2, y2, opts) => {
              const { doc: next, id } = addWire(doc, x1, y1, x2, y2, { ...opts, dashed: wireDashed });
              // 線の端が、高圧ケーブルの途中につくときは、線を引かずに、断る
              if (newCableViolation(doc, next)) {
                setCableNote(t('editor.cableRefused'));
                return;
              }
              apply(next);
              // 線を引くモードは続ける（次の線を、続けて引ける）。やめるときは、Esc キーか「線を引く」をもう一度押す
              setSelectedId(id);
            }}
            mode={mode}
            crosses={layerCrosses}
            crossPreview={CROSS_SPECS[crossSize]}
            groundScale={GROUND_SCALES[groundSize]}
            onCrossClick={toggleCross}
            onCrossWire={addCrossOnWire}
            onCrossRemove={(id) => {
              if (activeId === null) return;
              editLayer((d) => removeLayerItems(d, activeId, [id]));
              setSelection([]);
            }}
            areas={layerAreas}
            onAreaDraw={addArea}
            onAreaChange={(id, rect) => {
              if (activeId !== null) editLayer((d) => editArea(d, activeId, id, { rect }));
            }}
            links={layerLinks}
            linkShape={linkShape}
            onFanPick={onFanPick}
            fanPicks={fanPicks}
            onLinkAdd={addLink}
            dots={layerDots}
            arrows={layerArrows}
            onDotAdd={addDot}
            onDotMove={(id, x, y, free) => {
              if (activeId !== null) editLayer((d) => setDotPoint(d, activeId, id, x, y, free));
            }}
            onArrowClick={addArrowTo}
            onArrowAdd={(dotId, dir, len) => addArrowTo(dotId, { dir, len })}
            onArrowTail={(id, tx, ty) => {
              if (activeId !== null) editLayer((d) => setArrowTail(d, activeId, id, tx, ty));
            }}
            grounds={layerGrounds}
            onGroundAdd={addGround}
            onGroundMiss={() => setLayerNote(t('ground.miss'))}
            onGroundTip={(id, tx, ty) => {
              if (activeId !== null) editLayer((d) => setGroundTip(d, activeId, id, tx, ty));
            }}
            onGroundAnchor={(id, anchor) => {
              if (activeId !== null) editLayer((d) => editGround(d, activeId, id, { anchor }));
            }}
            onMarkMoveEnd={(id, dx, dy) => {
              if (activeId !== null) editLayer((d) => moveLayerCrosses(d, activeId, [id], dx, dy));
            }}
            locked={locked}
            viewOnly={viewOnly}
            activeIds={activeIds}
            wireDashed={wireDashed}
            zoom={zoom}
            onZoom={setZoom}
            zoomRef={zoomApi}
            revealRef={revealApi}
            multiAdd={multiPick && !locked}
            issues={[...(issues ?? []), ...(cableAlert ?? [])]}
            overlapIds={rebuiltNote?.overlapIds}
          />
          </>
          )}
        </div>

        <SideResizer width={sideW} onChange={setSideW} />
        <aside className={`side${sideOpen && !viewOnly ? ' open' : ''}`} inert={sheetView || viewOnly}>
          <SheetHandle pct={sheetPct} onChange={setSheetPct} onClose={() => setSideOpen(false)} sheet={(h) => h.closest('aside')} />
          <section inert={locked}>
            <h3>{t('editor.palette')}</h3>
            <p className="hint">
              {paletteCategory === SET_LIST
                ? selectedSymbol && isSectionalizer(selectedSymbol) ? t('editor.palette.setHintSwap') : t('editor.palette.setHint')
                : replaceTarget
                  ? t('editor.palette.replace')
                  : t('editor.palette.add')}
            </p>
            <select value={paletteCategory} onChange={(e) => setPaletteCategory(e.target.value as SymbolCategory | typeof SET_LIST)}>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {tx(c === SET_LIST ? SET_LIST_LABEL : CATEGORY_LABEL[c])}
                </option>
              ))}
            </select>
            {paletteCategory === SET_LIST && (
              // 上半分＝GR方式、下半分＝DGR方式。それぞれ、PAS・PGS・UGS の順に、内蔵のパターン（4つ）を並べる
              <>
                {SET_CONTROLS.map((c) => (
                  <div key={c.id}>
                    <h4 className="set-head">{tx(c.label)}</h4>
                    <div className="palette sets">
                      {SECTIONALIZER_SETS.filter((st) => st.control === c.id).map((st) => {
                        return (
                          <button key={st.id} type="button" title={setDisplayName(st, tx)} onClick={() => onSetClick(st)}>
                            <span className="thumb" dangerouslySetInnerHTML={{ __html: setThumb(st).svg }} />
                            <span className="cap">{setShortName(st, tx)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </>
            )}
            <div className="palette">
              {palette.map((s) => (
                <button key={s.id} type="button" title={tx(s.nameJa)} onClick={() => onPaletteClick(s.id)}>
                  <span
                    className="thumb"
                    dangerouslySetInnerHTML={{ __html: symbolToSvg(s, { padding: 4, scale: 0.62, label: tx(s.nameJa) }) }}
                  />
                  <span className="cap">{tx(s.abbr)}</span>
                </button>
              ))}
            </div>
          </section>

          {selectedArea && activeId !== null && (
            <section>
              <h3>{t('editor.selected')}</h3>
              <p className="hint">{t('area.selected')}</p>
              <p className="hint">{t('area.moveHint')}</p>
              <label className="lbl">{t('area.kindApply')}</label>
              <div className="seg" role="group" aria-label={t('area.kindApply')}>
                {AREA_KINDS.map((k) => (
                  <button key={k.id} type="button" className="btn" onClick={() => editLayer((d) => editArea(d, activeId, selectedArea.id, { kind: k.id }))}>
                    {t(AREA_KIND_LABEL[k.id])}
                  </button>
                ))}
              </div>
              <div className="cross-actions">
                <button type="button" className="btn" aria-pressed={selectedArea.hatch} onClick={() => editLayer((d) => editArea(d, activeId, selectedArea.id, { hatch: !selectedArea.hatch }))}>
                  {t('area.hatch')}
                </button>
              </div>
              <label className="lbl">{t('area.label')}</label>
              <p className="hint">{t('area.labelHelp')}</p>
              <textarea
                rows={2}
                maxLength={MAX_TEXT_LENGTH}
                value={(selectedArea.label?.lines ?? []).join('\n')}
                onChange={(e) => editLayer((d) => editArea(d, activeId, selectedArea.id, { label: e.target.value.split('\n') }), `alabel:${selectedArea.id}`)}
              />
              {selectedArea.label && (
                <>
                  <TextStyleControls
                    size={selectedArea.label.size}
                    bold={!!selectedArea.label.bold}
                    red={null}
                    onSize={(n) => editLayer((d) => editArea(d, activeId, selectedArea.id, { size: n }), `asize:${selectedArea.id}`)}
                    onBold={(b) => editLayer((d) => editArea(d, activeId, selectedArea.id, { bold: b }))}
                    onRed={() => {}}
                  />
                  <label className="lbl">{t('area.pos')}</label>
                  <div className="seg" role="group" aria-label={t('area.pos')}>
                    {AREA_LABEL_POSITIONS.map((pos) => (
                      <button key={pos} type="button" className="btn" aria-pressed={selectedArea.label?.pos === pos} onClick={() => editLayer((d) => editArea(d, activeId, selectedArea.id, { labelPos: pos }))}>
                        {t(AREA_POS_LABEL[pos])}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  editLayer((d) => removeLayerItems(d, activeId, [selectedArea.id]));
                  setSelection([]);
                }}
              >
                {t('area.remove')}
              </button>
            </section>
          )}

          {selectedLink && activeId !== null && (
            <section>
              <h3>{t('editor.selected')}</h3>
              <p className="hint">{t('link.selected')}</p>
              <label className="lbl">{t('link.shapeApply')}</label>
              <div className="seg" role="group" aria-label={t('link.shapeApply')}>
                {LINK_SHAPES.map((k) => (
                  <button key={k.id} type="button" className="btn" aria-pressed={selectedLink.shape === k.id} onClick={() => editLayer((d) => editLink(d, activeId, selectedLink.id, { shape: k.id }))}>
                    {t(LINK_SHAPE_LABEL[k.id])}
                  </button>
                ))}
              </div>
              <div className="cross-actions">
                <button type="button" className="btn" disabled={selectedLink.shape === 'straight'} aria-pressed={selectedLink.flip} onClick={() => editLayer((d) => editLink(d, activeId, selectedLink.id, { flip: !selectedLink.flip }))}>
                  {t('link.flip')}
                </button>
              </div>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  editLayer((d) => removeLayerItems(d, activeId, [selectedLink.id]));
                  setSelection([]);
                }}
              >
                {t('link.remove')}
              </button>
            </section>
          )}

          {selectedDot && activeId !== null && (
            <section>
              <h3>{t('editor.selected')}</h3>
              <p className="hint">{t('dot.selected')}</p>
              <p className="hint">{t('dot.moveHint')}</p>
              <div className="cross-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setMode('select');
                    addArrowTo(selectedDot.id);
                  }}
                >
                  {t('dot.addArrow')}
                </button>
              </div>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  editLayer((d) => removeLayerItems(d, activeId, [selectedDot.id]));
                  setSelection([]);
                }}
              >
                {t('dot.remove')}
              </button>
            </section>
          )}

          {selectedArrow && activeId !== null && (
            <section>
              <h3>{t('editor.selected')}</h3>
              <p className="hint">{t('arrow.selected')}</p>
              <p className="hint">{t('arrow.moveHint')}</p>
              <label className="lbl">{t('arrow.label')}</label>
              <p className="hint">{t('arrow.labelHelp')}</p>
              <textarea
                rows={2}
                maxLength={MAX_TEXT_LENGTH}
                value={(selectedArrow.label?.lines ?? []).join('\n')}
                onChange={(e) => editLayer((d) => editArrow(d, activeId, selectedArrow.id, { label: e.target.value.split('\n') }), `arlabel:${selectedArrow.id}`)}
              />
              {selectedArrow.label && (
                <TextStyleControls
                  size={selectedArrow.label.size}
                  bold={!!selectedArrow.label.bold}
                  red={null}
                  onSize={(n) => editLayer((d) => editArrow(d, activeId, selectedArrow.id, { size: n }), `arsize:${selectedArrow.id}`)}
                  onBold={(b) => editLayer((d) => editArrow(d, activeId, selectedArrow.id, { bold: b }))}
                  onRed={() => {}}
                />
              )}
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  editLayer((d) => removeLayerItems(d, activeId, [selectedArrow.id]));
                  setSelection([]);
                }}
              >
                {t('arrow.remove')}
              </button>
            </section>
          )}

          {selectedGround && activeId !== null && (
            <section>
              <h3>{t('editor.selected')}</h3>
              <p className="hint">{t('ground.selected')}</p>
              {selectedGround.overlaps && <p className="err">{t('ground.overlaps')}</p>}
              <label className="lbl">{t('ground.size')}</label>
              <div className="seg" role="group" aria-label={t('ground.size')}>
                {GROUND_SIZE_IDS.map((sz) => (
                  <button key={sz} type="button" className="btn" aria-pressed={selectedGround.mark === sz} onClick={() => editLayer((d) => editGround(d, activeId, selectedGround.id, { mark: sz }))}>
                    {t(CROSS_LABEL[sz])}
                  </button>
                ))}
              </div>
              <p className="hint">{t('ground.moveHint')}</p>
              <div className="cross-actions">
                <button type="button" className="btn" aria-pressed={selectedGround.lead !== 0} onClick={() => editLayer((d) => toggleGroundLead(d, activeId, selectedGround.id))}>
                  {selectedGround.lead !== 0 ? t('ground.leadOff') : t('ground.leadOn')}
                </button>
                <button type="button" className="btn" disabled={selectedGround.lead === 0} onClick={() => editLayer((d) => flipGround(d, activeId, selectedGround.id))}>
                  {t('ground.flip')}
                </button>
              </div>
              <label className="lbl">{t('ground.leadLen')}</label>
              <div className="cross-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={selectedGround.lead === 0}
                  onClick={() => editLayer((d) => editGround(d, activeId, selectedGround.id, { lead: selectedGround.lead + (selectedGround.lead > 0 ? -GROUND_STEP : GROUND_STEP) }), `lead:${selectedGround.id}`)}
                >
                  {t('ground.shorter')}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={selectedGround.lead === 0}
                  onClick={() => editLayer((d) => editGround(d, activeId, selectedGround.id, { lead: selectedGround.lead + (selectedGround.lead > 0 ? GROUND_STEP : -GROUND_STEP) }), `lead:${selectedGround.id}`)}
                >
                  {t('ground.longer')}
                </button>
              </div>
              <label className="lbl">{t('ground.dropLen')}</label>
              <div className="cross-actions">
                <button type="button" className="btn" onClick={() => editLayer((d) => editGround(d, activeId, selectedGround.id, { drop: selectedGround.drop - GROUND_STEP }), `drop:${selectedGround.id}`)}>
                  {t('ground.shorter')}
                </button>
                <button type="button" className="btn" onClick={() => editLayer((d) => editGround(d, activeId, selectedGround.id, { drop: selectedGround.drop + GROUND_STEP }), `drop:${selectedGround.id}`)}>
                  {t('ground.longer')}
                </button>
              </div>
              <label className="lbl">{t('ground.label')}</label>
              <p className="hint">{t('ground.labelHelp')}</p>
              <textarea
                rows={2}
                maxLength={MAX_TEXT_LENGTH}
                value={(selectedGround.label?.lines ?? []).join('\n')}
                onChange={(e) => editLayer((d) => editGround(d, activeId, selectedGround.id, { label: e.target.value.split('\n') }), `label:${selectedGround.id}`)}
              />
              {selectedGround.label && (
                <TextStyleControls
                  size={selectedGround.label.size}
                  bold={!!selectedGround.label.bold}
                  red={null}
                  onSize={(n) => editLayer((d) => editGround(d, activeId, selectedGround.id, { size: n }), `gsize:${selectedGround.id}`)}
                  onBold={(b) => editLayer((d) => editGround(d, activeId, selectedGround.id, { bold: b }))}
                  onRed={() => {}}
                />
              )}
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  editLayer((d) => removeLayerItems(d, activeId, [selectedGround.id]));
                  setSelection([]);
                }}
              >
                {t('ground.remove')}
              </button>
            </section>
          )}

          {selectedCross && activeId !== null && (
            <section>
              <h3>{t('editor.selected')}</h3>
              <p className="hint">{t('cross.selected')}</p>
              <label className="lbl">{t('cross.size')}</label>
              <div className="seg" role="group" aria-label={t('cross.size')}>
                {CROSS_SIZE_IDS.map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    className="btn"
                    aria-pressed={selectedCross.sizeId === sz}
                    onClick={() => editLayer((d) => setCrossSize(d, activeId, selectedCross.id, sz))}
                  >
                    {t(CROSS_LABEL[sz])}
                  </button>
                ))}
              </div>
              <p className="hint">{t('cross.moveHint')}</p>
              <div className="cross-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={selectedCross.dx === 0 && selectedCross.dy === 0}
                  onClick={() => editLayer((d) => resetCross(d, activeId, selectedCross.id))}
                >
                  {t('cross.reset')}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    if (!canAddLayerCross(docRef.current, activeId)) {
                      setLayerNote(t('layer.itemLimit.cross', { n: MAX_LAYER_ITEMS_PER_KIND }));
                      return;
                    }
                    const r = addExtraCross(docRef.current, activeId, selectedCross.id);
                    if (!r) return;
                    commitLayer(activeId, layerOf(r.doc, activeId)?.items ?? []);
                    setSelectedId(r.id);
                  }}
                >
                  {t('cross.more')}
                </button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    editLayer((d) => removeLayerItems(d, activeId, [selectedCross.id]));
                    setSelection([]);
                  }}
                >
                  {t('cross.remove')}
                </button>
              </div>
            </section>
          )}

          {selected && (
            <section>
              <h3>{t('editor.selected')}</h3>
              {selectedSymbol ? (
                <>
                  <p className="hint">
                    {tx(getSymbol(selectedSymbol.symbolId).nameJa)}
                  </p>
                  {/* 外箱の線・エリアの枠：端や角をつかんで、大きさを変えられる */}
                  {resizeInfoOf(selectedSymbol) && <p className="hint">{t('editor.resizeHint')}</p>}
                  {(() => {
                    const def = getSymbol(selectedSymbol.symbolId);
                    const fields = labelFields(def);
                    if (fields.length === 0) return null;
                    const values = selectedSymbol.values;
                    return (
                      <div className="ratings">
                        <label className="lbl">{t('editor.ratings')}</label>
                        {values ? (
                          <>
                            <p className="hint">{t('editor.ratings.help')}</p>
                            {fields.map((f) => {
                              const listId = `rating-${selectedSymbol.id}-${f.key}`;
                              const free = f.type !== 'select' || f.allowFreeInput;
                              return (
                                <label className="rating" key={f.key}>
                                  <span>{tx(f.label)}</span>
                                  {f.type === 'select' && !f.allowFreeInput ? (
                                    <select value={values[f.key] ?? ''} onChange={(e) => apply(nudgeSymbolLabel(setLabelValue(doc, selectedSymbol.id, f.key, e.target.value), selectedSymbol.id))}>
                                      <option value="">{t('editor.ratings.blank')}</option>
                                      {f.options?.map((o) => (
                                        <option key={o.value} value={o.value}>{tx(o.label)}</option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      type="text"
                                      maxLength={MAX_TEXT_LENGTH}
                                      inputMode={f.type === 'number' ? 'decimal' : undefined}
                                      list={f.type === 'select' ? listId : undefined}
                                      value={values[f.key] ?? ''}
                                      onChange={(e) => apply(nudgeSymbolLabel(setLabelValue(doc, selectedSymbol.id, f.key, e.target.value), selectedSymbol.id))}
                                    />
                                  )}
                                  {f.unit && <span className="unit">{tx(f.unit)}</span>}
                                  {free && f.type === 'select' && (
                                    <datalist id={listId}>
                                      {f.options?.map((o) => (
                                        <option key={o.value} value={o.value}>{tx(o.label)}</option>
                                      ))}
                                    </datalist>
                                  )}
                                </label>
                              );
                            })}
                          </>
                        ) : (
                          <>
                            <p className="hint">{t('editor.ratings.manual')}</p>
                            <button type="button" className="btn" onClick={() => apply(resetLabelFromFields(doc, selectedSymbol.id))}>
                              {t('editor.ratings.reset')}
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })()}
                  <label className="lbl">{t('editor.labelText')}</label>
                  <textarea
                    rows={4}
                    maxLength={MAX_TEXT_LENGTH}
                    value={selectedSymbol.label.join('\n')}
                    onChange={(e) => apply(nudgeSymbolLabel(setLabel(doc, selectedSymbol.id, e.target.value.split('\n')), selectedSymbol.id))}
                  />
                  {selectedSymbol.label.length > 0 && <p className="hint">{t('editor.labelMoveHint')}</p>}
                </>
              ) : selected.kind === 'text' ? (
                <p className="hint">{t('editor.textInWindow')}</p>
              ) : (
                <>
                  <p className="hint">
                    {selected.kind === 'wire'
                      ? t('editor.wireSelected')
                      : t('editor.frameSelected')}
                  </p>
                  {selected.kind === 'wire' && (
                    <>
                      <label className="lbl">{t('editor.lineKind')}</label>
                      <span className="wire-kinds" role="group" aria-label={t('editor.lineKind')}>
                        {([false, true] as const).map((dashed) => (
                          <button
                            key={String(dashed)}
                            type="button"
                            className="line-kind"
                            aria-pressed={!!selected.dashed === dashed}
                            disabled={sheetView}
                            title={t(dashed ? 'editor.lineDashed' : 'editor.lineSolid')}
                            aria-label={t(dashed ? 'editor.lineDashed' : 'editor.lineSolid')}
                            onClick={() => apply(setWireKind(doc, [selected.id], dashed))}
                          >
                            <svg width="44" height="10" viewBox="0 0 44 10" aria-hidden="true">
                              <line x1="2" y1="5" x2="42" y2="5" stroke="currentColor" strokeWidth="2" strokeDasharray={dashed ? '6 4' : undefined} />
                            </svg>
                            <span>{t(dashed ? 'editor.lineDashedShort' : 'editor.lineSolid')}</span>
                          </button>
                        ))}
                      </span>
                    </>
                  )}
                </>
              )}
            </section>
          )}
          {/* スマホ：「閉じる」は、枠の下端に固定する（スクロールしても、いつも押せる。広い画面では出さない） */}
          <button type="button" className="btn side-close primary" onClick={() => setSideOpen(false)}>
            {t('common.close')}
          </button>
        </aside>
      </div>
    </div>
  );
}
