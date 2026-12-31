import { AppError, type AppErrorCode } from "@realmaker/contracts";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { en } from "./en.ts";
import { fr } from "./fr.ts";

export type Language = "fr" | "en";
export type Key = keyof typeof fr;
export type Translate = (key: Key, params?: Record<string, string | number>) => string;

export const dictionaries: Record<Language, Record<Key, string>> = { fr, en };

export function translator(language: Language): Translate {
  const dictionary = dictionaries[language];
  return (key, params) =>
    params ? dictionary[key].replace(/\{(\w+)\}/g, (all, name) => String(params[name] ?? all)) : dictionary[key];
}

export const detectLanguage = (): Language => (navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en");

type I18n = { language: Language; t: Translate };
const Context = createContext<I18n>({ language: "fr", t: translator("fr") });

export function I18nProvider({ language, children }: { language: Language; children: ReactNode }) {
  const value = useMemo(() => ({ language, t: translator(language) }), [language]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useI18n = () => useContext(Context);

export const errorCode = (error: unknown): AppErrorCode => (error instanceof AppError ? error.code : "INTERNAL");

/** Ce qui s'est passé, puis quoi faire. Le message technique de l'erreur n'est jamais montré. */
export const errorText = (t: Translate, code: AppErrorCode) =>
  `${t(`error.${code}.message`)} ${t(`error.${code}.action`)}`;

/** « 1:05,3 » : minutes, secondes, dixièmes. */
export function formatTime(t: Translate, timeUs: number): string {
  const tenths = Math.floor(Math.max(0, timeUs) / 100_000);
  const seconds = Math.floor(tenths / 10);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}${t("time.decimal")}${tenths % 10}`;
}
