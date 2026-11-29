/**
 * Strings added by V8.1: the paused V8 checkout preview, the verified-artifact settlement gate, the pay-time recheck,
 * the separately funded reserve, How It Works terms, and the localized report summary. One English key list and one row
 * per language, aligned by index. The worker's own translations, not reviewed by native speakers. "IMD", "Swarm",
 * numbers and {placeholders} are unchanged.
 */
export const V11_KEYS = [
  "Your selection changed while checkout was open (start times, prices or research deadlines). Review the revised selection above, then confirm again.",
  "Settlement waits until every report file is retrieved and its hash and format are verified; a delivery that cannot be verified within 6 hours is refundable.",
  "shown by your wallet",
  "Report due by",
  "One payment of 1 IMD plus Ethereum gas, to the IMD PICKS payment contract, after an exact 1 IMD approval if needed.",
  "The refund reserve is funded separately and is not part of your payment. While it holds funds it adds the other 0.5 IMD after a Swarm failure, an unverifiable report or no report by the deadline; refusals and late reports are not topped up.",
  "Approve exactly 1 IMD if needed, then confirm one payment to the IMD PICKS payment contract ({c}). 0.5 IMD pays the Swarm job. The other 0.5 IMD is refundable if the job fails, if the report is not delivered by the deadline shown at checkout (before your earliest event starts), or if its files cannot be verified within 6 hours. Every transfer is public on Etherscan, and the token is {k} (18 decimals).",
  "not deployed yet",
  "Download structured report (schema 3)",
  "Download localized summary",
  "Localized summary",
  "Generated from the verified structured predictions in your language. Names, prices, probabilities, source links and times are unchanged; the original report below is the verified text.",
  "Event", "Starts", "Likely winner", "Verdict", "Odds", "Sources", "Pick",
];
const FR = [
  "Votre sélection a changé pendant le paiement (heures de début, cotes ou délais de recherche). Vérifiez la sélection révisée ci-dessus, puis confirmez à nouveau.",
  "Le règlement attend que chaque fichier du rapport soit récupéré et que son empreinte et son format soient vérifiés ; une livraison non vérifiable sous 6 heures est remboursable.",
  "affiché par votre portefeuille", "Rapport attendu avant",
  "Un seul paiement de 1 IMD plus le gaz Ethereum, au contrat de paiement IMD PICKS, après une autorisation exacte de 1 IMD si nécessaire.",
  "La réserve de remboursement est financée séparément et ne fait pas partie de votre paiement. Tant qu'elle dispose de fonds, elle ajoute les 0,5 IMD restants après un échec du Swarm, un rapport non vérifiable ou l'absence de rapport à l'échéance ; les refus et les rapports en retard ne sont pas complétés.",
  "Autorisez exactement 1 IMD si nécessaire, puis confirmez un seul paiement au contrat de paiement IMD PICKS ({c}). 0,5 IMD paie la tâche du Swarm. Les 0,5 IMD restants sont remboursables si la tâche échoue, si le rapport n'est pas livré avant l'échéance affichée au paiement (avant le début de votre premier événement), ou si ses fichiers ne peuvent pas être vérifiés sous 6 heures. Chaque transfert est public sur Etherscan, et le jeton est {k} (18 décimales).",
  "pas encore déployé", "Télécharger le rapport structuré (schéma 3)", "Télécharger le résumé traduit", "Résumé traduit",
  "Généré à partir des prédictions structurées vérifiées, dans votre langue. Noms, cotes, probabilités, liens et heures des sources sont inchangés ; le rapport original ci-dessous est le texte vérifié.",
  "Événement", "Début", "Vainqueur probable", "Verdict", "Cotes", "Sources", "Choix",
];
const ES = [
  "Tu selección cambió mientras el pago estaba abierto (horas de inicio, cuotas o plazos de investigación). Revisa la selección revisada arriba y confirma de nuevo.",
  "La liquidación espera a que se recupere cada archivo del informe y se verifiquen su hash y su formato; una entrega que no pueda verificarse en 6 horas es reembolsable.",
  "lo muestra tu billetera", "Informe previsto antes de",
  "Un solo pago de 1 IMD más el gas de Ethereum, al contrato de pago de IMD PICKS, tras una aprobación exacta de 1 IMD si hace falta.",
  "La reserva de reembolso se financia por separado y no forma parte de tu pago. Mientras tenga fondos, añade los otros 0,5 IMD tras un fallo del Swarm, un informe no verificable o la falta de informe en plazo; los rechazos y los informes tardíos no se completan.",
  "Aprueba exactamente 1 IMD si hace falta y confirma un solo pago al contrato de pago de IMD PICKS ({c}). 0,5 IMD paga el trabajo del Swarm. Los otros 0,5 IMD son reembolsables si el trabajo falla, si el informe no llega antes del plazo mostrado al pagar (antes de que empiece tu primer evento) o si sus archivos no pueden verificarse en 6 horas. Cada transferencia es pública en Etherscan y el token es {k} (18 decimales).",
  "aún no desplegado", "Descargar informe estructurado (esquema 3)", "Descargar resumen traducido", "Resumen traducido",
  "Generado a partir de las predicciones estructuradas verificadas, en tu idioma. Nombres, cuotas, probabilidades, enlaces y horas de las fuentes no cambian; el informe original de abajo es el texto verificado.",
  "Evento", "Empieza", "Ganador probable", "Veredicto", "Cuotas", "Fuentes", "Selección",
];
const PT = [
  "Sua seleção mudou com o pagamento aberto (horários, odds ou prazos de pesquisa). Revise a seleção revisada acima e confirme novamente.",
  "A liquidação espera até que cada arquivo do relatório seja obtido e seu hash e formato verificados; uma entrega que não puder ser verificada em 6 horas é reembolsável.",
  "mostrado pela sua carteira", "Relatório previsto até",
  "Um único pagamento de 1 IMD mais o gás do Ethereum, ao contrato de pagamento do IMD PICKS, após uma aprovação exata de 1 IMD se necessário.",
  "A reserva de reembolso é financiada à parte e não faz parte do seu pagamento. Enquanto tiver fundos, ela acrescenta os outros 0,5 IMD após uma falha do Swarm, um relatório não verificável ou nenhum relatório no prazo; recusas e relatórios atrasados não são complementados.",
  "Aprove exatamente 1 IMD se necessário e confirme um único pagamento ao contrato de pagamento do IMD PICKS ({c}). 0,5 IMD paga o trabalho do Swarm. Os outros 0,5 IMD são reembolsáveis se o trabalho falhar, se o relatório não for entregue até o prazo mostrado no pagamento (antes do início do seu primeiro evento) ou se seus arquivos não puderem ser verificados em 6 horas. Cada transferência é pública no Etherscan, e o token é {k} (18 decimais).",
  "ainda não implantado", "Baixar relatório estruturado (esquema 3)", "Baixar resumo traduzido", "Resumo traduzido",
  "Gerado a partir das previsões estruturadas verificadas, no seu idioma. Nomes, odds, probabilidades, links e horários das fontes não mudam; o relatório original abaixo é o texto verificado.",
  "Evento", "Início", "Vencedor provável", "Veredito", "Odds", "Fontes", "Escolha",
];
const IT = [
  "La tua selezione è cambiata durante il pagamento (orari, quote o scadenze di ricerca). Controlla la selezione aggiornata qui sopra, poi conferma di nuovo.",
  "Il regolamento attende che ogni file del report sia recuperato e che hash e formato siano verificati; una consegna non verificabile entro 6 ore è rimborsabile.",
  "indicato dal tuo wallet", "Report previsto entro",
  "Un solo pagamento di 1 IMD più il gas Ethereum, al contratto di pagamento IMD PICKS, dopo un'approvazione esatta di 1 IMD se serve.",
  "La riserva di rimborso è finanziata a parte e non fa parte del tuo pagamento. Finché ha fondi, aggiunge gli altri 0,5 IMD dopo un errore dello Swarm, un report non verificabile o nessun report entro la scadenza; rifiuti e report in ritardo non vengono integrati.",
  "Approva esattamente 1 IMD se serve, poi conferma un solo pagamento al contratto di pagamento IMD PICKS ({c}). 0,5 IMD paga il lavoro dello Swarm. Gli altri 0,5 IMD sono rimborsabili se il lavoro fallisce, se il report non arriva entro la scadenza mostrata al pagamento (prima dell'inizio del tuo primo evento) o se i suoi file non possono essere verificati entro 6 ore. Ogni trasferimento è pubblico su Etherscan e il token è {k} (18 decimali).",
  "non ancora distribuito", "Scarica il report strutturato (schema 3)", "Scarica il riepilogo tradotto", "Riepilogo tradotto",
  "Generato dalle previsioni strutturate verificate, nella tua lingua. Nomi, quote, probabilità, link e orari delle fonti restano invariati; il report originale qui sotto è il testo verificato.",
  "Evento", "Inizio", "Vincitore probabile", "Verdetto", "Quote", "Fonti", "Scelta",
];
const RU = [
  "Ваш выбор изменился, пока была открыта оплата (время начала, коэффициенты или сроки исследования). Проверьте обновлённый выбор выше и подтвердите снова.",
  "Расчёт ждёт, пока каждый файл отчёта не будет получен, а его хеш и формат проверены; доставку, которую нельзя проверить за 6 часов, можно вернуть.",
  "покажет ваш кошелёк", "Отчёт ожидается до",
  "Один платёж 1 IMD плюс газ Ethereum в платёжный контракт IMD PICKS, после точного разрешения на 1 IMD при необходимости.",
  "Резерв возвратов пополняется отдельно и не входит в ваш платёж. Пока в нём есть средства, он добавляет остальные 0,5 IMD после сбоя Swarm, непроверяемого отчёта или отсутствия отчёта к сроку; отказы и опоздавшие отчёты не доплачиваются.",
  "При необходимости разрешите ровно 1 IMD, затем подтвердите один платёж в платёжный контракт IMD PICKS ({c}). 0,5 IMD оплачивает задачу Swarm. Остальные 0,5 IMD возвращаются, если задача не удалась, если отчёт не доставлен к сроку, показанному при оплате (до начала вашего первого события), или если его файлы нельзя проверить за 6 часов. Каждый перевод публичен на Etherscan, токен — {k} (18 знаков).",
  "ещё не развёрнут", "Скачать структурированный отчёт (схема 3)", "Скачать переведённую сводку", "Переведённая сводка",
  "Создано из проверенных структурированных прогнозов на вашем языке. Имена, коэффициенты, вероятности, ссылки и время источников не изменены; исходный отчёт ниже — проверенный текст.",
  "Событие", "Начало", "Вероятный победитель", "Вердикт", "Коэффициенты", "Источники", "Выбор",
];
const JA = [
  "決済画面を開いている間に選択が変わりました（開始時刻、オッズ、または調査期限）。上の修正後の選択を確認し、もう一度確定してください。",
  "精算は、レポートのすべてのファイルを取得し、そのハッシュと形式を検証するまで待ちます。6 時間以内に検証できない配信は返金対象です。",
  "ウォレットに表示されます", "レポート期限",
  "1 IMD とイーサリアムのガス代を IMD PICKS の支払いコントラクトに 1 回で支払います（必要なら事前に 1 IMD ちょうどを承認）。",
  "返金リザーブは別に資金が入れられ、あなたの支払いには含まれません。資金がある間、Swarm の失敗、検証できないレポート、期限までにレポートがない場合に残りの 0.5 IMD を追加します。拒否と遅延レポートは対象外です。",
  "必要なら 1 IMD ちょうどを承認し、IMD PICKS の支払いコントラクト（{c}）への支払いを 1 回確定します。0.5 IMD は Swarm のジョブに支払われます。残りの 0.5 IMD は、ジョブが失敗した場合、決済時に表示された期限（最初のイベント開始前）までにレポートが届かない場合、またはそのファイルを 6 時間以内に検証できない場合に返金されます。すべての送金は Etherscan で公開され、トークンは {k}（小数 18 桁）です。",
  "未デプロイ", "構造化レポートをダウンロード（スキーマ 3）", "翻訳サマリーをダウンロード", "翻訳サマリー",
  "検証済みの構造化予測からあなたの言語で生成しました。名前、オッズ、確率、出典リンクと時刻は変更していません。下の元のレポートが検証済みの本文です。",
  "イベント", "開始", "勝利予想", "判定", "オッズ", "出典", "推奨",
];
const ZH = [
  "结账期间您的选择已变化（开始时间、赔率或研究截止时间）。请查看上方修订后的选择，然后再次确认。",
  "结算会等到报告的每个文件都已取回且其哈希和格式均已验证；6 小时内无法验证的交付可退款。",
  "由您的钱包显示", "报告截止时间",
  "向 IMD PICKS 支付合约一次性支付 1 IMD 加以太坊 gas，如有需要先精确授权 1 IMD。",
  "退款储备单独注资，不属于您的付款。在有资金时，若 Swarm 失败、报告无法验证或截止前无报告，它会补上另外的 0.5 IMD；被拒绝和迟到的报告不予补足。",
  "如有需要请精确授权 1 IMD，然后确认向 IMD PICKS 支付合约（{c}）的一次付款。0.5 IMD 支付 Swarm 任务。若任务失败、报告未在结账时显示的截止时间（您最早的赛事开始前）送达，或其文件无法在 6 小时内验证，另外 0.5 IMD 可退款。每笔转账都在 Etherscan 上公开，代币为 {k}（18 位小数）。",
  "尚未部署", "下载结构化报告（模式 3）", "下载翻译摘要", "翻译摘要",
  "根据已验证的结构化预测以您的语言生成。名称、赔率、概率、来源链接和时间均未改动；下方的原始报告为已验证文本。",
  "赛事", "开始", "可能获胜者", "结论", "赔率", "来源", "推荐",
];
const TH = [
  "รายการที่คุณเลือกเปลี่ยนระหว่างชำระเงิน (เวลาเริ่ม ราคา หรือกำหนดเวลาวิจัย) โปรดตรวจรายการที่แก้ไขด้านบน แล้วยืนยันอีกครั้ง",
  "การชำระบัญชีจะรอจนกว่าจะดึงไฟล์รายงานครบทุกไฟล์และตรวจสอบแฮชและรูปแบบแล้ว การส่งมอบที่ตรวจสอบไม่ได้ภายใน 6 ชั่วโมงขอคืนเงินได้",
  "กระเป๋าเงินของคุณจะแสดง", "กำหนดส่งรายงาน",
  "ชำระครั้งเดียว 1 IMD บวกค่าแก๊ส Ethereum ให้สัญญาชำระเงินของ IMD PICKS หลังอนุมัติ 1 IMD พอดีหากจำเป็น",
  "เงินสำรองคืนเงินได้รับทุนแยกต่างหากและไม่ใช่ส่วนหนึ่งของการชำระของคุณ ขณะที่ยังมีเงิน จะเติมอีก 0.5 IMD หลัง Swarm ล้มเหลว รายงานตรวจสอบไม่ได้ หรือไม่มีรายงานภายในกำหนด การปฏิเสธและรายงานล่าช้าจะไม่ได้รับการเติม",
  "อนุมัติ 1 IMD พอดีหากจำเป็น แล้วยืนยันการชำระครั้งเดียวให้สัญญาชำระเงินของ IMD PICKS ({c}) 0.5 IMD จ่ายงานของ Swarm อีก 0.5 IMD คืนได้หากงานล้มเหลว หากรายงานไม่ส่งภายในกำหนดที่แสดงตอนชำระเงิน (ก่อนกิจกรรมแรกของคุณเริ่ม) หรือหากตรวจสอบไฟล์ไม่ได้ภายใน 6 ชั่วโมง ทุกการโอนเปิดเผยบน Etherscan และโทเคนคือ {k} (18 ตำแหน่งทศนิยม)",
  "ยังไม่ได้ติดตั้ง", "ดาวน์โหลดรายงานแบบมีโครงสร้าง (สคีมา 3)", "ดาวน์โหลดสรุปที่แปลแล้ว", "สรุปที่แปลแล้ว",
  "สร้างจากการคาดการณ์แบบมีโครงสร้างที่ตรวจสอบแล้วในภาษาของคุณ ชื่อ ราคา ความน่าจะเป็น ลิงก์และเวลาของแหล่งข้อมูลไม่เปลี่ยน รายงานต้นฉบับด้านล่างคือข้อความที่ตรวจสอบแล้ว",
  "กิจกรรม", "เริ่ม", "ผู้ชนะที่เป็นไปได้", "ข้อสรุป", "ราคา", "แหล่งข้อมูล", "ตัวเลือก",
];
const PCM = [
  "Your selection change while checkout open (start time, price or research deadline). Check the new selection for up, then confirm again.",
  "Settlement go wait until we collect every report file and check im hash and format; if we no fit check delivery inside 6 hours, you fit collect refund.",
  "your wallet go show am", "Report suppose land before",
  "One payment of 1 IMD plus Ethereum gas, to IMD PICKS payment contract, after exact 1 IMD approval if e need am.",
  "Refund reserve get im own separate money and e no be part of your payment. As long as money dey inside, e go add the other 0.5 IMD after Swarm fail, report wey we no fit check, or no report before deadline; refusal and late report no dey get top-up.",
  "Approve exactly 1 IMD if e need am, then confirm one payment to IMD PICKS payment contract ({c}). 0.5 IMD pay for Swarm work. The other 0.5 IMD go come back if the work fail, if report no land before the deadline wey checkout show (before your first event start), or if we no fit check im files inside 6 hours. Every transfer dey public for Etherscan, and the token na {k} (18 decimals).",
  "never deploy yet", "Download structured report (schema 3)", "Download summary for your language", "Summary for your language",
  "We make am from the checked structured predictions, for your language. Names, prices, probabilities, source links and times no change; the original report wey dey down na the checked text.",
  "Event", "E go start", "Who fit win", "Verdict", "Odds", "Sources", "Pick",
];
const row = (r: string[]) => Object.fromEntries(V11_KEYS.map((k, i) => [k, r[i]]));
export const V11: Record<string, Record<string, string>> = { fr: row(FR), es: row(ES), pt: row(PT), it: row(IT), ru: row(RU), ja: row(JA), zh: row(ZH), th: row(TH), pcm: row(PCM) };
