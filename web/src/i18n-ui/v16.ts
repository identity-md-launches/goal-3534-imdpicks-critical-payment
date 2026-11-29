/**
 * Strings added by the deployed-contract integration: the refund reserve's answer for a refunded order, its top-up
 * control, and the live-contract notice. One English key list and one row per language, aligned by index. The worker's
 * own translations, not reviewed by native speakers. "IMD", "Swarm", numbers and {placeholders} are unchanged.
 */
export const V16_KEYS = [
  "Refund reserve: the 0.5 IMD Swarm share can be returned to the paying wallet now.",
  "Return the 0.5 IMD Swarm share",
  "Refund reserve: the 0.5 IMD Swarm share was returned.",
  "Refund reserve: the 0.5 IMD Swarm share can be returned one day after this order's last possible delivery time.",
  "Refund reserve: the 0.5 IMD Swarm share is not returned for this outcome.",
  "Refund reserve: eligible, but the reserve holds less than 0.5 IMD right now. Try again after it is funded.",
  "The payment contract {c} and the refund reserve {r} are live on Ethereum Mainnet. Customer payments stay closed until the backend and a full research delivery are verified.",
  "Refund reserve",
  "The refund reserve is funded separately and is not part of your payment. While it holds at least {s} IMD it can return the other {s} IMD after a Swarm failure, an empty result or no report by the deadline, starting one day after the order's last possible delivery time. It does not return it after a report that was delivered and then rejected or left unverified, after a refusal, or after a late report. Its balance is public and may be zero.",
] as const;

