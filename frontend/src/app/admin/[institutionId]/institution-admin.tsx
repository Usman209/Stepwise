"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/app-provider";
import { Badge, ErrorBox, Field, Loading, useAction, useLoad } from "@/components/ui";
import { api, qs } from "@/lib/api";
import { INSTITUTION_ROLES, type InstitutionRole, type Invitation, type Member, type Page } from "@/lib/types";

export function InstitutionAdmin({ institutionId }: { institutionId: string }) {
  const { t } = useApp();
  const base = `/institutions/${encodeURIComponent(institutionId)}`;
  const { data: inst, error } = useLoad(
    (signal) => api<{ id: string; name: string; slug: string }>(base, { signal }),
    [base],
  );
  if (error) return <ErrorBox error={error} />;
  if (!inst) return <Loading />;
  return (
    <section>
      <Link href="/admin">← {t("institutions")}</Link>
      <h1>{inst.name}</h1>
      <Members base={base} />
      <Invitations base={base} />
    </section>
  );
}

/** The API lists one row per (user, role); the UI shows one row per user. */
function groupMembers(rows: Member[]) {
  const byUser = new Map<string, { user: Member["user"]; roles: InstitutionRole[] }>();
  for (const m of rows) {
    const e = byUser.get(m.user.id) ?? { user: m.user, roles: [] };
    e.roles.push(m.role);
    byUser.set(m.user.id, e);
  }
  return [...byUser.values()];
}

