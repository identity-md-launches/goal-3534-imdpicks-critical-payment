import { useSyncExternalStore } from "react";
import { FR_FLOW } from "./i18n-flow";
import { DICTS, FR_NEW } from "./i18n-langs";
import { FR_PAY, PAY_DICTS } from "./i18n-pay";
import { FR_UI, SAME, UI_DICTS } from "./i18n-ui";

/**
 * Eleven languages. Strings are written in English in the source and looked up by that text, so a missing entry
 * falls back (Nigerian Pidgin → English, others → English) instead of showing a key. Every language has an entry for every
 * interface string: i18n-langs.ts (core), i18n-pay.ts (checkout, wallet, tutorial) and i18n-ui/ (everything else);
 * scripts/i18n-check.mjs fails the moment a t()/tr() string lacks one. `{n}` placeholders are filled from the second argument.
 */
export const LANGS = [
  { id: "en", label: "English", short: "EN" }, { id: "fr", label: "Français", short: "FR" }, { id: "es", label: "Español", short: "ES" },
  { id: "ru", label: "Русский", short: "RU" }, { id: "ja", label: "日本語", short: "JA" }, { id: "zh", label: "中文", short: "ZH" },
  { id: "pt", label: "Português", short: "PT" }, { id: "it", label: "Italiano", short: "IT" }, { id: "th", label: "ไทย", short: "TH" },
  { id: "en-NG", label: "English (Nigeria)", short: "EN-NG" }, { id: "pcm", label: "Naijá (Pidgin)", short: "PCM" },
] as const;
export type Lang = (typeof LANGS)[number]["id"];
/** Intl locale per language, used for dates and numbers. */
export const LOCALES: Record<Lang, string> = { en: "en-US", fr: "fr-FR", es: "es-ES", ru: "ru-RU", ja: "ja-JP", zh: "zh-CN", pt: "pt-BR", it: "it-IT", th: "th-TH", "en-NG": "en-NG", pcm: "en-NG" };
const KEY = "imd-picks:lang";
const isLang = (v: unknown): v is Lang => LANGS.some((l) => l.id === v);
/**
 * The stored language (an explicit choice in the selector, kept in localStorage), else English. The brief requires
 * English for every new visitor, so the browser's language is deliberately not used; `nav` is accepted and ignored.
 */
export const detect = (stored: string | null, _nav?: string): Lang => (isLang(stored) ? stored : "en");
const initial = (): Lang => {
  let v: string | null = null;
  try { v = localStorage.getItem(KEY); } catch { /* storage blocked */ }
  return detect(v, typeof navigator !== "undefined" ? navigator.language : "");
};
let lang: Lang = initial();
const subs = new Set<() => void>();
export const setLang = (l: Lang) => {
  lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* storage blocked */ }
  document.documentElement.lang = l;
  subs.forEach((f) => f());
};
export const getLang = () => lang;
if (typeof document !== "undefined") document.documentElement.lang = lang;

