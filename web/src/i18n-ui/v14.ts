/**
 * Strings added by V10 payment distribution (customer prices unchanged): every tier sends exactly 0.5 IMD to the
 * Swarm, and the rest of the price is escrowed (refundable on failure, late or missing report) and, after a verified
 * on-time report, split 50% burn / 25% wallet 1 / 25% wallet 2. One English key list and one row per language,
 * aligned by index. The worker's own translations, not reviewed by native speakers. "IMD", "Swarm", numbers and
 * {placeholders} are unchanged. English and Nigerian English (en-NG) use the source text.
 */
export const V14_KEYS = [
  "This order was paid through the IMD PICKS payment contract. Everything except the 0.5 IMD Swarm share is refundable to the paying wallet. Open My Research with that wallet to claim it.",
  "This order was refunded: everything except the 0.5 IMD Swarm share went back to the paying wallet.",
  "Approve exactly the tier price if needed, then confirm one payment to the IMD PICKS payment contract ({c}). 0.5 IMD pays the Swarm job, whatever the number of events. The rest of the price is refundable if the job fails, if the report is not delivered by the deadline shown at checkout (before your earliest event starts), or if its files cannot be verified within 6 hours. Every transfer is public on Etherscan, and the token is {k} (18 decimals).",
  "The refund reserve is funded separately and is not part of your payment. While it holds funds it returns the 0.5 IMD Swarm share after a Swarm failure, an unverifiable report or no report by the deadline; refusals and late reports are not topped up.",
  "Every selection sends the same 0.5 IMD to the Swarm job, the Intake's full price for one complete analysis of up to 14 events. The rest of a larger price adds to the burn and the developer rewards. Gas is extra and goes to the Ethereum network, not to IMD PICKS.",
] as const;

