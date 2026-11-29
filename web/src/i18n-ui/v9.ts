/**
 * Strings added by the payment-engine revision that removed the paid re-run (an order is charged exactly 1 IMD once;
 * a failed or timed-out order refunds 0.5 IMD) and made the public report page read the linked escrow order.
 * One English key list and one row per language, aligned by index. The worker's own translations, not reviewed by
 * native speakers. "IMD", "Swarm", numbers and {placeholders} are unchanged.
 */
export const V9_KEYS = [
  "The Swarm could not complete this research. Get 0.5 IMD back now; the other 0.5 IMD paid for the Swarm job. To try again, start a new analysis for 1 IMD.",
  "This order was paid through the IMD PICKS payment contract. 0.5 IMD is refundable to the paying wallet. Open My Research with that wallet to claim it.",
  "This order was refunded: 0.5 IMD went back to the paying wallet.",
  "This attempt ended. Open My Research for the current order status.",
  "There is no paid re-run: each order is charged 1 IMD once. After a refund, a new analysis is a new 1 IMD order. Orders paid before the payment contract keep the earlier four-payment terms.",
] as const;

const FR = [
  "Le Swarm n'a pas pu terminer cette recherche. Récupérez 0,5 IMD maintenant ; les 0,5 IMD restants ont payé la tâche du Swarm. Pour réessayer, lancez une nouvelle analyse pour 1 IMD.",
  "Cette commande a été payée via le contrat de paiement IMD PICKS. 0,5 IMD est remboursable au portefeuille payeur. Ouvrez Mes recherches avec ce portefeuille pour le récupérer.",
  "Cette commande a été remboursée : 0,5 IMD est retourné au portefeuille payeur.",
  "Cette tentative est terminée. Ouvrez Mes recherches pour voir l'état actuel de la commande.",
  "Pas de relance payante : chaque commande est facturée 1 IMD une seule fois. Après un remboursement, une nouvelle analyse est une nouvelle commande à 1 IMD. Les commandes payées avant le contrat de paiement gardent les anciennes conditions à quatre paiements.",
];
const ES = [
  "El Swarm no pudo completar esta investigación. Recupera 0,5 IMD ahora; los otros 0,5 IMD pagaron el trabajo del Swarm. Para intentarlo de nuevo, inicia un nuevo análisis por 1 IMD.",
  "Este pedido se pagó mediante el contrato de pago de IMD PICKS. 0,5 IMD es reembolsable a la billetera que pagó. Abre Mi investigación con esa billetera para reclamarlo.",
  "Este pedido fue reembolsado: 0,5 IMD volvió a la billetera que pagó.",
  "Este intento terminó. Abre Mi investigación para ver el estado actual del pedido.",
  "No hay nueva ejecución de pago: cada pedido se cobra 1 IMD una sola vez. Tras un reembolso, un nuevo análisis es un nuevo pedido de 1 IMD. Los pedidos pagados antes del contrato de pago mantienen las condiciones anteriores de cuatro pagos.",
];
const PT = [
  "O Swarm não conseguiu concluir esta pesquisa. Recupere 0,5 IMD agora; os outros 0,5 IMD pagaram o trabalho do Swarm. Para tentar de novo, inicie uma nova análise por 1 IMD.",
  "Este pedido foi pago pelo contrato de pagamento IMD PICKS. 0,5 IMD é reembolsável para a carteira pagadora. Abra Minhas pesquisas com essa carteira para resgatar.",
  "Este pedido foi reembolsado: 0,5 IMD voltou para a carteira pagadora.",
  "Esta tentativa terminou. Abra Minhas pesquisas para ver o estado atual do pedido.",
  "Não há nova execução paga: cada pedido é cobrado 1 IMD uma única vez. Após um reembolso, uma nova análise é um novo pedido de 1 IMD. Pedidos pagos antes do contrato de pagamento mantêm as condições anteriores de quatro pagamentos.",
];
const IT = [
  "Lo Swarm non è riuscito a completare questa ricerca. Recupera 0,5 IMD ora; gli altri 0,5 IMD hanno pagato il lavoro dello Swarm. Per riprovare, avvia una nuova analisi per 1 IMD.",
  "Questo ordine è stato pagato tramite il contratto di pagamento IMD PICKS. 0,5 IMD è rimborsabile al portafoglio pagante. Apri Le mie ricerche con quel portafoglio per riscuoterlo.",
  "Questo ordine è stato rimborsato: 0,5 IMD è tornato al portafoglio pagante.",
  "Questo tentativo è terminato. Apri Le mie ricerche per lo stato attuale dell'ordine.",
  "Nessuna nuova esecuzione a pagamento: ogni ordine è addebitato 1 IMD una sola volta. Dopo un rimborso, una nuova analisi è un nuovo ordine da 1 IMD. Gli ordini pagati prima del contratto di pagamento mantengono le precedenti condizioni a quattro pagamenti.",
];
const RU = [
  "Swarm не смог завершить это исследование. Верните 0,5 IMD сейчас; остальные 0,5 IMD оплатили задачу Swarm. Чтобы попробовать снова, начните новый анализ за 1 IMD.",
  "Этот заказ оплачен через платёжный контракт IMD PICKS. 0,5 IMD можно вернуть на кошелёк, с которого платили. Откройте «Мои исследования» с этим кошельком, чтобы получить возврат.",
  "Этот заказ возвращён: 0,5 IMD отправлено на кошелёк, с которого платили.",
  "Эта попытка завершена. Откройте «Мои исследования», чтобы увидеть текущий статус заказа.",
  "Платного повторного запуска нет: за каждый заказ списывается 1 IMD один раз. После возврата новый анализ — это новый заказ за 1 IMD. Заказы, оплаченные до платёжного контракта, сохраняют прежние условия с четырьмя платежами.",
];
const JA = [
  "Swarm はこのリサーチを完了できませんでした。今すぐ 0.5 IMD を払い戻せます。残りの 0.5 IMD は Swarm のジョブ代です。もう一度試すには、1 IMD で新しい分析を始めてください。",
  "この注文は IMD PICKS 決済コントラクトで支払われました。0.5 IMD は支払ったウォレットに払い戻せます。そのウォレットでマイリサーチを開いて受け取ってください。",
  "この注文は払い戻されました。0.5 IMD は支払ったウォレットに戻りました。",
  "この試行は終了しました。注文の現在の状態はマイリサーチで確認してください。",
  "有料の再実行はありません。各注文の請求は 1 IMD を1回だけです。払い戻し後の新しい分析は、新しい 1 IMD の注文です。決済コントラクト以前に支払われた注文は、従来の4回払いの条件のままです。",
];
const ZH = [
  "Swarm 未能完成这项研究。现在即可取回 0.5 IMD；另外 0.5 IMD 已支付 Swarm 任务。如需重试，请以 1 IMD 开始新的分析。",
  "此订单通过 IMD PICKS 支付合约支付。0.5 IMD 可退还给付款钱包。请用该钱包打开“我的研究”领取。",
  "此订单已退款：0.5 IMD 已退回付款钱包。",
  "此次尝试已结束。请打开“我的研究”查看订单当前状态。",
  "没有付费重新运行：每个订单只收取一次 1 IMD。退款后，新的分析是一个新的 1 IMD 订单。支付合约之前支付的订单保留原来的四笔付款条款。",
];
const TH = [
  "Swarm ทำการวิจัยนี้ไม่สำเร็จ รับ 0.5 IMD คืนได้ตอนนี้ ส่วนอีก 0.5 IMD จ่ายค่างาน Swarm ไปแล้ว หากต้องการลองใหม่ ให้เริ่มการวิเคราะห์ใหม่ด้วย 1 IMD",
  "คำสั่งซื้อนี้ชำระผ่านสัญญาชำระเงินของ IMD PICKS คืนเงิน 0.5 IMD ไปยังวอลเล็ตที่ชำระได้ เปิดงานวิจัยของฉันด้วยวอลเล็ตนั้นเพื่อรับคืน",
  "คำสั่งซื้อนี้คืนเงินแล้ว: 0.5 IMD กลับไปยังวอลเล็ตที่ชำระ",
  "ความพยายามครั้งนี้สิ้นสุดแล้ว เปิดงานวิจัยของฉันเพื่อดูสถานะปัจจุบันของคำสั่งซื้อ",
  "ไม่มีการรันใหม่แบบเสียเงิน: แต่ละคำสั่งซื้อเรียกเก็บ 1 IMD เพียงครั้งเดียว หลังคืนเงิน การวิเคราะห์ใหม่คือคำสั่งซื้อใหม่ 1 IMD คำสั่งซื้อที่ชำระก่อนมีสัญญาชำระเงินยังใช้เงื่อนไขชำระสี่ครั้งแบบเดิม",
];
const PCM = [
  "The Swarm no fit finish this research. Collect 0.5 IMD back now; the other 0.5 IMD don pay for the Swarm job. To try again, start new analysis for 1 IMD.",
  "Dem pay this order through the IMD PICKS payment contract. 0.5 IMD fit go back to the wallet wey pay. Open My Research with that wallet to collect am.",
  "Dem don refund this order: 0.5 IMD don go back to the wallet wey pay.",
  "This attempt don end. Open My Research to see the order status now.",
  "No paid re-run dey: each order na 1 IMD one time. After refund, new analysis na new 1 IMD order. Orders wey dem pay before the payment contract keep the old four-payment terms.",
];
const zip = (row: readonly string[]) => Object.fromEntries(V9_KEYS.map((k, i) => [k, row[i]]).filter(([, v]) => v !== undefined));
export const V9: Record<string, Record<string, string>> = { fr: zip(FR), es: zip(ES), pt: zip(PT), it: zip(IT), ru: zip(RU), ja: zip(JA), zh: zip(ZH), th: zip(TH), pcm: zip(PCM) };
