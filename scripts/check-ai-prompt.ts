/**
 * AIへの指示文と、返してもらう形の検査（第18弾 E）。AIには頼まない。
 *   ・質問に「どの部分か（where）」がある（返す形・取り込み）
 *   ・2か所目以降のエリアも読み取る指示があり、どの項目に a2:（エリア）・__2（2件目）を付けるかが、まとまりごとに書いてある（読み取り精度 1-1）
 *   ・利用者が選んでいる言葉（日本語以外）で、質問・注意書きを書いてもらう指示が、ユーザー側の指示文に入る（日本語・不明な言葉は、足さない）
 *   ・言葉の指示は、キャッシュされるシステム側の指示文に入れない（言葉ごとに、キャッシュが分かれてしまうため）
 */
import { buildAnalysisSchema, buildSystemPrompt, buildUserPrompt, parseAnalysisOutput } from '../packages/ai/src/index.ts';

let failed = 0;
const fail = (m: string) => {
  console.error(`  NG: ${m}`);
  failed++;
};
console.log('■ AIへの指示文と、返してもらう形（第18弾 E）');

const schema = JSON.stringify(buildAnalysisSchema());
const qs = (buildAnalysisSchema() as any).properties.questions.items;
if (!qs.required.includes('where') || !qs.properties.where) fail('質問の形に、where（どの部分か）がありません');
if (!schema.includes('where')) fail('返してもらう形に、where がありません');

const parsed = parseAnalysisOutput({ answers: [], uncertain: [], evidence: [], notes: [], questions: [{ questionId: 'sectionalizer', where: '図の最上部', ask: 'どれですか', why: '変わるため' }] });
if (parsed.result.questions[0]?.where !== '図の最上部') fail('受け取った質問の where が、取り込まれていません');
const noWhere = parseAnalysisOutput({ answers: [], uncertain: [], evidence: [], notes: [], questions: [{ questionId: '', ask: 'どれですか', why: '' }] });
if (noWhere.result.questions.length !== 1) fail('where が無い質問（古い返し方）が、取り込めません');
const badId = parseAnalysisOutput({ answers: [], uncertain: [], evidence: [], notes: [], questions: [{ questionId: '<script>x', where: '', ask: 'どれですか', why: '' }, { questionId: 'a2:trCapacity__2', where: '', ask: '容量は？', why: '' }] });
if (badId.result.questions[0]?.questionId !== '' || badId.result.questions[0]?.ask !== 'どれですか') fail('アプリの質問に無い項目ID（<script>x）を、質問の項目IDとして取り込んでいます');
if (badId.result.questions[1]?.questionId !== 'a2:trCapacity__2') fail('2か所目・2台目の項目ID（a2:trCapacity__2）を、質問の項目IDとして取り込めません');