const FR = [
  "Cette commande a été payée via le contrat de paiement IMD PICKS. Tout sauf la part de 0.5 IMD du Swarm est remboursable au portefeuille payeur. Ouvrez Mes recherches avec ce portefeuille pour la récupérer.",
  "Cette commande a été remboursée : tout sauf la part de 0.5 IMD du Swarm est revenu au portefeuille payeur.",
  "Approuvez exactement le prix du palier si nécessaire, puis confirmez un seul paiement au contrat de paiement IMD PICKS ({c}). 0.5 IMD paie la tâche du Swarm, quel que soit le nombre d'événements. Le reste du prix est remboursable si la tâche échoue, si le rapport n'est pas livré avant l'échéance affichée au paiement (avant le début de votre premier événement) ou si ses fichiers ne peuvent pas être vérifiés sous 6 heures. Chaque transfert est public sur Etherscan, et le jeton est {k} (18 décimales).",
  "La réserve de remboursement est financée séparément et ne fait pas partie de votre paiement. Tant qu'elle contient des fonds, elle rend la part de 0.5 IMD du Swarm après un échec du Swarm, un rapport invérifiable ou l'absence de rapport à l'échéance ; les refus et les rapports en retard ne sont pas complétés.",
  "Chaque sélection envoie les mêmes 0.5 IMD à la tâche du Swarm, le prix complet de l'Intake pour une analyse complète de 14 événements au plus. Le reste d'un prix plus élevé s'ajoute au burn et aux récompenses des développeurs. Le gas est en plus et va au réseau Ethereum, pas à IMD PICKS.",
];
const ES = [
  "Este pedido se pagó con el contrato de pago de IMD PICKS. Todo salvo la parte de 0.5 IMD del Swarm es reembolsable a la cartera que pagó. Abre Mi investigación con esa cartera para reclamarlo.",
  "Este pedido se reembolsó: todo salvo la parte de 0.5 IMD del Swarm volvió a la cartera que pagó.",
  "Aprueba exactamente el precio del nivel si hace falta y confirma un único pago al contrato de pago de IMD PICKS ({c}). 0.5 IMD paga el trabajo del Swarm, sea cual sea el número de eventos. El resto del precio es reembolsable si el trabajo falla, si el informe no se entrega antes del plazo mostrado al pagar (antes de que empiece tu primer evento) o si sus archivos no se pueden verificar en 6 horas. Cada transferencia es pública en Etherscan y el token es {k} (18 decimales).",
  "La reserva de reembolso se financia aparte y no forma parte de tu pago. Mientras tenga fondos, devuelve la parte de 0.5 IMD del Swarm tras un fallo del Swarm, un informe no verificable o la falta de informe en plazo; los rechazos y los informes tardíos no se completan.",
  "Cada selección envía los mismos 0.5 IMD al trabajo del Swarm, el precio completo del Intake para un análisis completo de hasta 14 eventos. El resto de un precio mayor se suma a la quema y a las recompensas de los desarrolladores. El gas es aparte y va a la red Ethereum, no a IMD PICKS.",
];
const PT = [
  "Este pedido foi pago pelo contrato de pagamento da IMD PICKS. Tudo exceto a parte de 0.5 IMD do Swarm é reembolsável à carteira pagadora. Abra Minhas pesquisas com essa carteira para resgatar.",
  "Este pedido foi reembolsado: tudo exceto a parte de 0.5 IMD do Swarm voltou à carteira pagadora.",
  "Aprove exatamente o preço do nível, se necessário, e confirme um único pagamento ao contrato de pagamento da IMD PICKS ({c}). 0.5 IMD paga o trabalho do Swarm, qualquer que seja o número de eventos. O resto do preço é reembolsável se o trabalho falhar, se o relatório não for entregue até o prazo mostrado no pagamento (antes do início do seu primeiro evento) ou se os arquivos não puderem ser verificados em 6 horas. Cada transferência é pública no Etherscan, e o token é {k} (18 casas decimais).",
  "A reserva de reembolso é financiada à parte e não faz parte do seu pagamento. Enquanto tiver fundos, devolve a parte de 0.5 IMD do Swarm após uma falha do Swarm, um relatório não verificável ou a falta de relatório no prazo; recusas e relatórios atrasados não são complementados.",
  "Toda seleção envia os mesmos 0.5 IMD ao trabalho do Swarm, o preço integral do Intake para uma análise completa de até 14 eventos. O resto de um preço maior vai para a queima e para as recompensas dos desenvolvedores. O gas é à parte e vai para a rede Ethereum, não para a IMD PICKS.",
];
const IT = [
  "Questo ordine è stato pagato tramite il contratto di pagamento IMD PICKS. Tutto tranne la quota di 0.5 IMD dello Swarm è rimborsabile al portafoglio pagante. Apri Le mie ricerche con quel portafoglio per riscuoterlo.",
  "Questo ordine è stato rimborsato: tutto tranne la quota di 0.5 IMD dello Swarm è tornato al portafoglio pagante.",
  "Approva esattamente il prezzo della fascia se serve, poi conferma un solo pagamento al contratto di pagamento IMD PICKS ({c}). 0.5 IMD paga il lavoro dello Swarm, qualunque sia il numero di eventi. Il resto del prezzo è rimborsabile se il lavoro fallisce, se il report non arriva entro la scadenza mostrata al pagamento (prima dell'inizio del tuo primo evento) o se i suoi file non possono essere verificati entro 6 ore. Ogni trasferimento è pubblico su Etherscan e il token è {k} (18 decimali).",
  "La riserva rimborsi è finanziata a parte e non fa parte del tuo pagamento. Finché contiene fondi restituisce la quota di 0.5 IMD dello Swarm dopo un errore dello Swarm, un report non verificabile o nessun report entro la scadenza; rifiuti e report in ritardo non vengono integrati.",
  "Ogni selezione invia gli stessi 0.5 IMD al lavoro dello Swarm, il prezzo pieno dell'Intake per un'analisi completa fino a 14 eventi. Il resto di un prezzo più alto va al burn e ai compensi degli sviluppatori. Il gas è a parte e va alla rete Ethereum, non a IMD PICKS.",
];
const RU = [
  "Этот заказ оплачен через платёжный контракт IMD PICKS. Всё, кроме доли Swarm в 0.5 IMD, возвращается на кошелёк плательщика. Откройте «Мои исследования» с этим кошельком, чтобы получить возврат.",
  "По этому заказу сделан возврат: всё, кроме доли Swarm в 0.5 IMD, вернулось на кошелёк плательщика.",
  "При необходимости одобрите ровно цену уровня, затем подтвердите один платёж в платёжный контракт IMD PICKS ({c}). 0.5 IMD оплачивает задачу Swarm при любом числе событий. Остальная часть цены возвращается, если задача не выполнена, если отчёт не доставлен к сроку, показанному при оплате (до начала вашего первого события), или если его файлы нельзя проверить за 6 часов. Каждый перевод публичен в Etherscan, токен — {k} (18 знаков).",
  "Резерв возвратов пополняется отдельно и не входит в ваш платёж. Пока в нём есть средства, он возвращает долю Swarm в 0.5 IMD после сбоя Swarm, непроверяемого отчёта или отсутствия отчёта к сроку; отказы и поздние отчёты не дополняются.",
  "Каждая подборка отправляет в задачу Swarm одни и те же 0.5 IMD — полную цену Intake за один полный анализ до 14 событий. Остаток более высокой цены идёт на сжигание и вознаграждения разработчиков. Газ оплачивается отдельно и идёт сети Ethereum, а не IMD PICKS.",
];
const JA = [
  "この注文は IMD PICKS の支払いコントラクトで支払われました。Swarm 分の 0.5 IMD を除く全額が支払いウォレットに返金されます。そのウォレットでマイリサーチを開いて受け取ってください。",
  "この注文は返金されました。Swarm 分の 0.5 IMD を除く全額が支払いウォレットに戻りました。",
  "必要ならティア価格ちょうどを承認し、IMD PICKS の支払いコントラクト（{c}）への支払いを1回だけ確定します。イベント数にかかわらず 0.5 IMD が Swarm のジョブ代です。ジョブが失敗した場合、決済時に表示された期限（最初のイベント開始前）までにレポートが届かない場合、または6時間以内にファイルを検証できない場合、残りの金額は返金されます。すべての送金は Etherscan で公開され、トークンは {k}（小数点以下18桁）です。",
  "返金リザーブは別途資金が入れられ、お客様の支払いには含まれません。資金がある間は、Swarm の失敗、検証できないレポート、期限までにレポートがない場合に Swarm 分の 0.5 IMD を返します。拒否と遅延レポートは補填されません。",
  "どの選択でも Swarm のジョブには同じ 0.5 IMD が送られます。これは最大14イベントの完全な分析1件に対する Intake の全額です。より高い価格の残りはバーンと開発者報酬に回ります。ガス代は別途で、IMD PICKS ではなく Ethereum ネットワークに支払われます。",
];
const ZH = [
  "此订单通过 IMD PICKS 支付合约付款。除 Swarm 的 0.5 IMD 份额外，其余全部可退还到付款钱包。请用该钱包打开“我的研究”领取。",
  "此订单已退款：除 Swarm 的 0.5 IMD 份额外，其余全部已退回付款钱包。",
  "如有需要，请准确授权该档位价格，然后向 IMD PICKS 支付合约（{c}）确认一笔付款。无论赛事数量多少，0.5 IMD 支付 Swarm 任务。如果任务失败、报告未在结账时显示的截止时间（您最早的赛事开始前）送达，或其文件无法在 6 小时内验证，其余价格可退还。每笔转账都在 Etherscan 上公开，代币为 {k}（18 位小数）。",
  "退款储备单独注资，不属于您的付款。只要储备中有资金，在 Swarm 失败、报告无法验证或截止时间前没有报告时，它会退还 Swarm 的 0.5 IMD 份额；拒绝和迟到的报告不予补足。",
  "每个选择都向 Swarm 任务发送相同的 0.5 IMD，即 Intake 对最多 14 场赛事的一次完整分析的全额价格。更高价格的其余部分用于销毁和开发者奖励。Gas 另付，归以太坊网络，而非 IMD PICKS。",
];
const TH = [
  "คำสั่งซื้อนี้ชำระผ่านสัญญาชำระเงินของ IMD PICKS ทุกส่วนยกเว้นส่วนของ Swarm 0.5 IMD ขอคืนได้ไปยังกระเป๋าที่จ่าย เปิดงานวิจัยของฉันด้วยกระเป๋านั้นเพื่อรับคืน",
  "คำสั่งซื้อนี้คืนเงินแล้ว: ทุกส่วนยกเว้นส่วนของ Swarm 0.5 IMD กลับไปยังกระเป๋าที่จ่ายแล้ว",
  "อนุมัติเท่ากับราคาระดับพอดีหากจำเป็น แล้วยืนยันการชำระเงินหนึ่งครั้งไปยังสัญญาชำระเงินของ IMD PICKS ({c}) 0.5 IMD จ่ายค่างานของ Swarm ไม่ว่าจะมีกี่รายการ ส่วนที่เหลือของราคาขอคืนได้หากงานล้มเหลว หากรายงานไม่ส่งภายในกำหนดที่แสดงตอนชำระเงิน (ก่อนรายการแรกของคุณเริ่ม) หรือหากตรวจสอบไฟล์ไม่ได้ภายใน 6 ชั่วโมง ทุกการโอนเปิดเผยบน Etherscan และโทเคนคือ {k} (ทศนิยม 18 หลัก)",
  "เงินสำรองคืนเงินได้รับทุนแยกต่างหากและไม่ใช่ส่วนหนึ่งของการชำระเงินของคุณ ขณะที่ยังมีเงิน จะคืนส่วนของ Swarm 0.5 IMD หลัง Swarm ล้มเหลว รายงานตรวจสอบไม่ได้ หรือไม่มีรายงานภายในกำหนด การปฏิเสธและรายงานล่าช้าจะไม่ได้รับเงินเติม",
  "ทุกการเลือกส่ง 0.5 IMD เท่ากันไปยังงานของ Swarm ซึ่งเป็นราคาเต็มของ Intake สำหรับการวิเคราะห์ที่สมบูรณ์หนึ่งครั้งไม่เกิน 14 รายการ ส่วนที่เหลือของราคาที่สูงกว่าจะไปที่การเผาและรางวัลนักพัฒนา ค่าแก๊สแยกต่างหากและจ่ายให้เครือข่าย Ethereum ไม่ใช่ IMD PICKS",
];
const PCM = [
  "Dis order na IMD PICKS payment contract dem take pay am. Everything wey no be the 0.5 IMD Swarm share fit return go the wallet wey pay. Open My Research with that wallet to collect am.",
  "Dis order don refund: everything wey no be the 0.5 IMD Swarm share don go back to the wallet wey pay.",
  "Approve exactly the tier price if e need am, then confirm one payment to IMD PICKS payment contract ({c}). 0.5 IMD go pay for the Swarm work, no matter how many events. The rest of the price fit return if the work fail, if report no land before the deadline wey checkout show (before your first event start), or if dem no fit verify the files inside 6 hours. Every transfer dey public for Etherscan, and the token na {k} (18 decimals).",
  "Refund reserve get im own separate money and e no be part of your payment. As long as money dey inside, e go return the 0.5 IMD Swarm share after Swarm fail, report wey dem no fit verify, or no report by the deadline; refusal and late report no dey get top-up.",
  "Every selection dey send the same 0.5 IMD go the Swarm work, na the Intake full price for one complete analysis of up to 14 events. The rest of bigger price dey go burn and developer rewards. Gas na extra and e dey go Ethereum network, no be IMD PICKS.",
];

const row = (r: string[]) => Object.fromEntries(V14_KEYS.map((k, i) => [k, r[i]]));
export const V14: Record<string, Record<string, string>> = { fr: row(FR), es: row(ES), pt: row(PT), it: row(IT), ru: row(RU), ja: row(JA), zh: row(ZH), th: row(TH), pcm: row(PCM) };
