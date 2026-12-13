"use client";

import { createContext, useContext, useId } from "react";
import { useApp } from "@/components/app-provider";
import type { MessageKey } from "@/lib/i18n";
import { asArray, getIn, pathKey, type Draft, type Path } from "./model";

/*
 * Form controls bound to a path in the draft. Each one shows the schema's messages for its own
 * path, so a problem appears next to the field that causes it.
 */

interface EditorCtx {
  draft: Draft;
  set: (path: Path, value: unknown) => void;
  issues: Map<string, string[]>;
  disabled: boolean;
}

export const Ctx = createContext<EditorCtx | null>(null);

export function useEditor() {
  const v = useContext(Ctx);
  if (!v) throw new Error("step editor control outside <Ctx.Provider>");
  return v;
}

export function useField<T>(path: Path): [T | undefined, (v: T | undefined) => void] {
  const { draft, set } = useEditor();
  return [getIn(draft, path) as T | undefined, (v) => set(path, v)];
}

/** Problems reported exactly at `path` (or, with `deep`, anywhere below it). */
export function Issues({ path, deep }: { path: Path; deep?: boolean }) {
  const { issues } = useEditor();
  const k = pathKey(path);
  const msgs = [...issues.entries()]
    .filter(([p]) => p === k || (deep && p.startsWith(k + ".")))
    .flatMap(([, m]) => m);
  if (!msgs.length) return null;
  return (
    <ul className="field-issues">
      {msgs.map((m, i) => (
        <li key={i}>{m}</li>
      ))}
    </ul>
  );
}

function Labelled({
  id,
  label,
  hint,
  path,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  path: Path;
  children: React.ReactNode;
}) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint && <span className="hint">{hint}</span>}
      <Issues path={path} />
    </div>
  );
}

export function TextField({
  path,
  label,
  hint,
  max,
  placeholder,
  optional = true,
}: {
  path: Path;
  label: string;
  hint?: string;
  max: number;
  placeholder?: string;
  optional?: boolean;
}) {
  const id = useId();
  const { disabled } = useEditor();
  const [v, setV] = useField<string>(path);
  return (
    <Labelled id={id} label={label} hint={hint} path={path}>
      <input
        id={id}
        value={v ?? ""}
        maxLength={max}
        placeholder={placeholder}
        disabled={disabled}
        dir="ltr"
        onChange={(e) => setV(e.target.value === "" && optional ? undefined : e.target.value)}
      />
    </Labelled>
  );
}

/** English (required) + Urdu (optional) text. An empty Urdu value is removed, not stored. */
export function LocalizedField({
  path,
  label,
  max,
  multiline,
  optional,
  hint,
}: {
  path: Path;
  label: string;
  max: number;
  multiline?: boolean;
  /** The whole field may be left empty (it is removed from the draft). */
  optional?: boolean;
  hint?: string;
}) {
  const { t } = useApp();
  const { disabled } = useEditor();
  const idEn = useId();
  const idUr = useId();
  const [v, setV] = useField<{ en?: string; ur?: string }>(path);
  const en = v?.en ?? "";
  const ur = v?.ur ?? "";
  const write = (nextEn: string, nextUr: string) => {
    if (optional && !nextEn && !nextUr) return setV(undefined);
    setV(nextUr ? { en: nextEn, ur: nextUr } : { en: nextEn });
  };
  const Tag = multiline ? "textarea" : "input";
  return (
    <div className="field ltext-field">
      <label className="label" htmlFor={idEn}>
        {label}
      </label>
      <Tag
        id={idEn}
        value={en}
        maxLength={max}
        rows={multiline ? 4 : undefined}
        disabled={disabled}
        onChange={(e) => write(e.target.value, ur)}
      />
      <label className="label sub" htmlFor={idUr}>
        {t("in_urdu_optional")}
      </label>
      <Tag
        id={idUr}
        dir="rtl"
        lang="ur"
        value={ur}
        maxLength={max}
        rows={multiline ? 3 : undefined}
        disabled={disabled}
        onChange={(e) => write(en, e.target.value)}
      />
      {hint && <span className="hint">{hint}</span>}
      <Issues path={path} deep />
    </div>
  );
}

