// Record the view's translation boundary while preserving the real catalogue and React hook.
import { useT as useCatalogueT } from "../../../src/i18n";

export const translationCalls: string[] = [];
export const translations = new Map<string, string>();
export function useT(): ReturnType<typeof useCatalogueT> {
  const t = useCatalogueT();
  return (key, values) => {
    translationCalls.push(key);
    return translations.get(key) ?? t(key, values);
  };
}
