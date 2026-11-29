/**
 * Strings added by the payment-engine revision: the customer-paid 0.5 IMD re-run (the escrowed half is never spent on
 * research), the wallet's payment contract orders on My Research, and payment terms chosen by the configured engine.
 * One English key list and one row per language, aligned by index. The worker's own translations, not reviewed by
 * native speakers. "IMD", "Swarm", numbers and {placeholders} are unchanged.
 */
export const V8_KEYS = [
  "The second run is in progress.",
  "The Swarm could not complete this research. Get 0.5 IMD back, or run it once more for 0.5 IMD. If the second run also fails or sends nothing within 3 days, the 0.5 IMD refund is still yours.",
  "Run again for 0.5 IMD",
  "The second run also failed. You can get 0.5 IMD back now.",
  "Refund available",
  "Refunded",
  "Payment contract orders",
  "Orders this wallet paid through the IMD PICKS payment contract, read from its events on Ethereum. Refunds and reports stay available here after a selection expires or this browser is cleared.",
  "No payment contract orders from this wallet yet.",
  "This order was paid through the IMD PICKS payment contract. 0.5 IMD is refundable to the paying wallet, or the research can run once more for 0.5 IMD. Open My Research with that wallet to choose.",
  "Re-run payment of 0.5 IMD",
  "Refund of 0.5 IMD",
  "Approve exactly 1 IMD if needed, then confirm one payment to the IMD PICKS payment contract ({c}). The initial Swarm run costs 0.5 IMD; the remaining 0.5 IMD is refundable if that run fails or no result arrives within three days. Every transfer is public on Etherscan, and the token is {k} (18 decimals).",
  "If a run fails you may instead run it once more for 0.5 IMD: an exact 0.5 IMD approval, then one confirmation. The 0.5 IMD refund stays available if the second run also fails or sends nothing within three days. Orders paid before the payment contract keep the earlier four-payment terms.",
] as const;