const FR: Record<string, string> = {
  // navigation and chrome
  "Home": "Accueil", "Sports": "Sports", "My Picks": "Mes choix", "My Research": "Mes analyses", "Track Record": "Historique", "Swap": "Échange", "How It Works": "Fonctionnement",
  "Skip to content": "Aller au contenu", "Picks": "Choix", "Language": "Langue",
  "Research, not betting advice. No profit is guaranteed. 18+ or the legal age where you live. Help: 1-800-GAMBLER.": "Recherche, pas un conseil de pari. Aucun gain garanti. 18 ans et plus, ou l'âge légal chez vous. Aide : 1-800-GAMBLER.",
  "1 IMD per analysis plus Ethereum gas, paid in the IMD token {token} on Ethereum Mainnet. Every payment is public on Etherscan.": "1 IMD par analyse plus le gaz Ethereum, payé avec le jeton IMD {token} sur Ethereum Mainnet. Chaque paiement est public sur Etherscan.",
  "Payment terms and disclosures": "Conditions et divulgations de paiement",
  // home
  "Beyond the Odds.": "Au-delà des cotes.",
  "You select the games. The Swarm does the thinking.": "Vous choisissez les matchs. Le Swarm réfléchit.",
  "Pick 1 to 14 events. For 1 IMD, AI agents form their own probabilities and test them against the bookmaker's.": "Choisissez 1 à 14 événements. Pour 1 IMD, des agents IA établissent leurs propres probabilités et les confrontent à celles du bookmaker.",
  "Select events": "Choisir des événements", "Research {n} for 1 IMD": "Analyser {n} pour 1 IMD",
  "Upcoming events": "Événements à venir", "All {n} events": "Les {n} événements", "Browse sports": "Parcourir les sports",
  "Percentages beside each name are the bookmaker's no-vig probabilities from the ESPN line, not the Swarm's.": "Les pourcentages à côté des noms sont les probabilités sans marge du bookmaker (ligne ESPN), pas celles du Swarm.",
  "Seven sports, one analysis": "Sept sports, une analyse",
  "You select": "Vous choisissez", "Up to 14 events across UFC, NHL, NFL, NBA, MLB, tennis and football.": "Jusqu'à 14 événements en UFC, NHL, NFL, NBA, MLB, tennis et football.",
  "The Swarm researches": "Le Swarm analyse", "Specialists, a model, both sides argued and a critic. No pick when there is no edge.": "Des spécialistes, un modèle, les deux camps défendus et un critique. Aucun choix sans avantage.",
  "Results stay public": "Les résultats restent publics", "Timestamped on Ethereum before kick-off and settled from ESPN finals, wins and losses alike.": "Horodaté sur Ethereum avant le début et réglé à partir des résultats ESPN, victoires comme défaites.",
  "Recent research": "Analyses récentes", "Open": "Ouvrir", "Reading Ethereum…": "Lecture d'Ethereum…",
  "No paid analyses yet. Yours could be the first.": "Aucune analyse payée pour l'instant. La vôtre pourrait être la première.",
  "Analyses paid on Ethereum": "Analyses payées sur Ethereum", "Reports delivered": "Rapports livrés", "Delivered": "Livré", "Ended": "Terminé", "Researching": "En cours d'analyse",
  "Verified performance": "Performance vérifiée", "No verified results yet": "Aucun résultat vérifié pour l'instant",
  // sports
  "Date": "Date", "Any day": "Tous les jours", "Today": "Aujourd'hui", "Tomorrow": "Demain", "Next 7 days": "7 prochains jours", "Later": "Plus tard",
  "League": "Ligue", "All leagues": "Toutes les ligues", "All": "Tous", "Favorites": "Favoris",
  "Search teams, fighters, players": "Rechercher équipes, combattants, joueurs", "Search teams, fighters or players": "Rechercher équipes, combattants ou joueurs",
  "Tap an event to add it. Select 1 to {n} events from any sports.": "Touchez un événement pour l'ajouter. Choisissez 1 à {n} événements de tous les sports.",
  "Research closes 3 hours before the start, so the Swarm has time to work. Events inside that window are greyed out.": "L'analyse ferme 3 heures avant le début pour laisser le temps au Swarm. Les événements dans ce délai sont grisés.",
  "Add": "Ajouter", "Added": "Ajouté", "Compare": "Comparer", "Hide": "Masquer", "Starts too soon to research": "Commence trop tôt pour être analysé", "No bookmaker line yet": "Pas encore de cote",
  "Added {x}.": "{x} ajouté.", "Removed {x}.": "{x} retiré.", "You can select at most {n} events. Remove one to add this.": "Vous pouvez choisir au plus {n} événements. Retirez-en un pour ajouter celui-ci.",
  "This event starts in under 3 hours, too soon for the Swarm to research it.": "Cet événement commence dans moins de 3 heures, trop tôt pour que le Swarm l'analyse.",
  "Bookmaker no-vig": "Bookmaker sans marge", "Record": "Bilan", "Venue": "Lieu", "Spread": "Écart", "Total": "Total", "Local time": "Heure locale", "Research closes": "Fin des analyses",
  "Favorite team": "Équipe favorite", "Add {x} to favorites": "Ajouter {x} aux favoris", "Remove {x} from favorites": "Retirer {x} des favoris",
  "No favorites yet. Tap the star beside a team or athlete in a matchup.": "Pas encore de favoris. Touchez l'étoile à côté d'une équipe ou d'un athlète.",
  // slip
  "Your selection": "Votre sélection", "{n} of {m}": "{n} sur {m}", "One analysis": "Une analyse", "plus Ethereum gas": "plus le gaz Ethereum",
  "Add 1 to {n} upcoming events from any sports. The Swarm chooses the markets and may recommend no pick.": "Ajoutez 1 à {n} événements à venir. Le Swarm choisit les marchés et peut ne recommander aucun choix.",
  "Research {n} events for 1 IMD": "Analyser {n} événements pour 1 IMD", "Research 1 event for 1 IMD": "Analyser 1 événement pour 1 IMD", "Add an event to continue": "Ajoutez un événement pour continuer",
  "Starts too soon, will be left out": "Commence trop tôt, sera exclu", "Name this selection": "Nommer cette sélection", "Save": "Enregistrer", "Saved to My Research.": "Enregistré dans Mes analyses.",
  "Saved automatically in this browser.": "Enregistré automatiquement dans ce navigateur.", "Remove {x}": "Retirer {x}", "Clear all": "Tout effacer",
  "Follow-up question for the Swarm (optional)": "Question complémentaire pour le Swarm (facultatif)",
  "Included in the next analysis of this selection. It is part of the same 1 IMD analysis; asking about a selection already researched starts a new analysis at 1 IMD.": "Incluse dans la prochaine analyse de cette sélection. Elle fait partie de la même analyse à 1 IMD ; une question sur une sélection déjà analysée lance une nouvelle analyse à 1 IMD.",
  "{n} selected · review": "{n} choisis · voir", "{n} selected · save": "{n} choisis · enregistrer", "Research for 1 IMD": "Analyser pour 1 IMD",
  "No events selected yet.": "Aucun événement choisi.", "Remove": "Retirer", "Draw": "Nul", "Bookmaker margin": "Marge du bookmaker", "no line": "pas de cote",
  // dashboard
  "Connect MetaMask or Rabby to see balances, research and transactions. Saved selections below work without a wallet.": "Connectez MetaMask ou Rabby pour voir soldes, analyses et transactions. Les sélections enregistrées fonctionnent sans portefeuille.",
  "Connect wallet": "Connecter le portefeuille", "Saved selections": "Sélections enregistrées", "Load": "Charger", "Delete": "Supprimer",
  "Research": "Analyses", "Transactions": "Transactions", "Notifications": "Notifications", "Total IMD spent here, confirmed": "IMD dépensés ici, confirmés",
  "Notify me when a report is ready": "Me prévenir quand un rapport est prêt", "Notifications are on for this browser.": "Les notifications sont activées pour ce navigateur.",
  "Notifications are blocked in this browser's settings.": "Les notifications sont bloquées dans les réglages du navigateur.",
  "Recovered from Ethereum": "Récupéré depuis Ethereum", "All public analyses": "Toutes les analyses publiques",
  // how
  "Interactive tutorial": "Tutoriel interactif", "Play responsibly": "Jouez de façon responsable", "What the Swarm does": "Ce que fait le Swarm", "Not available": "Non disponible",
  "Get a wallet": "Obtenir un portefeuille", "Connect it": "Le connecter", "Switch to Ethereum": "Passer sur Ethereum", "Add some ETH": "Ajouter de l'ETH", "Get 1 IMD": "Obtenir 1 IMD", "Request research": "Demander l'analyse",
  "Next up": "À suivre", "Closed": "Fermé", "Done": "Fait", "To do": "À faire", "Next step": "Étape suivante",
};

