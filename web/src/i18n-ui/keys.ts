/**
 * Every remaining interface string (Sports filters and matchup panel, slip, report view, parlay calculator, Track Record,
 * backtest, My Research, Swap, admin, checkout errors and payment-verification notes), in source order.
 * Each language file in this folder is an array aligned with UI_KEYS; scripts/i18n-check.mjs fails when a t()/tr()
 * string in src has no entry in a non-English language, when a row has the wrong length, or when a {placeholder} is lost.
 */
export const UI_KEYS = [
  "Not enough timestamped data for a backtest", // 0
  "Ethereum did not answer within 25 seconds. Close and reopen checkout to try again; nothing was charged.", // 1
  "I cancelled the Swarm request in my wallet: discard its hash", // 2
  "I cancelled the second payment transfer in my wallet: discard its hash", // 3
  "I cancelled the third payment transfer in my wallet: discard its hash", // 4
  "Earlier payments could not be checked, so nothing was charged. {e}", // 5
  "The approval reverted.", // 6
  "The Swarm request reverted. Nothing else was charged.", // 7
  "The Swarm payment did not verify on-chain. Nothing else was charged.", // 8
  "The Swarm job is not confirmed, so nothing else was sent.", // 9
  "Payment 2 of 3 did not verify.", // 10
  "Payment 3 of 3 did not verify.", // 11
  "Remove {x}", // 12
  "Request declined in the wallet.", // 13
  "Tennis", // 14
  "Football", // 15
  "Later", // 16
  "Remove {x} from favorites", // 17
  "Add {x} to favorites", // 18
  "Record", // 19
  "Bookmaker no-vig", // 20
  "Bookmaker margin", // 21
  "Venue", // 22
  "ESPN publishes no form, head-to-head or injury summary for individual {s} bouts and matches. The Swarm researches them from other sources and cites them in the report.", // 23
  "Form and injuries could not be loaded from ESPN.", // 24
  "Loading form, head-to-head and injuries…", // 25
  "Recent form: {x}", // 26
  "Last {n} results", // 27
  "Momentum {x} of the last {n}", // 28
  "No recent form published.", // 29
  "{n} on the injury report", // 30
  "No injuries listed by ESPN.", // 31
  "No head-to-head published by ESPN.", // 32
  "Expected lineups are not in ESPN's public feed; the Swarm checks confirmed lineups and news before it concludes. Source: ESPN, read {d}.", // 33
  "Favorite team", // 34
  "Starts too soon to research", // 35
  "You can select at most {n} events. Remove one to add this.", // 36
  "This event starts in under 3 hours, too soon for the Swarm to research it.", // 37
  "Added {x}.", // 38
  "Removed {x}.", // 39
  "Filter by sport", // 40
  "League", // 41
  "All leagues", // 42
  "Date", // 43
  "Search teams, fighters, players", // 44
  "Tap an event to add it. Select 1 to {n} events from any sports.", // 45
  "Research closes 3 hours before the start, so the Swarm has time to work. Events inside that window are greyed out.", // 46
  "ESPN schedules could not be loaded.", // 47
  "ESPN did not answer for: {x}.", // 48
  "Retry schedules", // 49
  "No favorites yet. Tap the star beside a team or athlete in a matchup.", // 50
  "No upcoming {s}events match that search.", // 51
  "No upcoming {s}events in this window.", // 52
  "Team sports list the next 7 days, UFC and tennis the next 30.", // 53
  "{n} of {m}", // 54
  "Add 1 to {n} upcoming events from any sports. The Swarm chooses the markets and may recommend no pick.", // 55
  "Starts too soon, will be left out", // 56
  "Saved automatically in this browser.", // 57
  "Follow-up question for the Swarm (optional)", // 58
  "e.g. How much does the back-to-back schedule matter?", // 59
  "Included in the next analysis of this selection. It is part of the same 1 IMD analysis; asking about a selection already researched starts a new analysis at 1 IMD.", // 60
  "Research 1 event for 1 IMD", // 61
  "Research {n} events for 1 IMD", // 62
  "Add an event to continue", // 63
  "Saved to My Research.", // 64
  "Name this selection", // 65
  "Save", // 66
  "Puck line", // 67
  "Run line", // 68
  "Handicap", // 69
  "Total runs", // 70
  "Total games", // 71
  "Total rounds", // 72
  "Unknown", // 73
  "Research {n} for 1 IMD", // 74
  "All {n} events", // 75
  "No events open for research right now. Research closes 3 hours before the start.", // 76
  "Percentages beside each name are the bookmaker's no-vig probabilities from the ESPN line, not the Swarm's.", // 77
  "Seven sports, one analysis", // 78
  "How it works", // 79
  "You select", // 80
  "Up to 14 events across UFC, NHL, NFL, NBA, MLB, tennis and football.", // 81
  "The Swarm researches", // 82
  "Specialists, a model, both sides argued and a critic. No pick when there is no edge.", // 83
  "Results stay public", // 84
  "Timestamped on Ethereum before kick-off and settled from ESPN finals, wins and losses alike.", // 85
  "Open", // 86
  "Reading Ethereum…", // 87
  "No paid analyses yet. Yours could be the first.", // 88
  "1 event · block {b}", // 89
  "{n} events · block {b}", // 90
  "Delivered", // 91
  "Ended", // 92
  "Researching", // 93
  "Analyses paid on Ethereum", // 94
  "Reports delivered", // 95
  "No events selected yet.", // 96
  "book", // 97
  "no line", // 98
  "Selection panel", // 99
  "Admin", // 100
  "Research", // 101
  "IMD PICKS home", // 102
  "Main", // 103
  "Picks", // 104
  "Sections", // 105
  "Swap between ETH, IMD, USDC and USDT from your own wallet. Quotes from the KyberSwap aggregator, with no platform fee.", // 106
  "Selection", // 107
  "{n} selected · save", // 108
  "{n} selected · review", // 109
  "1 IMD per analysis plus Ethereum gas, paid in the IMD token {token} on Ethereum Mainnet. Every payment is public on Etherscan.", // 110
  "Report delivered", // 111
  "Refused by the Swarm", // 112
  "Ended without a result", // 113
  "{x} could not be read from Ethereum, so totals are shown as unknown, not zero.", // 114
  "not sent", // 115
  "Swarm Research", // 116
  "Every analysis paid through the IdentityMD Intake since it was deployed, read from public Ethereum logs. Open one to follow its progress and results.", // 117
  "Yours in this browser", // 118
  "All IMD PICKS analyses", // 119
  "Reading the Intake's logs on Ethereum…", // 120
  "The analysis archive", // 121
  "No paid analyses yet. The first one will appear here as soon as its payment confirms.", // 122
  "Paid by {x}", // 123
  "1 event", // 124
  "{n} events", // 125
  "Paid 1 IMD", // 126
  "Payment unfinished", // 127
  "Not paid", // 128
  "Connect the wallet that paid for this analysis to open it.", // 129
  "This analysis is not saved in this browser for {a}. Find it under Swarm Research.", // 130
  "Your analysis", // 131
  "Reading the Swarm request on Ethereum…", // 132
  "Payment receipt", // 133
  "unconfirmed", // 134
  "Total 1 IMD plus gas. Started {d} from {a}. Selection id {s}: the same selection is never charged twice from this wallet. Keep this page's link as your receipt; every transfer is public on Etherscan.", // 135
  "Reading this analysis from Ethereum…", // 136
  "Request {x}", // 137
  "Request {x} is not in block {b}.", // 138
  "Paid on Ethereum", // 139
  "Swarm researching", // 140
  "Delivery manifest verified", // 141
  "Report files verified", // 142
  "Report matches its on-chain hash", // 143
  "Analysis of 1 event", // 144
  "Analysis of {n} events", // 145
  "Link copied", // 146
  "Copy share link", // 147
  "waiting", // 148
  "The Swarm did not deliver", // 149
  "The rest of the payment is only sent after the Swarm request succeeds, so a request that reverts costs nothing more. Once a job is open, its share has already gone to the Swarm and burned IMD cannot return, so this site cannot refund automatically. The receipts on this page prove what was paid; keep the link and see Payment terms under How It Works.", // 150
  "Downloading the Swarm report…", // 151
  "The report at {u} could not be downloaded: {e}", // 152
  "The delivery manifest verified, but these report files are not downloaded yet: {x}. Files that verified are shown below.", // 153
  "Events sent to the Swarm", // 154
  "Research, not advice. No result is guaranteed. 18+ only.", // 155
  "Researching for {x}. The Swarm writes its answer on Ethereum when the work ends; this page checks every minute, and you can close it and come back with the share link or from My Research.", // 156
  "This is taking longer than usual. Nothing is lost: the payment and the job are on Ethereum and the report will appear here when it is written.", // 157
  "The Swarm has not answered in 48 hours, which is overdue. Your receipts are on this page. The job stays open on the IdentityMD Intake and can still complete; if it ends without a result this page will say so. Contact IdentityMD with the request id above; a refund cannot be automatic because part of the payment is burned.", // 158
  "Ask the Swarm a follow-up", // 159
  "Ask a question", // 160
  "A follow-up is a new analysis of these events with your question in the brief:", // 161
  "1 IMD plus gas", // 162
  ", charged only when you confirm checkout. Events that start within 3 hours cannot be included.", // 163
  "Your question", // 164
  "{l} of 1 event still open for research.", // 165
  "{l} of {n} events still open for research.", // 166
  "Loading schedules…", // 167
  "Load events with my question", // 168
  "+{n} more in the report", // 169
  "Beyond the Odds. Verified on Ethereum · request {x}…", // 170
  "Research, not betting advice. 18+.", // 171
  "Warning: the report does not match its on-chain hash. Its predictions are not verified and are left out of the Track Record.", // 172
  "The Swarm wrote no hash for this report, so it could not be verified. Its predictions are left out of the Track Record.", // 173
  "Verified: the delivery manifest matches the hash the Swarm wrote on Ethereum, and the predictions below match the hash that manifest declares for their file.", // 174
  "Verified: the delivery manifest matches the hash the Swarm wrote on Ethereum, and the report below matches the SHA-256 that manifest declares for it.", // 175
  "The delivery manifest matches its on-chain hash, but none of the files it lists could be downloaded and verified. Nothing unverified is shown as the report.", // 176
  "Verified: the predictions below are inside the report whose bytes match the hash the Swarm wrote on Ethereum.", // 177
  "Verified: the predictions below are the exact bytes that match the hash the Swarm wrote on Ethereum.", // 178
  "The report text matches its on-chain hash, but the predictions below come from a separate report.json that the hash does not cover. They are unverified and left out of the Track Record.", // 179
  "Verified: the report's bytes match the hash the Swarm wrote on Ethereum.", // 180
  "Swarm report", // 181
  "Open the original", // 182
  "The Swarm reports {n} agents took part", // 183
  "Generated {d}", // 184
  "Download predictions (JSON)", // 185
  "Download share card", // 186
  "Answer to the follow-up question", // 187
  "Strongest selection", // 188
  "Weakest selection", // 189
  "hash verified", // 190
  "hash does not match, not shown", // 191
  "not downloaded: {e}", // 192
  "not checked", // 193
  "{n} bytes", // 194
  "Parlay of {n} picks", // 195
  "Remove a leg to recalculate", // 196
  "If the legs were independent", // 197
  "needs 2 legs", // 198
  "not possible", // 199
  "Correlation-adjusted", // 200
  "unavailable", // 201
  "The Swarm's own estimate", // 202
  "The Swarm's correlation note", // 203
  "These selections cannot both win. Remove one to recalculate.", // 204
  "Two legs are on the same event and no verified joint model covers that combination, so the adjusted chance is unavailable. Remove one to recalculate.", // 205
  "Weak selections (under 55% or negative edge): {x}. Consider leaving them out.", // 206
  "Model: Gaussian copula, 40,000 fixed-seed draws, for picks on different events. Assumed correlation 0.1 within one league on the same day, 0 otherwise. Opposing winner picks on one event cannot both win; other same-event combinations are not priced.", // 207
  "Report", // 208
  "Report text", // 209
  "Most probable winner", // 210
  "Data quality", // 211
  "Potential edge", // 212
  "{x} pts", // 213
  "n/a", // 214
  "Result", // 215
  "checking…", // 216
  "For", // 217
  "Against", // 218
  "{n} sources", // 219
  "Markets the Swarm evaluated", // 220
  "Recommended", // 221
  "Value is the expected return per unit at the recorded price. The highest probability and the best value are often different selections.", // 222
  "Won", // 223
  "Lost", // 224
  "Void", // 225
  "Not settled yet", // 226
  "Needs manual settlement", // 227
  "report does not match its on-chain hash", // 228
  "no hash was written on-chain", // 229
  "predictions are in a report.json the hash does not cover", // 230
  "no structured predictions in the hashed report", // 231
  "moneyline", // 232
  "Settling delivered reports against ESPN…", // 233
  "No verified results yet. A pick counts once its report is verified on Ethereum before the event starts and ESPN posts the final.", // 234
  "Losses are never hidden. Picks recorded after the start, or with unknown timing, are listed on the Track Record and left out.", // 235
  "Every verified prediction the Swarm delivered for IMD PICKS since the Intake was deployed, settled automatically against ESPN final scores. Losses stay listed. Only picks recorded on Ethereum before their event started count toward performance; later ones are listed as ineligible.", // 236
  "Reading reports from Ethereum and settling them against ESPN…", // 237
  "The Track Record", // 238
  "Analyses delivered", // 239
  "Parlays won", // 240
  "Hypothetical ROI, 1 unit per price-verified pick ({n} of {m} settled have a recorded price)", // 241
  "Hypothetical net profit, units", // 242
  "Ineligible: recorded after start or timing unknown", // 243
  "Most-probable-winner accuracy", // 244
  "Brier score, value picks (lower is better)", // 245
  "Brier score, most-probable winners", // 246
  "No settled picks yet.", // 247
  "Calibration appears after the first settled picks.", // 248
  "Hypothetical net profit over time", // 249
  "Needs at least two settled picks with a recorded price.", // 250
  "Cumulative net profit, units", // 251
  "{n} of {m} settled picks have a usable recorded price.", // 252
  "No verified reports delivered yet. Nothing is shown until the Swarm has actually delivered.", // 253
  "timing unknown, not counted", // 254
  "recorded before start", // 255
  "recorded after start, not counted", // 256
  "Delivered but not verified", // 257
  "These reports are listed with their receipts and left out of every number above.", // 258
  "receipt", // 259
  "Out-of-sample backtest", // 260
  "{s} settled snapshots stored in this browser; the first evaluation needs {a} earlier picks to fit on and {h} later picks to score.", // 261
  "Evaluation period (fit)", // 262
  "{n} picks", // 263
  "Holdout period (scored)", // 264
  "Frozen cutoff", // 265
  "Coverage", // 266
  "{u} of {s} settled snapshots used, {p} awaiting results", // 267
  "Holdout Brier, as stated / recalibrated", // 268
  "Holdout accuracy", // 269
  "Calibration by sport, holdout only", // 270
  "Sport", // 271
  "Mean stated probability", // 272
  "Hit rate", // 273
  "Each pre-start prediction is stored once with the features it was made with and never rewritten. The cutoff and the recalibration fitted before it are frozen the first time enough data exists; only picks recorded after the cutoff are scored, and no result that was unknown at the cutoff is used to fit. The fitted correction is sent to the Swarm as feedback; it does not change any stated probability.", // 274
  "Restricted", // 275
  "Connect the operator wallet to open internal accounting.", // 276
  "This page is for the IMD PICKS operator wallet only.", // 277
  "The signature did not come from the operator key. Access stays closed.", // 278
  "Sign a one-time message with the operator wallet to prove you hold its key. Signing sends no transaction and costs nothing.", // 279
  "Confirm in your wallet…", // 280
  "Sign in to open accounting", // 281
  "Swarm research", // 282
  "Developer", // 283
  "Burned", // 284
  "Connect MetaMask or Rabby to see balances, research and transactions. Saved selections below work without a wallet.", // 285
  "Total IMD spent here, confirmed", // 286
  "Nothing saved yet. Save a selection from the panel on Sports or My Picks.", // 287
  "You have {n} selected now.", // 288
  "saved {d}", // 289
  "Load", // 290
  "Delete", // 291
  "No analyses paid from {a} in this browser.", // 292
  "Recovered from Ethereum", // 293
  "Every analysis this wallet paid for, read from public Intake logs, so reports survive a cleared browser, another device or a reconnected wallet. Checked again every two minutes.", // 294
  "Your analyses", // 295
  "No analyses from {a} on Ethereum yet.", // 296
  "Transactions", // 297
  "No IMD PICKS transactions from this browser yet.", // 298
  "Swaps are listed on", // 299
  "Etherscan for {a}", // 300
  "All public analyses", // 301
  "Notifications are on for this browser.", // 302
  "Notifications are blocked in this browser's settings.", // 303
  "This browser does not support notifications.", // 304
  "A notification appears while IMD PICKS is open in a tab and a report you paid for, or one you are watching, is delivered or ends. Injury and lineup alerts are not offered: no licensed injury feed is connected, and ESPN's public schedule does not carry them reliably.", // 305
  "What the Swarm does", // 306
  "The IMD Swarm is a network of AI agents run by IdentityMD. Each analysis buys one job through the IdentityMD Intake contract. The brief gives the Swarm freedom to investigate and asks for independent sport specialists, a statistical model, an advocate for each side, a critical reviewer and a mandatory final consensus. It covers styles, momentum, injuries and health, opponent quality, competition level, experience, tactics, fatigue and recovery, coaching, motivation, travel, weather and news, and for UFC striking, wrestling, grappling, cardio, durability, fight IQ and paths to victory, without automatically favouring veterans or unbeaten prospects. It may answer \"insufficient evidence\" instead of inventing certainty. How many agents take part is decided by the Swarm and the budget; the page shows the count only when the report states it.", // 307
  "The price is exactly 1 IMD per complete analysis of 1 to 14 events, plus Ethereum gas paid to the network. A follow-up question is a new analysis at the same price, disclosed before checkout.", // 308
  "Your wallet signs an approval and three IMD transfers. The first opens the Swarm job through the IdentityMD Intake ({i}); the other two complete the payment to IMD PICKS, and part of every payment is permanently burned. Every transfer is public on Etherscan, and the token is {k} (18 decimals).", // 309
  "The same selection from the same wallet is never charged twice: earlier payments are checked on Ethereum before anything is sent, and an unfinished payment resumes instead of starting again.", // 310
  "Refunds: if the Swarm request fails, nothing more is charged. Once the job is open, its share has gone to the Swarm and burned IMD cannot return, so a failed or overdue job cannot be refunded automatically; the research page keeps its receipts.", // 311
  "Reports are AI research, not financial or betting advice, and can be wrong.", // 312
  "Not available", // 313
  "Automatic refunds once a Swarm job is open. No escrow contract is deployed, so a failed job is flagged with its receipts instead.", // 314
  "Injury and lineup notifications. No licensed injury or lineup feed is connected; the Swarm researches injuries inside each analysis.", // 315
  "Athlete photos for every fighter and player. ESPN's public schedule supplies team logos and some athlete images; others show an initial.", // 316
  "WalletConnect and Coinbase Smart Wallet. MetaMask and Rabby connect directly; on a phone, open the site in the MetaMask or Coinbase Wallet browser.", // 317
  "Bookmaker odds beyond what ESPN publishes, usually one DraftKings line. Events without a line show none.", // 318
  "Settlement of markets other than winner picks (moneyline, match winner, match result). Handicaps, spreads, totals and props are marked for manual settlement, never guessed.", // 319
  "Lifetime history beyond what public RPCs serve. The archive is read from the Intake's deployment block; if a range cannot be read, the page says so and offers Retry instead of showing zero.", // 320
  "IMD PICKS is research, not betting advice, and it takes no bets. Probabilities are estimates and upsets happen. There is no guarantee of profit, and past results do not predict future ones. You must be 18 or older, or the legal age for sports betting where you live, and follow your local laws. Never stake money you need.", // 321
  "Need help? Call or text 1-800-GAMBLER (US), or visit", // 322
  "or", // 323
  "Your wallet stays yours. The site never asks for a recovery phrase or private key. Approvals are for the exact amount of one payment or one swap. Revoke any approval at", // 324
  "Schedules, records, logos and odds come from ESPN's public site API and stay the property of their owners. Photos from Unsplash under the Unsplash License.", // 325
  "Quote failed ({s})", // 326
  "The route did not match the selected tokens.", // 327
  "Approved exactly {x} {s}.", // 328
  "Approval reverted.", // 329
  "Could not build the swap.", // 330
  "Unexpected router address; swap refused.", // 331
  "The built swap does not match your amount; swap refused.", // 332
  "Swap sent. Waiting for the block…", // 333
  "Swapped {a} {f} for about {b} {t}.", // 334
  "The swap reverted (price moved beyond your slippage). Nothing was exchanged.", // 335
  "You pay", // 336
  "Token to pay", // 337
  "Balance", // 338
  "Max", // 339
  "Swap direction", // 340
  "You receive, estimated", // 341
  "Quoting…", // 342
  "Token to receive", // 343
  "Slippage tolerance", // 344
  "Rate", // 345
  "Minimum received", // 346
  "Price impact", // 347
  "Network fee", // 348
  "Route", // 349
  "{x} via KyberSwap", // 350
  "Platform fee", // 351
  "No route: {e}", // 352
  "Price impact is above 3%. Consider a smaller amount.", // 353
  "Connect a wallet to swap", // 354
  "Confirm in wallet…", // 355
  "Approve exactly {x} {s}", // 356
  "Not enough {s}", // 357
  "Swap {f} for {t}", // 358
  "Enter an amount", // 359
  "View transaction", // 360
  "Your wallet signs and sends every swap itself. IMD PICKS holds no funds and adds no fee; quotes come live from KyberSwap's aggregator over on-chain pools such as the Uniswap v4 IMD/ETH pool.", // 361
  "Moneyline", // 362
  "no request id in the transaction", // 363
  "names no IMD PICKS request", // 364
  "not a direct IMD transfer", // 365
  "not sent by that request's payer", // 366
  "not the checkout amount", // 367
  "sent before the request", // 368
  "a second leg for the same request", // 369
  "The wallet returned no account.", // 370
] as const;