export function NumberField({
  path,
  label,
  hint,
  min,
  max,
  step,
  scale = 1,
}: {
  path: Path;
  label: string;
  hint?: string;
  min: number;
  max: number;
  step?: number;
  /** Documents that the field may be left empty (empty always removes the value). */
  optional?: boolean;
  /** Shown value = stored value / scale (e.g. MB for bytes, % for fractions). */
  scale?: number;
}) {
  const id = useId();
  const { disabled } = useEditor();
  const [v, setV] = useField<number>(path);
  const shown = typeof v === "number" ? +(v / scale).toFixed(4) : "";
  return (
    <Labelled id={id} label={label} hint={hint} path={path}>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step ?? 1}
        value={shown}
        disabled={disabled}
        onChange={(e) => {
          // Empty means "not set": optional fields disappear, required ones get flagged by the schema.
          if (e.target.value === "") return setV(undefined);
          const n = Number(e.target.value);
          if (Number.isFinite(n)) setV(Math.round(n * scale * 1e6) / 1e6);
        }}
      />
    </Labelled>
  );
}

export function SelectField<V extends string>({
  path,
  label,
  hint,
  options,
  onPick,
  empty,
  numeric,
}: {
  path: Path;
  label: string;
  hint?: string;
  options: readonly { value: V; label: string; disabled?: boolean }[];
  /** Store the chosen value as a number (option values are its decimal text). */
  numeric?: boolean;
  /** Replaces the default write (e.g. to reset dependent fields). */
  onPick?: (v: V | undefined) => void;
  /** Label for "nothing chosen" (the field is removed). */
  empty?: string;
}) {
  const id = useId();
  const { disabled } = useEditor();
  const [v, setV] = useField<V | number>(path);
  return (
    <Labelled id={id} label={label} hint={hint} path={path}>
      <select
        id={id}
        value={v === undefined ? "" : String(v)}
        disabled={disabled}
        onChange={(e) => {
          const next = (e.target.value || undefined) as V | undefined;
          if (onPick) onPick(next);
          else setV(numeric && next !== undefined ? Number(next) : next);
        }}
      >
        {(empty !== undefined || v === undefined) && <option value="">{empty ?? "—"}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </Labelled>
  );
}

export function CheckboxField({ path, label, hint }: { path: Path; label: string; hint?: string }) {
  const id = useId();
  const { disabled } = useEditor();
  const [v, setV] = useField<boolean>(path);
  return (
    <div className="field checkbox">
      <label htmlFor={id}>
        <input id={id} type="checkbox" checked={!!v} disabled={disabled} onChange={(e) => setV(e.target.checked)} />{" "}
        {label}
      </label>
      {hint && <span className="hint">{hint}</span>}
      <Issues path={path} />
    </div>
  );
}

/** Several checkboxes writing one array of values. */
export function MultiCheckField<V extends string>({
  path,
  label,
  options,
  optional,
}: {
  path: Path;
  label: string;
  options: readonly { value: V; label: string }[];
  /** Remove the field when nothing is ticked. */
  optional?: boolean;
}) {
  const { disabled } = useEditor();
  const [v, setV] = useField<V[]>(path);
  const chosen = asArray<V>(v);
  return (
    <fieldset className="field">
      <legend className="label">{label}</legend>
      <div className="row">
        {options.map((o) => (
          <label key={o.value}>
            <input
              type="checkbox"
              disabled={disabled}
              checked={chosen.includes(o.value)}
              onChange={(e) => {
                // Keep the options' order so the stored value does not depend on click order.
                const next = options
                  .map((x) => x.value)
                  .filter((x) => (x === o.value ? e.target.checked : chosen.includes(x)));
                setV(optional && !next.length ? undefined : next);
              }}
            />{" "}
            {o.label}
          </label>
        ))}
      </div>
      <Issues path={path} deep />
    </fieldset>
  );
}

/** A list of items with add, remove and move. `render` draws one item at its path. */
export function ListField({
  path,
  label,
  max,
  addLabel,
  make,
  render,
  min = 0,
  hint,
}: {
  path: Path;
  label: string;
  max: number;
  min?: number;
  addLabel: string;
  make: (items: Draft[]) => unknown;
  render: (itemPath: Path, index: number) => React.ReactNode;
  hint?: string;
}) {
  const { t } = useApp();
  const { disabled } = useEditor();
  const [v, setV] = useField<unknown[]>(path);
  const items = asArray(v);
  const move = (i: number, d: -1 | 1) => {
    const next = [...items];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setV(next);
  };
  return (
    <fieldset className="field list-field">
      <legend className="label">{label}</legend>
      {hint && <span className="hint">{hint}</span>}
      <Issues path={path} />
      <ol>
        {items.map((_, i) => (
          <li key={i} className="list-item">
            <div className="list-item-tools row">
              <span className="muted">{i + 1}</span>
              <span className="spacer" />
              <button type="button" className="secondary small" disabled={disabled || i === 0} aria-label={t("move_up")} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button
                type="button"
                className="secondary small"
                disabled={disabled || i === items.length - 1}
                aria-label={t("move_down")}
                onClick={() => move(i, 1)}
              >
                ↓
              </button>
              <button
                type="button"
                className="danger small"
                disabled={disabled || items.length <= min}
                onClick={() => setV(items.filter((__, j) => j !== i))}
              >
                {t("remove")}
              </button>
            </div>
            {render([...path, i], i)}
          </li>
        ))}
      </ol>
      {items.length < max && (
        <button type="button" className="secondary small" disabled={disabled} onClick={() => setV([...items, make(items as Draft[])])}>
          + {addLabel}
        </button>
      )}
    </fieldset>
  );
}

/** A list of short plain strings (terms, markers). Empty entries are flagged by the schema. */
export function StringListField({
  path,
  label,
  max,
  maxLength,
  hint,
  optional,
}: {
  path: Path;
  label: string;
  max: number;
  maxLength: number;
  hint?: string;
  /** Remove the field when the list is empty. */
  optional?: boolean;
}) {
  const { t } = useApp();
  const { disabled } = useEditor();
  const [v, setV] = useField<string[]>(path);
  const items = asArray<string>(v);
  const write = (next: string[]) => setV(optional && !next.length ? undefined : next);
  return (
    <fieldset className="field list-field">
      <legend className="label">{label}</legend>
      {hint && <span className="hint">{hint}</span>}
      {items.map((s, i) => (
        <div key={i} className="row">
          <input
            aria-label={`${label} ${i + 1}`}
            value={s}
            maxLength={maxLength}
            disabled={disabled}
            dir="ltr"
            onChange={(e) => write(items.map((x, j) => (j === i ? e.target.value : x)))}
          />
          <button type="button" className="danger small" disabled={disabled} onClick={() => write(items.filter((_, j) => j !== i))}>
            {t("remove")}
          </button>
          <Issues path={[...path, i]} />
        </div>
      ))}
      {items.length < max && (
        <button type="button" className="secondary small" disabled={disabled} onClick={() => write([...items, ""])}>
          + {t("add")}
        </button>
      )}
      <Issues path={path} />
    </fieldset>
  );
}

/** Translates an enum value with a key prefix, e.g. ("handin_", "link") → t("handin_link"). */
export function useEnumLabel() {
  const { t } = useApp();
  return (prefix: string, value: string) => t(`${prefix}${value}` as MessageKey);
}
