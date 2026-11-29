/**
 * Strings added by the V10.1 revision: the delivered-but-unverified report state, the verification-expiry refund, and
 * the corrected Swarm funding claim (0.5 IMD opens one Swarm job; V10 depth at V9 quality is not yet verified).
 * One English key list and one row per language, aligned by index. The worker's own translations, not reviewed by
 * native speakers. "IMD", "Swarm", "Intake", numbers and {placeholders} are unchanged. English and en-NG use the source.
 */
export const V15_KEYS = [
  "Report received. We're checking its files.",
  "We couldn't verify the report within 6 hours. You can get {r} IMD back now.",
  "0.5 IMD opens one Swarm job for your selection, at the Intake's flat price for up to 14 events. The rest of a larger price adds to the burn and the developer rewards. Gas is extra and goes to the Ethereum network, not to IMD PICKS.",
] as const;

const FR = [
  "Rapport reçu. Nous vérifions ses fichiers.",
  "Nous n'avons pas pu vérifier le rapport en 6 heures. Vous pouvez récupérer {r} IMD maintenant.",
  "0.5 IMD ouvre une tâche du Swarm pour votre sélection, au prix fixe de l'Intake pour 14 événements au plus. Le reste d'un prix plus élevé s'ajoute au burn et aux récompenses des développeurs. Le gas est en plus et va au réseau Ethereum, pas à IMD PICKS.",
];
const ES = [
  "Informe recibido. Estamos comprobando sus archivos.",
  "No pudimos verificar el informe en 6 horas. Puedes recuperar {r} IMD ahora.",
  "0.5 IMD abre un trabajo del Swarm para tu selección, al precio fijo del Intake para hasta 14 eventos. El resto de un precio mayor se suma a la quema y a las recompensas de los desarrolladores. El gas es aparte y va a la red Ethereum, no a IMD PICKS.",
];
const PT = [
  "Relatório recebido. Estamos verificando os arquivos.",
  "Não conseguimos verificar o relatório em 6 horas. Você pode recuperar {r} IMD agora.",
  "0.5 IMD abre um trabalho do Swarm para a sua seleção, ao preço fixo do Intake para até 14 eventos. O resto de um preço maior vai para a queima e para as recompensas dos desenvolvedores. O gas é à parte e vai para a rede Ethereum, não para a IMD PICKS.",
];
const IT = [
  "Report ricevuto. Stiamo controllando i suoi file.",
  "Non siamo riusciti a verificare il report entro 6 ore. Puoi riavere {r} IMD adesso.",
  "0.5 IMD apre un lavoro dello Swarm per la tua selezione, al prezzo fisso dell'Intake fino a 14 eventi. Il resto di un prezzo più alto va al burn e ai compensi degli sviluppatori. Il gas è a parte e va alla rete Ethereum, non a IMD PICKS.",
];
const RU = [
  "Отчёт получен. Мы проверяем его файлы.",
  "Не удалось проверить отчёт за 6 часов. Вы можете вернуть {r} IMD сейчас.",
  "0.5 IMD открывает одну задачу Swarm для вашей подборки по фиксированной цене Intake до 14 событий. Остаток более высокой цены идёт на сжигание и вознаграждения разработчиков. Газ оплачивается отдельно и идёт сети Ethereum, а не IMD PICKS.",
];
const JA = [
  "レポートを受け取りました。ファイルを確認しています。",
  "6時間以内にレポートを検証できませんでした。今すぐ {r} IMD を取り戻せます。",
  "0.5 IMD で、選択した内容について Swarm のジョブが1件開かれます。これは最大14イベントに対する Intake の定額料金です。より高い価格の残りはバーンと開発者報酬に回ります。ガス代は別途で、IMD PICKS ではなく Ethereum ネットワークに支払われます。",
];
const ZH = [
  "已收到报告。我们正在检查其文件。",
  "我们未能在 6 小时内验证该报告。您现在可以取回 {r} IMD。",
  "0.5 IMD 为您的选择开启一个 Swarm 任务，即 Intake 对最多 14 场赛事的固定价格。更高价格的其余部分用于销毁和开发者奖励。Gas 另付，归以太坊网络，而非 IMD PICKS。",
];
const TH = [
  "ได้รับรายงานแล้ว เรากำลังตรวจสอบไฟล์ของรายงาน",
  "เราไม่สามารถยืนยันรายงานได้ภายใน 6 ชั่วโมง คุณรับคืน {r} IMD ได้แล้วตอนนี้",
  "0.5 IMD เปิดงาน Swarm หนึ่งงานสำหรับการเลือกของคุณ ในราคาคงที่ของ Intake สำหรับสูงสุด 14 รายการ ส่วนที่เหลือของราคาที่สูงกว่าจะไปที่การเผาและรางวัลของนักพัฒนา ค่า gas จ่ายแยกและไปที่เครือข่าย Ethereum ไม่ใช่ IMD PICKS",
];
const PCM = [
  "Report don land. We dey check im files.",
  "We no fit verify the report inside 6 hours. You fit collect {r} IMD back now.",
  "0.5 IMD dey open one Swarm work for your selection, na the Intake fixed price for up to 14 events. The rest of bigger price dey go burn and developer rewards. Gas na extra and e dey go Ethereum network, no be IMD PICKS.",
];

const row = (r: string[]) => Object.fromEntries(V15_KEYS.map((k, i) => [k, r[i]]));
export const V15: Record<string, Record<string, string>> = { fr: row(FR), es: row(ES), pt: row(PT), it: row(IT), ru: row(RU), ja: row(JA), zh: row(ZH), th: row(TH), pcm: row(PCM) };
