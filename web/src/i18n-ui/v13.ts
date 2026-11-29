/**
 * Strings added by V9.1 (revision): accurate late-refund amounts per tier, the pre-payment schedule recheck when a feed
 * does not answer, the Next Up outage state and the report's pending/failed delivery-time read.
 * The worker's own translations, not reviewed by native speakers. "IMD", "Ethereum", "ESPN" and {placeholders} are unchanged.
 * English and Nigerian English (en-NG) use the source text.
 */
export const V13_KEYS = [
  "Report delivered after the deadline: marked late, not a pre-event prediction. {r} IMD was refunded.",
  "Could not confirm the schedule for {x}. Nothing was charged. Review your selection and try again.",
  "Could not load upcoming events.",
  "Reading the delivery time from Ethereum. Pre-event timing is checked once it is confirmed.",
  "Could not read the delivery time from Ethereum, so pre-event timing is not checked yet.",
  "Retry",
];
const FR = [
  "Rapport livré après l'échéance : marqué en retard, ce n'est pas une prédiction d'avant-match. {r} IMD ont été remboursés.",
  "Impossible de confirmer le calendrier pour {x}. Rien n'a été débité. Vérifiez votre sélection et réessayez.",
  "Impossible de charger les événements à venir.",
  "Lecture de l'heure de livraison sur Ethereum. Le respect de l'avant-match est vérifié dès qu'elle est confirmée.",
  "Impossible de lire l'heure de livraison sur Ethereum : le respect de l'avant-match n'est pas encore vérifié.",
  "Réessayer",
];
const ES = [
  "Informe entregado después del plazo: marcado como tardío, no es una predicción previa al evento. Se reembolsaron {r} IMD.",
  "No se pudo confirmar el calendario de {x}. No se cobró nada. Revisa tu selección e inténtalo de nuevo.",
  "No se pudieron cargar los próximos eventos.",
  "Leyendo la hora de entrega en Ethereum. El horario previo al evento se comprueba en cuanto se confirma.",
  "No se pudo leer la hora de entrega en Ethereum, así que el horario previo al evento aún no está comprobado.",
  "Reintentar",
];
const PT = [
  "Relatório entregue após o prazo: marcado como atrasado, não é uma previsão pré-evento. {r} IMD foram reembolsados.",
  "Não foi possível confirmar o calendário de {x}. Nada foi cobrado. Revise sua seleção e tente novamente.",
  "Não foi possível carregar os próximos eventos.",
  "Lendo o horário de entrega no Ethereum. O horário pré-evento é verificado assim que for confirmado.",
  "Não foi possível ler o horário de entrega no Ethereum, então o horário pré-evento ainda não foi verificado.",
  "Tentar novamente",
];
const IT = [
  "Report consegnato dopo la scadenza: segnato in ritardo, non è una previsione pre-evento. {r} IMD sono stati rimborsati.",
  "Impossibile confermare il calendario per {x}. Non è stato addebitato nulla. Controlla la selezione e riprova.",
  "Impossibile caricare i prossimi eventi.",
  "Lettura dell'orario di consegna da Ethereum. Il rispetto del pre-evento viene verificato appena è confermato.",
  "Impossibile leggere l'orario di consegna da Ethereum: il rispetto del pre-evento non è ancora verificato.",
  "Riprova",
];
const RU = [
  "Отчёт доставлен после срока: помечен как поздний, это не прогноз до события. {r} IMD возвращены.",
  "Не удалось подтвердить расписание для {x}. Средства не списаны. Проверьте выбор и попробуйте снова.",
  "Не удалось загрузить ближайшие события.",
  "Читаем время доставки из Ethereum. Соответствие сроку до события проверяется после подтверждения.",
  "Не удалось прочитать время доставки из Ethereum, поэтому срок до события ещё не проверен.",
  "Повторить",
];
const JA = [
  "期限後に届いたレポート：遅延として記録され、試合前の予測ではありません。{r} IMD は返金済みです。",
  "{x} のスケジュールを確認できませんでした。請求は行われていません。選択内容を確認してもう一度お試しください。",
  "今後のイベントを読み込めませんでした。",
  "Ethereum から配信時刻を読み込んでいます。確認でき次第、試合前かどうかを検証します。",
  "Ethereum から配信時刻を読み込めなかったため、試合前かどうかはまだ検証されていません。",
  "再試行",
];
const ZH = [
  "报告在截止时间后送达：已标记为迟到，不属于赛前预测。{r} IMD 已退款。",
  "无法确认 {x} 的赛程。未扣除任何费用。请检查您的选择后重试。",
  "无法加载即将开始的赛事。",
  "正在从 Ethereum 读取送达时间。确认后将核验是否为赛前送达。",
  "无法从 Ethereum 读取送达时间，因此尚未核验是否为赛前送达。",
  "重试",
];
const TH = [
  "รายงานส่งหลังกำหนด: ถูกระบุว่าล่าช้า ไม่ใช่การคาดการณ์ก่อนการแข่งขัน คืนเงินแล้ว {r} IMD",
  "ไม่สามารถยืนยันตารางการแข่งขันของ {x} ได้ ยังไม่มีการเรียกเก็บเงิน โปรดตรวจสอบรายการที่เลือกแล้วลองอีกครั้ง",
  "ไม่สามารถโหลดรายการแข่งขันที่กำลังจะมาถึงได้",
  "กำลังอ่านเวลาส่งจาก Ethereum ระบบจะตรวจสอบว่าส่งก่อนการแข่งขันหรือไม่เมื่อยืนยันแล้ว",
  "ไม่สามารถอ่านเวลาส่งจาก Ethereum จึงยังไม่ได้ตรวจสอบว่าส่งก่อนการแข่งขันหรือไม่",
  "ลองอีกครั้ง",
];
const PCM = [
  "Report land after deadline: we mark am late, e no be prediction before the event. {r} IMD don go back to you.",
  "We no fit confirm the schedule for {x}. We no charge anything. Check your selection and try again.",
  "We no fit load the events wey dey come.",
  "We dey read the delivery time from Ethereum. We go check say e land before the event once e confirm.",
  "We no fit read the delivery time from Ethereum, so we never check say e land before the event.",
  "Try again",
];
const row = (r: string[]) => Object.fromEntries(V13_KEYS.map((k, i) => [k, r[i]]));
export const V13: Record<string, Record<string, string>> = { fr: row(FR), es: row(ES), pt: row(PT), it: row(IT), ru: row(RU), ja: row(JA), zh: row(ZH), th: row(TH), pcm: row(PCM) };