const sys = buildSystemPrompt();
if (!sys.includes('where：')) fail('指示文に、where の書き方がありません');
// 以前は「2か所目以降は読み取らない」と書いてあり、2か所以上の図面が、ほとんど読み取れなかった（読み取り精度 1-1）
for (const ng of ['1か所目のぶんだけ', '入力画面で答えてください', '読み取らず、questions に「2か所目']) if (sys.includes(ng)) fail(`指示文に、2か所目以降を読み取らない決まり（${ng}）が残っています`);
if (!sys.includes('2か所目以降も、1か所目と同じように読み取ります')) fail('指示文に、2か所目以降も読み取る決まりがありません');
for (const [group, sample] of [['受電設備の構成', 'a2:'], ['変圧器', 'a2:'], ['エリア間の接続（送り出し）', 'a2:'], ['受電設備エリア', '__2']] as const) {
  const block = sys.split('\n【').find((b) => b.startsWith(`${group}】`)) ?? '';
  if (!block) fail(`項目の一覧に、まとまり「${group}」がありません`);
  else if (!block.split('\n').slice(1, 4).some((l) => l.includes(sample))) fail(`まとまり「${group}」に、${sample} の付け方が書いてありません`);
}
if (!/a2:trCapacity__2/.test(sys)) fail('エリアと繰り返しが重なるときの書き方（a2:trCapacity__2）の例がありません');
if (!sys.includes('【条件：')) fail('項目の一覧に、答える条件が書いてありません');
// 変圧器の記号と文字の読み方（読み取り精度 2-1）：丸の上下・印・空の丸は単相3線式・「3φ300kVA」の 3φ は容量ではない
for (const [what, text] of [
  ['上の丸が一次側', '上の丸が一次側'],
  ['上Δ・下Y が Δ-Y', '上の丸が Δ、下の丸が Y → tr-3p-dy'],
  ['上Y・下Δ が Y-Δ', '上の丸が Y、下の丸が Δ → tr-3p-yd'],
  ['空の丸は単相3線式', '丸の中が空（何も描いていない）→ tr-1p'],
  ['文字の Δ-Y は左が一次', '左が一次側、右が二次側'],
  ['3φ は容量ではない', '「3φ300kVA」の「3φ」は三相という意味で、容量ではありません'],
  ['変圧器ごとに __2', 'trConnection__2・trCapacity__2'],
  ['よくある組み合わせで推測しない', '「動力の変圧器は Δ-Y が多い」）から推測しないでください'],
  ['上の丸と下の丸の印を evidence に書く', 'evidence に、上の丸と下の丸の中に見えた印を、別々に書いてください'],
] as const) if (!sys.includes(text)) fail(`指示文に、変圧器の読み方（${what}）がありません`);
if (sys.includes('書かれていないときは、答えに入れないでください。変圧器の用途')) fail('指示文に、結線方式を丸の中の印から読まない古い決まりが残っています');
// キュービクルメーカーの単線接続図（読み取り精度 2-3・2-4）：仕様書と取り違えず構成も読む・機器番号・タップの R・励突抑制開閉器・ダウントランス
for (const [what, text] of [
  ['単線接続図は構成も読む', '既存の図面と同じく、構成も含めて、全部を読み取ってください'],
  ['機器番号 52・89・51・27', '27（27PR など）・「U<」＝不足電圧継電器（UVR）'],
  ['タップは R が定格', '枠で囲んだもの・「R」が付いたものが、定格のタップです'],
  ['励突抑制開閉器', 'hasInrush を yes にし'],
  ['2×CT は1組', '「2×CT」「3×CT」は、CT が 2個・3個で、1組です'],
  ['避雷器の開閉器', '直接つながっているときは、laSwitch は none です'],
  ['ダウントランスは描かない', '単線結線図には描きません。** 読み取らず、変圧器の台数（transformerCount）にも数えず'],
  ['補助変圧器は蓄電所', '補助変圧器は、今のところ、蓄電所（蓄電池設備のある所）にだけあります'],
  ['容量は読んだ数字のまま（近い値に直さない）', '読んだ数字を変えずに、そのまま答え'],
  ['電灯および動力のV結線の容量', '電灯の分を trCapacityLight、動力の分を trCapacityPower に答え'],
  ['三巻線変圧器の容量', '一次・二次・三次を trCapacityW1・trCapacityW2・trCapacityW3 に答えます'],
  ['丸が空の単相2線は、書いてあるときだけ', '丸が空のときは、「単相2線」「1φ2W」とはっきり書かれているときだけ tr-1p-2w'],
] as const) if (!sys.includes(text)) fail(`指示文に、メーカーの単線接続図の読み方（${what}）がありません`);
for (const id of ['hasInrush', 'relayType', 'laSwitch', 'trVoltage', 'cableCrossSection', 'hasAuxTr', 'auxTrVoltage', 'transformerCount']) if (!new RegExp(`\\n  - ${id}: `).test(sys)) fail(`指示文の読み方で使っている項目 ${id} が、項目の一覧にありません（IDが変わった？）`);
for (const w of ['English', 'français', '简体中文', '한국어']) if (sys.includes(w)) fail(`システム側の指示文に、言葉の指示（${w}）が入っています（キャッシュが分かれます）`);

const base = buildUserPrompt({});
if (buildUserPrompt({}, 'ja') !== base) fail('日本語のとき、言葉の指示が足されています');
if (buildUserPrompt({}, 'xx') !== base) fail('知らない言葉のとき、言葉の指示が足されています');
for (const [lang, name] of [['en', 'English'], ['fr', 'français'], ['zh', '简体中文'], ['ko', '한국어']] as const) {
  const p = buildUserPrompt({}, lang);
  if (!p.includes(name) || !p.includes('where・ask・why')) fail(`${lang}：言葉の指示が、ユーザー側の指示文に入っていません`);
}

if (failed === 0) console.log('\n✓ 質問の where・2か所目以降の読み取り・言葉の指示は、そろっています');
else console.error(`\n✗ ${failed}件の問題があります`);
process.exit(failed === 0 ? 0 : 1);