const FR = [
  "La seconde analyse est en cours.",
  "Le Swarm n'a pas pu terminer cette recherche. Récupérez 0,5 IMD, ou relancez-la une fois pour 0,5 IMD. Si la seconde analyse échoue aussi ou n'envoie rien sous 3 jours, le remboursement de 0,5 IMD reste à vous.",
  "Relancer pour 0,5 IMD",
  "La seconde analyse a aussi échoué. Vous pouvez récupérer 0,5 IMD maintenant.",
  "Remboursement disponible", "Remboursé", "Commandes du contrat de paiement",
  "Les commandes payées par ce portefeuille via le contrat de paiement IMD PICKS, lues dans ses événements sur Ethereum. Remboursements et rapports restent disponibles ici même si une sélection expire ou si ce navigateur est vidé.",
  "Aucune commande du contrat de paiement pour ce portefeuille pour l'instant.",
  "Cette commande a été payée via le contrat de paiement IMD PICKS. 0,5 IMD est remboursable au portefeuille payeur, ou la recherche peut être relancée une fois pour 0,5 IMD. Ouvrez Mes recherches avec ce portefeuille pour choisir.",
  "Paiement de relance de 0,5 IMD", "Remboursement de 0,5 IMD",
  "Approuvez exactement 1 IMD si nécessaire, puis confirmez un seul paiement au contrat de paiement IMD PICKS ({c}). La première analyse du Swarm coûte 0,5 IMD ; les 0,5 IMD restants sont remboursables si elle échoue ou si aucun résultat n'arrive sous trois jours. Chaque transfert est public sur Etherscan, et le jeton est {k} (18 décimales).",
  "Si une analyse échoue, vous pouvez à la place la relancer une fois pour 0,5 IMD : une approbation exacte de 0,5 IMD, puis une confirmation. Le remboursement de 0,5 IMD reste disponible si la seconde analyse échoue aussi ou n'envoie rien sous trois jours. Les commandes payées avant le contrat de paiement gardent les anciennes conditions à quatre paiements.",
];
const ES = [
  "La segunda ejecución está en curso.",
  "El Swarm no pudo completar esta investigación. Recupera 0,5 IMD o ejecútala una vez más por 0,5 IMD. Si la segunda ejecución también falla o no envía nada en 3 días, el reembolso de 0,5 IMD sigue siendo tuyo.",
  "Ejecutar de nuevo por 0,5 IMD",
  "La segunda ejecución también falló. Ya puedes recuperar 0,5 IMD.",
  "Reembolso disponible", "Reembolsado", "Pedidos del contrato de pago",
  "Pedidos que esta billetera pagó mediante el contrato de pago de IMD PICKS, leídos de sus eventos en Ethereum. Los reembolsos y los informes siguen disponibles aquí aunque una selección caduque o se borre este navegador.",
  "Todavía no hay pedidos del contrato de pago de esta billetera.",
  "Este pedido se pagó mediante el contrato de pago de IMD PICKS. 0,5 IMD es reembolsable a la billetera que pagó, o la investigación puede ejecutarse una vez más por 0,5 IMD. Abre Mi investigación con esa billetera para elegir.",
  "Pago de nueva ejecución de 0,5 IMD", "Reembolso de 0,5 IMD",
  "Aprueba exactamente 1 IMD si hace falta y confirma un solo pago al contrato de pago de IMD PICKS ({c}). La primera ejecución del Swarm cuesta 0,5 IMD; los 0,5 IMD restantes son reembolsables si esa ejecución falla o no llega ningún resultado en tres días. Cada transferencia es pública en Etherscan, y el token es {k} (18 decimales).",
  "Si una ejecución falla, puedes en su lugar ejecutarla una vez más por 0,5 IMD: una aprobación exacta de 0,5 IMD y una confirmación. El reembolso de 0,5 IMD sigue disponible si la segunda ejecución también falla o no envía nada en tres días. Los pedidos pagados antes del contrato de pago conservan las condiciones anteriores de cuatro pagos.",
];
const PT = [
  "A segunda execução está em andamento.",
  "O Swarm não conseguiu concluir esta pesquisa. Receba 0,5 IMD de volta ou rode-a mais uma vez por 0,5 IMD. Se a segunda execução também falhar ou não enviar nada em 3 dias, o reembolso de 0,5 IMD continua seu.",
  "Rodar de novo por 0,5 IMD",
  "A segunda execução também falhou. Você já pode receber 0,5 IMD de volta.",
  "Reembolso disponível", "Reembolsado", "Pedidos do contrato de pagamento",
  "Pedidos que esta carteira pagou pelo contrato de pagamento do IMD PICKS, lidos dos eventos dele no Ethereum. Reembolsos e relatórios continuam disponíveis aqui mesmo se uma seleção expirar ou este navegador for limpo.",
  "Ainda não há pedidos do contrato de pagamento desta carteira.",
  "Este pedido foi pago pelo contrato de pagamento do IMD PICKS. 0,5 IMD é reembolsável à carteira que pagou, ou a pesquisa pode rodar mais uma vez por 0,5 IMD. Abra Minhas pesquisas com essa carteira para escolher.",
  "Pagamento da nova execução de 0,5 IMD", "Reembolso de 0,5 IMD",
  "Aprove exatamente 1 IMD se necessário e confirme um único pagamento ao contrato de pagamento do IMD PICKS ({c}). A primeira execução do Swarm custa 0,5 IMD; os 0,5 IMD restantes são reembolsáveis se ela falhar ou nenhum resultado chegar em três dias. Toda transferência é pública no Etherscan, e o token é {k} (18 casas decimais).",
  "Se uma execução falhar, você pode em vez disso rodá-la mais uma vez por 0,5 IMD: uma aprovação exata de 0,5 IMD e uma confirmação. O reembolso de 0,5 IMD continua disponível se a segunda execução também falhar ou não enviar nada em três dias. Pedidos pagos antes do contrato de pagamento mantêm as condições anteriores de quatro pagamentos.",
];
const IT = [
  "La seconda esecuzione è in corso.",
  "Lo Swarm non ha potuto completare questa ricerca. Riprendi 0,5 IMD oppure ripetila una volta per 0,5 IMD. Se anche la seconda esecuzione fallisce o non invia nulla entro 3 giorni, il rimborso di 0,5 IMD resta tuo.",
  "Ripeti per 0,5 IMD",
  "Anche la seconda esecuzione è fallita. Ora puoi riprendere 0,5 IMD.",
  "Rimborso disponibile", "Rimborsato", "Ordini del contratto di pagamento",
  "Ordini che questo wallet ha pagato tramite il contratto di pagamento IMD PICKS, letti dai suoi eventi su Ethereum. Rimborsi e report restano disponibili qui anche se una selezione scade o questo browser viene svuotato.",
  "Ancora nessun ordine del contratto di pagamento da questo wallet.",
  "Questo ordine è stato pagato tramite il contratto di pagamento IMD PICKS. 0,5 IMD è rimborsabile al wallet che ha pagato, oppure la ricerca può essere ripetuta una volta per 0,5 IMD. Apri Le mie ricerche con quel wallet per scegliere.",
  "Pagamento della ripetizione di 0,5 IMD", "Rimborso di 0,5 IMD",
  "Approva esattamente 1 IMD se serve, poi conferma un solo pagamento al contratto di pagamento IMD PICKS ({c}). La prima esecuzione dello Swarm costa 0,5 IMD; i restanti 0,5 IMD sono rimborsabili se fallisce o se nessun risultato arriva entro tre giorni. Ogni trasferimento è pubblico su Etherscan, e il token è {k} (18 decimali).",
  "Se un'esecuzione fallisce puoi invece ripeterla una volta per 0,5 IMD: un'approvazione esatta di 0,5 IMD, poi una conferma. Il rimborso di 0,5 IMD resta disponibile se anche la seconda esecuzione fallisce o non invia nulla entro tre giorni. Gli ordini pagati prima del contratto di pagamento mantengono le precedenti condizioni a quattro pagamenti.",
];
const RU = [
  "Идёт второй запуск.",
  "Swarm не смог завершить это исследование. Верните 0,5 IMD или запустите его ещё раз за 0,5 IMD. Если второй запуск тоже не удастся или ничего не пришлёт за 3 дня, возврат 0,5 IMD останется за вами.",
  "Запустить снова за 0,5 IMD",
  "Второй запуск тоже не удался. Теперь можно вернуть 0,5 IMD.",
  "Доступен возврат", "Возвращено", "Заказы через платёжный контракт",
  "Заказы, оплаченные этим кошельком через платёжный контракт IMD PICKS, прочитанные из его событий в Ethereum. Возвраты и отчёты остаются доступны здесь, даже если подборка истекла или браузер очищен.",
  "У этого кошелька пока нет заказов через платёжный контракт.",
  "Этот заказ оплачен через платёжный контракт IMD PICKS. 0,5 IMD можно вернуть на оплативший кошелёк, или исследование можно запустить ещё раз за 0,5 IMD. Откройте «Мои исследования» с этим кошельком, чтобы выбрать.",
  "Оплата повторного запуска 0,5 IMD", "Возврат 0,5 IMD",
  "При необходимости одобрите ровно 1 IMD, затем подтвердите один платёж платёжному контракту IMD PICKS ({c}). Первый запуск Swarm стоит 0,5 IMD; остальные 0,5 IMD возвращаются, если запуск не удался или результат не пришёл за три дня. Каждый перевод публичен на Etherscan, токен — {k} (18 знаков).",
  "Если запуск не удался, вместо возврата можно один раз запустить его снова за 0,5 IMD: точное одобрение 0,5 IMD, затем одно подтверждение. Возврат 0,5 IMD остаётся доступен, если второй запуск тоже не удастся или ничего не пришлёт за три дня. Заказы, оплаченные до платёжного контракта, сохраняют прежние условия с четырьмя платежами.",
];
const JA = [
  "2回目の実行中です。",
  "Swarm はこのリサーチを完了できませんでした。0.5 IMD を払い戻すか、0.5 IMD でもう一度実行できます。2回目も失敗するか3日以内に何も届かない場合も、0.5 IMD の払い戻しは引き続き受けられます。",
  "0.5 IMD でもう一度実行",
  "2回目の実行も失敗しました。今すぐ 0.5 IMD を払い戻せます。",
  "払い戻し可能", "払い戻し済み", "決済コントラクトの注文",
  "このウォレットが IMD PICKS 決済コントラクトで支払った注文です。Ethereum 上のイベントから読み取っています。選択の期限が切れても、このブラウザを消去しても、払い戻しとレポートはここで利用できます。",
  "このウォレットの決済コントラクトの注文はまだありません。",
  "この注文は IMD PICKS 決済コントラクトで支払われました。0.5 IMD は支払ったウォレットに払い戻せます。または 0.5 IMD でリサーチをもう一度実行できます。そのウォレットでマイリサーチを開いて選んでください。",
  "再実行の支払い 0.5 IMD", "0.5 IMD の払い戻し",
  "必要なら 1 IMD ちょうどを承認し、IMD PICKS 決済コントラクト（{c}）への支払いを1回確認します。最初の Swarm 実行は 0.5 IMD です。残りの 0.5 IMD は、その実行が失敗するか3日以内に結果が届かない場合に払い戻されます。すべての送金は Etherscan で公開され、トークンは {k}（小数点以下18桁）です。",
  "実行が失敗した場合、代わりに 0.5 IMD でもう一度だけ実行できます。0.5 IMD ちょうどの承認と1回の確認です。2回目も失敗するか3日以内に何も届かない場合、0.5 IMD の払い戻しは引き続き利用できます。決済コントラクト以前に支払われた注文は、従来の4回払いの条件のままです。",
];
const ZH = [
  "第二次运行进行中。",
  "Swarm 未能完成这项研究。可取回 0.5 IMD，或再支付 0.5 IMD 运行一次。如果第二次运行也失败或 3 天内没有结果，0.5 IMD 退款仍归你。",
  "支付 0.5 IMD 再运行一次",
  "第二次运行也失败了。你现在可以取回 0.5 IMD。",
  "可退款", "已退款", "支付合约订单",
  "此钱包通过 IMD PICKS 支付合约支付的订单，读取自其在以太坊上的事件。即使选择已过期或清除了浏览器，退款和报告仍可在此获取。",
  "此钱包还没有支付合约订单。",
  "此订单通过 IMD PICKS 支付合约支付。0.5 IMD 可退还给付款钱包，或再支付 0.5 IMD 重新运行研究一次。请用该钱包打开“我的研究”进行选择。",
  "再运行付款 0.5 IMD", "退款 0.5 IMD",
  "如有需要，先精确授权 1 IMD，然后确认一笔付给 IMD PICKS 支付合约（{c}）的付款。首次 Swarm 运行花费 0.5 IMD；如果该运行失败或三天内没有结果，其余 0.5 IMD 可退款。每笔转账都在 Etherscan 上公开，代币为 {k}（18 位小数）。",
  "如果运行失败，你也可以改为再支付 0.5 IMD 运行一次：精确授权 0.5 IMD，然后确认一次。如果第二次运行也失败或三天内没有结果，0.5 IMD 退款仍然可用。支付合约之前支付的订单保留原来的四笔付款条款。",
];
const TH = [
  "กำลังรันรอบที่สอง",
  "Swarm ทำการวิจัยนี้ไม่สำเร็จ รับ 0.5 IMD คืน หรือรันอีกครั้งด้วย 0.5 IMD หากรอบที่สองล้มเหลวด้วยหรือไม่ส่งอะไรภายใน 3 วัน คุณยังรับเงินคืน 0.5 IMD ได้",
  "รันอีกครั้งด้วย 0.5 IMD",
  "รอบที่สองก็ล้มเหลวเช่นกัน ตอนนี้คุณรับ 0.5 IMD คืนได้แล้ว",
  "ขอคืนเงินได้", "คืนเงินแล้ว", "คำสั่งซื้อผ่านสัญญาชำระเงิน",
  "คำสั่งซื้อที่วอลเล็ตนี้ชำระผ่านสัญญาชำระเงินของ IMD PICKS อ่านจากอีเวนต์บน Ethereum การคืนเงินและรายงานยังใช้ได้ที่นี่แม้รายการที่เลือกหมดอายุหรือล้างเบราว์เซอร์แล้ว",
  "วอลเล็ตนี้ยังไม่มีคำสั่งซื้อผ่านสัญญาชำระเงิน",
  "คำสั่งซื้อนี้ชำระผ่านสัญญาชำระเงินของ IMD PICKS คืนเงิน 0.5 IMD ไปยังวอลเล็ตที่ชำระได้ หรือรันการวิจัยอีกครั้งด้วย 0.5 IMD เปิดงานวิจัยของฉันด้วยวอลเล็ตนั้นเพื่อเลือก",
  "ชำระค่ารันใหม่ 0.5 IMD", "คืนเงิน 0.5 IMD",
  "อนุญาต 1 IMD พอดีหากจำเป็น แล้วยืนยันการชำระหนึ่งครั้งไปยังสัญญาชำระเงินของ IMD PICKS ({c}) การรัน Swarm ครั้งแรกมีค่า 0.5 IMD ส่วนอีก 0.5 IMD คืนได้หากการรันนั้นล้มเหลวหรือไม่มีผลลัพธ์ภายในสามวัน ทุกการโอนเปิดเผยบน Etherscan และโทเคนคือ {k} (ทศนิยม 18 ตำแหน่ง)",
  "หากการรันล้มเหลว คุณเลือกรันอีกครั้งด้วย 0.5 IMD แทนได้: อนุญาต 0.5 IMD พอดี แล้วยืนยันหนึ่งครั้ง เงินคืน 0.5 IMD ยังใช้ได้หากรอบที่สองล้มเหลวด้วยหรือไม่ส่งอะไรภายในสามวัน คำสั่งซื้อที่ชำระก่อนมีสัญญาชำระเงินยังใช้เงื่อนไขเดิมแบบสี่ครั้ง",
];
const PCM = [
  "The second run dey go on.",
  "The Swarm no fit finish this research. Collect 0.5 IMD back, or run am one more time for 0.5 IMD. If the second run fail too or no send anything inside 3 days, the 0.5 IMD refund still be your own.",
  "Run am again for 0.5 IMD",
  "The second run fail too. You fit collect 0.5 IMD back now.",
  "Refund dey available", "Refunded", "Payment contract orders",
  "Orders wey this wallet pay through the IMD PICKS payment contract, read from im events for Ethereum. Refunds and reports still dey here even if selection expire or you clear this browser.",
  "No payment contract orders from this wallet yet.",
  "Dem pay this order through the IMD PICKS payment contract. 0.5 IMD fit go back to the wallet wey pay, or the research fit run one more time for 0.5 IMD. Open My Research with that wallet to choose.",
  "Re-run payment of 0.5 IMD", "Refund of 0.5 IMD",
  "Approve exactly 1 IMD if e need am, then confirm one payment to the IMD PICKS payment contract ({c}). The first Swarm run cost 0.5 IMD; the remaining 0.5 IMD fit come back if that run fail or no result come inside three days. Every transfer dey public for Etherscan, and the token na {k} (18 decimals).",
  "If one run fail you fit run am one more time for 0.5 IMD instead: exact 0.5 IMD approval, then one confirmation. The 0.5 IMD refund still dey if the second run fail too or no send anything inside three days. Orders wey dem pay before the payment contract keep the old four-payment terms.",
];
const zip = (row: readonly string[]) => Object.fromEntries(V8_KEYS.map((k, i) => [k, row[i]]).filter(([, v]) => v !== undefined));
export const V8: Record<string, Record<string, string>> = { fr: zip(FR), es: zip(ES), pt: zip(PT), it: zip(IT), ru: zip(RU), ja: zip(JA), zh: zip(ZH), th: zip(TH), pcm: zip(PCM) };
