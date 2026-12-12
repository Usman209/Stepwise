"use client";

import { AI_MODES, TRACK_LEVELS, type AiMode, type Locale, type TrackLevel } from "@/lib/types";
import { useApp } from "./app-provider";
import { Field } from "./ui";

export function TrackMetaFields(p: {
  subject: string;
  setSubject: (v: string) => void;
  level: TrackLevel;
  setLevel: (v: TrackLevel) => void;
  languages: Locale[];
  setLanguages: (v: Locale[]) => void;
  aiMode: AiMode;
  setAiMode: (v: AiMode) => void;
}) {
  const { t } = useApp();
  const toggle = (l: Locale, on: boolean) =>
    p.setLanguages(on ? [...new Set([...p.languages, l])] : p.languages.filter((x) => x !== l));
  return (
    <>
      <div className="grid2">
        <Field label={t("subject")}>
          <input required minLength={2} maxLength={80} value={p.subject} onChange={(e) => p.setSubject(e.target.value)} />
        </Field>
        <Field label={t("level")}>
          <select value={p.level} onChange={(e) => p.setLevel(e.target.value as TrackLevel)}>
            {TRACK_LEVELS.map((l) => (
              <option key={l} value={l}>
                {t(`level_${l}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("default_ai_mode")}>
          <select value={p.aiMode} onChange={(e) => p.setAiMode(e.target.value as AiMode)}>
            {AI_MODES.map((m) => (
              <option key={m} value={m}>
                {t(`ai_${m}`)}
              </option>
            ))}
          </select>
        </Field>
        <fieldset>
          <legend>{t("languages")}</legend>
          {(["en", "ur"] as const).map((l) => (
            <label key={l} className="check">
              <input type="checkbox" checked={p.languages.includes(l)} onChange={(e) => toggle(l, e.target.checked)} />
              {l === "en" ? "English" : "اردو"}
            </label>
          ))}
        </fieldset>
      </div>
    </>
  );
}
