/**
 * PDF に文字として入っている文字を、位置つきで取り出す（第21弾 項目20の6）。画面の部品に頼らない、計算だけ。
 * 位置は、ページ全体を100%とした、左上からの位置（その文字の左下の点）。ページの回転があっても、見えているとおりの位置にする。
 */
import type { PdfTextTuple } from '@zumen/ai';
import { MAX_PDF_TEXT_ITEMS } from '@zumen/ai';

/** pdf.js の、文字1まとまり（必要な部分だけ） */
export interface RawTextItem {
  str: string;
  /** 文字の変換行列 [a,b,c,d,e,f]（PDFの座標。e,f が、文字の左下の点） */
  transform: number[];
}

/** 2つの変換行列の積（pdf.js の Util.transform と同じ。v を先に、t を後に掛ける） */
function multiply(v: number[], t: number[]): number[] {
  return [
    v[0]! * t[0]! + v[2]! * t[1]!,
    v[1]! * t[0]! + v[3]! * t[1]!,
    v[0]! * t[2]! + v[2]! * t[3]!,
    v[1]! * t[2]! + v[3]! * t[3]!,
    v[0]! * t[4]! + v[2]! * t[5]! + v[4]!,
    v[1]! * t[4]! + v[3]! * t[5]! + v[5]!,
  ];
}

/**
 * 文字のまとまりを、位置（%）つきの一覧にする。
 * @param viewportTransform pdf.js の viewport.transform（scale 1。PDF の座標 → 見えている向きの、左上が原点の座標）
 * @param pageW 見えている向きでの、ページの幅（pt）
 * @param pageH 同じく、高さ（pt）
 * 空の文字は除く。同じ文字が、ほぼ同じ位置に重なっているもの（太字に見せる二重打ちなど）は、1つにする。
 * 多すぎる（MAX_PDF_TEXT_ITEMS を超える）ときは、null（一覧を付けない）。
 */
export function pdfTextItems(raw: RawTextItem[], viewportTransform: number[], pageW: number, pageH: number): PdfTextTuple[] | null {
  if (!(pageW > 0) || !(pageH > 0)) return null;
  const out: PdfTextTuple[] = [];
  const seen = new Set<string>();
  for (const it of raw) {
    const s = it.str.replace(/\s+/g, ' ').trim();
    if (s === '' || it.transform.length < 6) continue;
    const m = multiply(viewportTransform, it.transform);
    const x = Math.round(Math.min(100, Math.max(0, (m[4]! / pageW) * 100)) * 10) / 10;
    const y = Math.round(Math.min(100, Math.max(0, (m[5]! / pageH) * 100)) * 10) / 10;
    const key = `${s}@${x},${y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([x, y, s]);
  }
  if (out.length === 0 || out.length > MAX_PDF_TEXT_ITEMS) return null;
  return out;
}