function Members({ base }: { base: string }) {
  const { t, me } = useApp();
  const [role, setRole] = useState<InstitutionRole | "">("");
  const [rows, setRows] = useState<Member[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const { error, reload } = useLoad(
    async (signal) => {
      const page = await api<Page<Member>>(`${base}/members${qs({ role, limit: 100 })}`, { signal });
      setRows(page.items);
      setCursor(page.nextCursor);
      return page;
    },
    [base, role],
  );
  const more = useAction();

  return (
    <>
      <h2>{t("members")}</h2>
      <Field label={t("role")}>
        <select value={role} onChange={(e) => setRole(e.target.value as InstitutionRole | "")}>
          <option value="">—</option>
          {INSTITUTION_ROLES.map((r) => (
            <option key={r} value={r}>
              {t(`role_${r}`)}
            </option>
          ))}
        </select>
      </Field>
      <ErrorBox error={error ?? more.error} />
      <div className="card table-wrap">
        <table>
          <tbody>
            {groupMembers(rows).map((m) => (
              <MemberRow
                key={m.user.id}
                base={base}
                member={m}
                isSelf={m.user.id === me?.id}
                filtered={role !== ""}
                onChanged={reload}
              />
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="muted">{t("none")}</p>}
      </div>
      {cursor && (
        <button
          className="secondary"
          disabled={more.busy}
          onClick={() =>
            void more.run(async () => {
              const page = await api<Page<Member>>(`${base}/members${qs({ role, limit: 100, cursor })}`);
              setRows((r) => [...r, ...page.items]);
              setCursor(page.nextCursor);
            })
          }
        >
          {t("more")}
        </button>
      )}
    </>
  );
}

function MemberRow({
  base,
  member,
  isSelf,
  filtered,
  onChanged,
}: {
  base: string;
  member: { user: Member["user"]; roles: InstitutionRole[] };
  isSelf: boolean;
  filtered: boolean;
  onChanged: () => void;
}) {
  const { t } = useApp();
  const action = useAction();
  const [editing, setEditing] = useState(false);
  const [roles, setRoles] = useState(member.roles);
  const path = `${base}/members/${member.user.id}`;

  return (
    <tr>
      <td>
        <strong>{member.user.displayName}</strong>
        {member.user.email && <div className="muted">{member.user.email}</div>}
        <ErrorBox error={action.error} />
      </td>
      <td>
        {editing ? (
          INSTITUTION_ROLES.map((r) => (
            <label key={r} className="check">
              <input
                type="checkbox"
                checked={roles.includes(r)}
                onChange={(e) => setRoles(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))}
              />
              {t(`role_${r}`)}
            </label>
          ))
        ) : (
          <div className="row">
            {member.roles.map((r) => (
              <Badge key={r}>{t(`role_${r}`)}</Badge>
            ))}
          </div>
        )}
      </td>
      <td>
        {/* With a role filter we only see some of the user's roles, so editing would drop the rest. */}
        {!filtered && (
          <div className="row">
            {editing ? (
              <>
                <button
                  className="small"
                  disabled={action.busy || roles.length === 0}
                  onClick={() =>
                    void action.run(async () => {
                      await api(path, { method: "PATCH", body: { roles } });
                      setEditing(false);
                      onChanged();
                    })
                  }
                >
                  {t("save")}
                </button>
                <button className="secondary small" onClick={() => setEditing(false)}>
                  {t("cancel")}
                </button>
              </>
            ) : (
              <>
                <button
                  className="secondary small"
                  onClick={() => {
                    setRoles(member.roles);
                    setEditing(true);
                  }}
                >
                  {t("edit")}
                </button>
                {!isSelf && (
                  <button
                    className="danger small"
                    disabled={action.busy}
                    onClick={() =>
                      confirm(t("confirm_delete")) &&
                      void action.run(async () => {
                        await api(path, { method: "DELETE" });
                        onChanged();
                      })
                    }
                  >
                    {t("remove")}
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}

function Invitations({ base }: { base: string }) {
  const { t } = useApp();
  const { data, error, reload } = useLoad(
    (signal) => api<Page<Invitation>>(`${base}/invitations${qs({ limit: 50 })}`, { signal }),
    [base],
  );
  const action = useAction();
  const [role, setRole] = useState<InstitutionRole>("learner");
  const [email, setEmail] = useState("");
  const [maxUses, setMaxUses] = useState(30);
  const [days, setDays] = useState(7);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  return (
    <>
      <h2>{t("invitations")}</h2>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          setCreated(null);
          setCopied(false);
          void action.run(async () => {
            const inv = await api<{ url: string }>(`${base}/invitations`, {
              method: "POST",
              body: {
                role,
                ...(email.trim() ? { email: email.trim() } : { maxUses }),
                expiresInDays: days,
              },
            });
            setCreated(inv.url);
            setEmail("");
            reload();
          });
        }}
      >
        <ErrorBox error={action.error} />
        <div className="grid2">
          <Field label={t("role")}>
            <select value={role} onChange={(e) => setRole(e.target.value as InstitutionRole)}>
              {INSTITUTION_ROLES.map((r) => (
                <option key={r} value={r}>
                  {t(`role_${r}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("email_optional")}>
            <input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label={t("max_uses")}>
            <input
              type="number"
              min={1}
              max={500}
              disabled={!!email.trim()}
              value={maxUses}
              onChange={(e) => setMaxUses(Number(e.target.value))}
            />
          </Field>
          <Field label={t("expires_days")}>
            <input type="number" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} />
          </Field>
        </div>
        <button disabled={action.busy}>{t("invite")}</button>
        {created && (
          <div className="alert ok">
            <p style={{ marginTop: 0 }}>{t("invite_link")}</p>
            <code dir="ltr">{created}</code>{" "}
            <button
              type="button"
              className="small"
              onClick={() =>
                void navigator.clipboard.writeText(created).then(() => setCopied(true), () => undefined)
              }
            >
              {copied ? t("copied") : t("copy")}
            </button>
          </div>
        )}
      </form>
      <ErrorBox error={error} />
      {data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t("role")}</th>
                <th>{t("email")}</th>
                <th>{t("uses")}</th>
                <th>{t("expires")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((inv) => (
                <InvitationRow key={inv.id} base={base} inv={inv} onChanged={reload} />
              ))}
            </tbody>
          </table>
          {data.items.length === 0 && <p className="muted">{t("none")}</p>}
        </div>
      )}
    </>
  );
}

function InvitationRow({ base, inv, onChanged }: { base: string; inv: Invitation; onChanged: () => void }) {
  const { t } = useApp();
  const action = useAction();
  const expired = new Date(inv.expiresAt) < new Date();
  return (
    <tr>
      <td>{t(`role_${inv.role}`)}</td>
      <td dir="ltr">{inv.email ?? "—"}</td>
      <td>
        {inv.uses}/{inv.maxUses}
      </td>
      <td>{new Date(inv.expiresAt).toLocaleDateString()}</td>
      <td>
        {inv.revokedAt ? (
          <Badge>{t("revoked")}</Badge>
        ) : expired ? (
          <Badge>{t("expires")}</Badge>
        ) : (
          <button
            className="danger small"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await api(`${base}/invitations/${inv.id}`, { method: "DELETE" });
                onChanged();
              })
            }
          >
            {t("revoke")}
          </button>
        )}
        <ErrorBox error={action.error} />
      </td>
    </tr>
  );
}
