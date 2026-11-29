/**
 * Price tiers shown to customers (V9 prices, V10 distribution): the tier table (current tier marked), the next-tier hint, and the expandable
 * payment terms with the exact split and refund coverage for the selection's own price. All numbers come from
 * engine/pricing.ts, the mirror of ImdPicksEscrow.priceFor / splitOf.
 */
import { PRICE_TIERS, imd, nextTierIn, priceFor, refundCoverage, splitOf, MAX_EVENTS } from "./engine/pricing";
import { useT } from "./i18n";

/** Price for a selection size, or the tier-1 price for an empty selection (what the first event will cost). */
export const priceOf = (n: number) => priceFor(Math.min(Math.max(n, 1), MAX_EVENTS));
export const priceText = (n: number) => imd(priceOf(n));

export function TierTable({ n, compact = false }: { n: number; compact?: boolean }) {
  const t = useT();
  const next = n > 0 && n <= MAX_EVENTS ? nextTierIn(n) : null;
  return (
    <div className={`tiers${compact ? " compact" : ""}`}>
      <table className="tier-table">
        <caption>{t("Price tiers")}</caption>
        <tbody>
          {PRICE_TIERS.map((tier) => {
            const on = n >= tier.min && n <= tier.max;
            return (
              <tr key={tier.tier} className={on ? "on" : undefined} aria-current={on ? "true" : undefined}>
                <th scope="row">{t("{a}–{b} events", { a: tier.min, b: tier.max })}</th>
                <td className="num">{imd(tier.price)} IMD</td>
                <td className="fine">{on ? t("Your selection") : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {next && next.more > 0 && <p className="fine">{t("{n} more events moves this selection to {p} IMD.", { n: next.more, p: imd(next.price) })}</p>}
    </div>
  );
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
