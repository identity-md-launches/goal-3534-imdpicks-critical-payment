const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
export const NATIVE_RESEARCH_OPEN = env?.VITE_PAID_RESEARCH_OPEN === "true";
