/** Native quote notice plus historical escrow pricing helpers and terms for recovery readers. */
import { imd, priceFor, refundCoverage, splitOf, MAX_EVENTS } from "./engine/pricing";
import { useT } from "./i18n";

/** Historical escrow price helper, retained for old receipts and recovery. Never a native checkout quote. */
export const priceOf = (n: number) => priceFor(Math.min(Math.max(n, 1), MAX_EVENTS));
export const priceText = (n: number) => imd(priceOf(n));

/** New orders use the Intake's live quote. Historical prices below remain for escrow recovery. */
export function TierTable({ n: _n, compact = false }: { n: number; compact?: boolean }) {
  const t = useT();
  return <div className={`tiers${compact ? " compact" : ""}`}><p className="fine">{t("The current IMD fee is quoted at checkout. Ethereum gas is extra.")}</p></div>;
}

/** Expandable terms: distribution, refund coverage and reserve, for this selection's price. Closed by default. */
export function PayTerms({ n, due }: { n: number; due: string }) {
  const t = useT();
  const p = priceOf(n), s = splitOf(p), c = refundCoverage(p);
  return (
    <details className="terms">
      <summary>{t("Payment terms, refunds and coverage")}</summary>
      <p className="fine">{t("Of your {p} IMD, {s} IMD pays the Swarm research job when it opens. After a verified, on-time report, {b} IMD is permanently burned and {w} IMD goes to each of the two developer wallets.", { p: imd(p), s: imd(s.swarm), b: imd(s.burn), w: imd(s.wallet1) })}</p>
      <p className="fine">{t("If the Swarm fails, the report cannot be verified, or it is not delivered by {x}, {r} IMD is refundable to your wallet. A late report stays available, marked late, and is never charged as on time.", { x: due, r: imd(c.escrowRefund) })}</p>
      <p className="fine">{t("Settlement waits until every report file is retrieved and its hash and format are verified; a delivery that cannot be verified within 6 hours is refundable.")}</p>
      <p className="fine">{t("The refund reserve is funded separately and is not part of your payment. While it holds at least {s} IMD it can return the other {s} IMD after a Swarm failure, an empty result or no report by the deadline, starting one day after the order's last possible delivery time. It does not return it after a report that was delivered and then rejected or left unverified, after a refusal, or after a late report. Its balance is public and may be zero.", { s: imd(c.reserveTopUp) })}</p>
      <p className="fine">{t("0.5 IMD opens one Swarm job for your selection, at the Intake's flat price for up to 14 events. The rest of a larger price adds to the burn and the developer rewards. Gas is extra and goes to the Ethereum network, not to IMD PICKS.")}</p>
    </details>
  );
}
