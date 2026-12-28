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