const dictsFor = (l: Lang): Record<string, string>[] =>
  l === "fr" ? [FR, FR_FLOW, FR_NEW, FR_PAY, FR_UI, SAME] : [DICTS[l], PAY_DICTS[l], UI_DICTS[l]].filter(Boolean);
/** True when `l` has its own entry for the English source string `s` (English and en-NG use the source text). */
export const hasEntry = (l: Lang, s: string) => l === "en" || l === "en-NG" || dictsFor(l).some((d) => s in d);

export function tr(s: string, v?: Record<string, string | number>) {
  let out = lang === "en" || lang === "en-NG" ? s : lang === "fr" ? FR[s] ?? FR_FLOW[s] ?? FR_NEW[s] ?? FR_PAY[s] ?? FR_UI[s] ?? SAME[s] ?? s : DICTS[lang]?.[s] ?? PAY_DICTS[lang]?.[s] ?? UI_DICTS[lang]?.[s] ?? s;
  if (v) for (const k in v) out = out.split(`{${k}}`).join(String(v[k]));
  return out;
}
/** Re-renders the caller when the language changes. */
export function useT() {
  // The third argument is the server snapshot, so components also render in server-side render tests.
  useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => lang, () => lang);
  return tr;
}
export const useLang = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => lang, () => lang);
