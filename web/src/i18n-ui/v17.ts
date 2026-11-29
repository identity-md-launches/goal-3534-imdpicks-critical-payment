/**
 * Strings added by the Swarm activation round: the capacity gate in checkout (the settlement Worker's /capacity).
 * One English key list and one row per language, aligned by index. The worker's own translations, not reviewed by
 * native speakers. "IMD", "Swarm" and {placeholders} are unchanged.
 */
export const V17_KEYS = [
  "The Swarm queue is full or the delivery service is not ready, so new paid orders are paused. Nothing was charged. Try again in a few minutes.",
  "Checking Swarm capacity…",
  "Schedule unavailable",
] as const;
const FR = ["La file du Swarm est pleine ou le service de livraison n'est pas prêt : les nouvelles commandes payantes sont en pause. Rien n'a été débité. Réessayez dans quelques minutes.", "Vérification de la capacité du Swarm…", "Programme indisponible"];
const ES = ["La cola del Swarm está llena o el servicio de entrega no está listo, así que los nuevos pedidos de pago están en pausa. No se cobró nada. Inténtalo de nuevo en unos minutos.", "Comprobando la capacidad del Swarm…", "Calendario no disponible"];
const PT = ["A fila do Swarm está cheia ou o serviço de entrega não está pronto, por isso novos pedidos pagos estão em pausa. Nada foi cobrado. Tente novamente em alguns minutos.", "Verificando a capacidade do Swarm…", "Calendário indisponível"];
const IT = ["La coda dello Swarm è piena o il servizio di consegna non è pronto, quindi i nuovi ordini a pagamento sono in pausa. Non è stato addebitato nulla. Riprova tra qualche minuto.", "Verifica della capacità dello Swarm…", "Calendario non disponibile"];
const RU = ["Очередь Swarm заполнена или служба доставки не готова, поэтому новые платные заказы приостановлены. Ничего не списано. Попробуйте через несколько минут.", "Проверяем загрузку Swarm…", "Расписание недоступно"];
const JA = ["Swarm のキューが満杯か、配信サービスの準備ができていないため、新しい有料注文を一時停止しています。請求は発生していません。数分後にもう一度お試しください。", "Swarm の空き状況を確認中…", "日程を取得できません"];
const ZH = ["Swarm 队列已满或交付服务尚未就绪，新的付费订单已暂停。未扣任何费用。请几分钟后再试。", "正在检查 Swarm 容量…", "赛程不可用"];
const TH = ["คิวของ Swarm เต็มหรือบริการส่งรายงานยังไม่พร้อม จึงหยุดรับคำสั่งซื้อแบบชำระเงินใหม่ชั่วคราว ไม่มีการเรียกเก็บเงิน โปรดลองอีกครั้งในอีกไม่กี่นาที", "กำลังตรวจสอบความพร้อมของ Swarm…", "ไม่มีตารางการแข่งขัน"];
const PCM = ["Swarm queue don full or the delivery service never ready, so new paid orders dey pause. Nobody charge you. Try again after some minutes.", "We dey check Swarm capacity…", "Schedule no dey available"];
const row = (r: string[]) => Object.fromEntries(V17_KEYS.map((k, i) => [k, r[i]]));
export const V17: Record<string, Record<string, string>> = { fr: row(FR), es: row(ES), pt: row(PT), it: row(IT), ru: row(RU), ja: row(JA), zh: row(ZH), th: row(TH), pcm: row(PCM) };
