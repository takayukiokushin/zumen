import { dedupeIds, tidyDoc } from './doc.ts';
import type { Doc } from './doc.ts';
import { carryOver } from './layers.ts';
import { convertDocOnWire, migrateBattery, migrateOnWire, needsBatteryMigration, needsOnWireMigration } from './onwireMigrate.ts';

/**
 * 保存してあった図面を、図面の画面で開くときの手順（図面の画面と、古い案件の検査で、同じものを使う。最終デバッグ第3回 コ5）。
 *   ・手で直していない図面：いまの回答から作り直した図面に、印刷の向きとレイヤー（停電範囲図など）を引き継ぐ
 *   ・手で直した図面：古い形の VCT・CT・ZCT（縦線つき）と、古い外形の蓄電池ユニットを、新しい形に直し、番号の重なりを直し、一度「整える」を通す。
 *     自動で作った図面の控えが無い古い図面は、いまの回答から作った図面を控えにする
 * upgraded：古い形を直したか（図面の画面で、知らせを出すのに使う）
 */
export function openSavedDoc(generated: Doc, initialDoc: Doc | null | undefined): { doc: Doc; upgraded: boolean } {
  if (!initialDoc || initialDoc.edited !== true) {
    return { doc: initialDoc ? dedupeIds(carryOver(generated, initialDoc)) : generated, upgraded: false };
  }
  const migrate = needsOnWireMigration(initialDoc);
  const start1 = migrate ? (initialDoc.base ? migrateOnWire(initialDoc, generated) : convertDocOnWire(initialDoc)) : initialDoc;
  const migrateBatt = needsBatteryMigration(start1);
  const start0 = migrateBatt ? migrateBattery(start1) : start1;
  const tidy = tidyDoc(dedupeIds(start0));
  return { doc: tidy.base ? tidy : { ...tidy, base: generated.base }, upgraded: migrate || migrateBatt };
}