const FR = [
  "Réserve de remboursement : la part Swarm de 0.5 IMD peut être rendue au portefeuille payeur maintenant.",
  "Récupérer la part Swarm de 0.5 IMD",
  "Réserve de remboursement : la part Swarm de 0.5 IMD a été rendue.",
  "Réserve de remboursement : la part Swarm de 0.5 IMD pourra être rendue un jour après la dernière heure de livraison possible de cette commande.",
  "Réserve de remboursement : la part Swarm de 0.5 IMD n'est pas rendue pour ce résultat.",
  "Réserve de remboursement : éligible, mais la réserve contient moins de 0.5 IMD pour l'instant. Réessayez après son approvisionnement.",
  "Le contrat de paiement {c} et la réserve de remboursement {r} sont actifs sur Ethereum Mainnet. Les paiements clients restent fermés jusqu'à la vérification du backend et d'une livraison de recherche complète.",
  "Réserve de remboursement",
  "La réserve de remboursement est financée séparément et ne fait pas partie de votre paiement. Tant qu'elle contient au moins {s} IMD, elle peut rendre les {s} IMD restants après un échec du Swarm, un résultat vide ou l'absence de rapport à l'échéance, à partir d'un jour après la dernière heure de livraison possible de la commande. Elle ne les rend pas après un rapport livré puis rejeté ou non vérifié, après un refus ou après un rapport en retard. Son solde est public et peut être nul.",
];
const ES = [
  "Reserva de reembolso: la parte Swarm de 0.5 IMD puede devolverse ahora a la billetera que pagó.",
  "Recuperar la parte Swarm de 0.5 IMD",
  "Reserva de reembolso: la parte Swarm de 0.5 IMD fue devuelta.",
  "Reserva de reembolso: la parte Swarm de 0.5 IMD podrá devolverse un día después de la última hora de entrega posible de este pedido.",
  "Reserva de reembolso: la parte Swarm de 0.5 IMD no se devuelve en este resultado.",
  "Reserva de reembolso: elegible, pero la reserva tiene menos de 0.5 IMD ahora. Inténtalo de nuevo cuando tenga fondos.",
  "El contrato de pago {c} y la reserva de reembolso {r} están activos en Ethereum Mainnet. Los pagos de clientes siguen cerrados hasta verificar el backend y una entrega de investigación completa.",
  "Reserva de reembolso",
  "La reserva de reembolso se financia por separado y no forma parte de tu pago. Mientras tenga al menos {s} IMD puede devolver los otros {s} IMD tras un fallo del Swarm, un resultado vacío o la falta de informe en el plazo, a partir de un día después de la última hora de entrega posible del pedido. No los devuelve tras un informe entregado y luego rechazado o no verificado, tras un rechazo ni tras un informe tardío. Su saldo es público y puede ser cero.",
];
const PT = [
  "Reserva de reembolso: a parte Swarm de 0.5 IMD pode ser devolvida agora à carteira que pagou.",
  "Recuperar a parte Swarm de 0.5 IMD",
  "Reserva de reembolso: a parte Swarm de 0.5 IMD foi devolvida.",
  "Reserva de reembolso: a parte Swarm de 0.5 IMD poderá ser devolvida um dia após o último horário de entrega possível deste pedido.",
  "Reserva de reembolso: a parte Swarm de 0.5 IMD não é devolvida neste resultado.",
  "Reserva de reembolso: elegível, mas a reserva tem menos de 0.5 IMD agora. Tente de novo depois de ela receber fundos.",
  "O contrato de pagamento {c} e a reserva de reembolso {r} estão ativos na Ethereum Mainnet. Os pagamentos de clientes continuam fechados até o backend e uma entrega de pesquisa completa serem verificados.",
  "Reserva de reembolso",
  "A reserva de reembolso é financiada à parte e não faz parte do seu pagamento. Enquanto tiver pelo menos {s} IMD, pode devolver os outros {s} IMD após uma falha do Swarm, um resultado vazio ou a falta de relatório no prazo, a partir de um dia após o último horário de entrega possível do pedido. Não devolve após um relatório entregue e depois rejeitado ou não verificado, após uma recusa ou após um relatório atrasado. O saldo é público e pode ser zero.",
];
const IT = [
  "Riserva rimborsi: la quota Swarm di 0.5 IMD può essere restituita ora al wallet che ha pagato.",
  "Recupera la quota Swarm di 0.5 IMD",
  "Riserva rimborsi: la quota Swarm di 0.5 IMD è stata restituita.",
  "Riserva rimborsi: la quota Swarm di 0.5 IMD potrà essere restituita un giorno dopo l'ultimo orario di consegna possibile di questo ordine.",
  "Riserva rimborsi: la quota Swarm di 0.5 IMD non viene restituita per questo esito.",
  "Riserva rimborsi: idoneo, ma la riserva contiene meno di 0.5 IMD in questo momento. Riprova dopo che sarà finanziata.",
  "Il contratto di pagamento {c} e la riserva rimborsi {r} sono attivi su Ethereum Mainnet. I pagamenti dei clienti restano chiusi finché il backend e una consegna di ricerca completa non sono verificati.",
  "Riserva rimborsi",
  "La riserva rimborsi è finanziata a parte e non fa parte del tuo pagamento. Finché contiene almeno {s} IMD può restituire gli altri {s} IMD dopo un errore dello Swarm, un risultato vuoto o nessun report entro la scadenza, a partire da un giorno dopo l'ultimo orario di consegna possibile dell'ordine. Non li restituisce dopo un report consegnato e poi rifiutato o non verificato, dopo un rifiuto o dopo un report in ritardo. Il suo saldo è pubblico e può essere zero.",
];
const RU = [
  "Резерв возвратов: долю Swarm 0.5 IMD можно вернуть на оплативший кошелёк сейчас.",
  "Вернуть долю Swarm 0.5 IMD",
  "Резерв возвратов: доля Swarm 0.5 IMD возвращена.",
  "Резерв возвратов: долю Swarm 0.5 IMD можно будет вернуть через сутки после последнего возможного срока доставки этого заказа.",
  "Резерв возвратов: при таком исходе доля Swarm 0.5 IMD не возвращается.",
  "Резерв возвратов: заказ подходит, но в резерве сейчас меньше 0.5 IMD. Повторите после пополнения.",
  "Платёжный контракт {c} и резерв возвратов {r} работают в Ethereum Mainnet. Платежи клиентов закрыты, пока не проверены бэкенд и полная доставка исследования.",
  "Резерв возвратов",
  "Резерв возвратов пополняется отдельно и не входит в ваш платёж. Пока в нём есть не меньше {s} IMD, он может вернуть остальные {s} IMD после сбоя Swarm, пустого результата или отсутствия отчёта к сроку — через сутки после последнего возможного срока доставки заказа. Он не возвращает их после отчёта, который был доставлен, а затем отклонён или не проверен, после отказа или после опоздавшего отчёта. Его баланс публичен и может быть нулевым.",
];
const JA = [
  "返金リザーブ：0.5 IMD の Swarm 分を支払ったウォレットに今すぐ返せます。",
  "0.5 IMD の Swarm 分を受け取る",
  "返金リザーブ：0.5 IMD の Swarm 分は返却済みです。",
  "返金リザーブ：0.5 IMD の Swarm 分は、この注文の最終配信可能時刻の1日後から返却できます。",
  "返金リザーブ：この結果では 0.5 IMD の Swarm 分は返却されません。",
  "返金リザーブ：対象ですが、現在リザーブの残高が 0.5 IMD 未満です。補充後にもう一度お試しください。",
  "支払いコントラクト {c} と返金リザーブ {r} は Ethereum Mainnet で稼働中です。バックエンドと完全なリサーチ配信が検証されるまで、お客様の支払いは停止したままです。",
  "返金リザーブ",
  "返金リザーブは別途資金が入るもので、お支払いには含まれません。{s} IMD 以上ある間は、Swarm の失敗、空の結果、または期限までにレポートがない場合に、注文の最終配信可能時刻の1日後から残りの {s} IMD を返せます。配信後に却下または未検証となったレポート、拒否、遅延レポートの場合は返しません。残高は公開されており、ゼロのこともあります。",
];
const ZH = [
  "退款储备：0.5 IMD 的 Swarm 份额现在可以退回付款钱包。",
  "取回 0.5 IMD 的 Swarm 份额",
  "退款储备：0.5 IMD 的 Swarm 份额已退回。",
  "退款储备：0.5 IMD 的 Swarm 份额可在此订单最晚交付时间一天后退回。",
  "退款储备：此结果不退回 0.5 IMD 的 Swarm 份额。",
  "退款储备：符合条件，但储备目前少于 0.5 IMD。请在其补充资金后重试。",
  "支付合约 {c} 和退款储备 {r} 已在以太坊主网上线。在后端和一次完整的研究交付验证之前，客户付款保持关闭。",
  "退款储备",
  "退款储备单独注资，不属于您的付款。只要其中至少有 {s} IMD，在 Swarm 失败、结果为空或截止前没有报告时，它可以在订单最晚交付时间一天后退回另外的 {s} IMD。对于已交付后被拒绝或未验证的报告、拒绝或迟到的报告，它不退回。其余额公开，可能为零。",
];
const TH = [
  "เงินสำรองคืนเงิน: ส่วนของ Swarm 0.5 IMD คืนให้กระเป๋าที่ชำระได้แล้วตอนนี้",
  "รับส่วนของ Swarm 0.5 IMD คืน",
  "เงินสำรองคืนเงิน: คืนส่วนของ Swarm 0.5 IMD แล้ว",
  "เงินสำรองคืนเงิน: ส่วนของ Swarm 0.5 IMD คืนได้หนึ่งวันหลังเวลาส่งมอบสุดท้ายที่เป็นไปได้ของคำสั่งซื้อนี้",
  "เงินสำรองคืนเงิน: ผลลัพธ์นี้ไม่คืนส่วนของ Swarm 0.5 IMD",
  "เงินสำรองคืนเงิน: มีสิทธิ์ แต่ตอนนี้เงินสำรองมีน้อยกว่า 0.5 IMD ลองอีกครั้งหลังเติมเงิน",
  "สัญญาชำระเงิน {c} และเงินสำรองคืนเงิน {r} ใช้งานอยู่บน Ethereum Mainnet การชำระเงินของลูกค้ายังปิดอยู่จนกว่าจะยืนยันระบบหลังบ้านและการส่งมอบงานวิจัยครบถ้วน",
  "เงินสำรองคืนเงิน",
  "เงินสำรองคืนเงินได้รับเงินแยกต่างหากและไม่ใช่ส่วนหนึ่งของการชำระเงินของคุณ ขณะที่มีอย่างน้อย {s} IMD จะคืน {s} IMD ที่เหลือได้หลัง Swarm ล้มเหลว ผลลัพธ์ว่าง หรือไม่มีรายงานภายในกำหนด โดยเริ่มหนึ่งวันหลังเวลาส่งมอบสุดท้ายที่เป็นไปได้ของคำสั่งซื้อ จะไม่คืนหลังรายงานที่ส่งแล้วถูกปฏิเสธหรือไม่ได้รับการยืนยัน หลังการปฏิเสธ หรือหลังรายงานที่ล่าช้า ยอดเงินเป็นสาธารณะและอาจเป็นศูนย์",
];
const PCM = [
  "Refund reserve: the 0.5 IMD Swarm share fit go back to the wallet wey pay now.",
  "Collect the 0.5 IMD Swarm share back",
  "Refund reserve: the 0.5 IMD Swarm share don go back.",
  "Refund reserve: the 0.5 IMD Swarm share fit go back one day after this order last possible delivery time.",
  "Refund reserve: the 0.5 IMD Swarm share no dey come back for this outcome.",
  "Refund reserve: you qualify, but the reserve get less than 0.5 IMD now. Try again after dem fund am.",
  "The payment contract {c} and the refund reserve {r} dey live for Ethereum Mainnet. Customer payment still close until dem verify the backend and one full research delivery.",
  "Refund reserve",
  "The refund reserve get im own funding and e no be part of your payment. As long as e get at least {s} IMD, e fit return the other {s} IMD after Swarm fail, empty result or no report before deadline, starting one day after the order last possible delivery time. E no dey return am after report wey land and dem reject am or no verify am, after refusal, or after late report. Im balance dey public and e fit be zero.",
];

const row = (r: string[]) => Object.fromEntries(V16_KEYS.map((k, i) => [k, r[i]]));
export const V16: Record<string, Record<string, string>> = { fr: row(FR), es: row(ES), pt: row(PT), it: row(IT), ru: row(RU), ja: row(JA), zh: row(ZH), th: row(TH), pcm: row(PCM) };
