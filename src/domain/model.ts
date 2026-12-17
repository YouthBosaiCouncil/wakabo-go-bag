import { z } from "zod";
import { MAX_SELECTION } from "./participation";
export { MAX_SELECTION, CODE_LENGTH, formatCode, normalizeCode, validCode } from "./participation";

// The browser's strict CSP forbids Function(), including Zod's JIT probe.
z.config({ jitless: true });

export const MAX_ITEMS = 100;
export const MAX_BODY_BYTES = 65_536;

// IDs are used both as Firestore path components and keys in count maps.
export const idSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,100}$/)
  .refine(
    (value) =>
      !/^__.*__$/.test(value) && value !== "prototype" && !Object.hasOwn(Object.prototype, value),
  );
const safeText = (value: string) => !/[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(value);
// A button or heading must contain a visible base character. Preserve
// combining marks, variation selectors and joiners within ordinary names.
const hasLabel = (value: string) =>
  /[^\s\p{Cf}\p{Mark}\p{Default_Ignorable_Code_Point}\u2800]/u.test(value);
const label = (max: number) => z.string().trim().min(1).max(max).refine(safeText).refine(hasLabel);
export const itemSchema = z
  .object({
    id: idSchema,
    name: label(100),
    category: z
      .string()
      .trim()
      .max(60)
      .refine(safeText)
      .refine((value) => value === "" || hasLabel(value))
      .default("その他"),
    icon: z.string().max(40).refine(safeText).default("package"),
    description: z
      .string()
      .max(500)
      .refine((s) => safeText(s.replace(/[\t\r\n]/g, "")))
      .default(""),
  })
  .strict();
export const catalogInputSchema = z
  .object({
    name: label(100),
    items: z.array(itemSchema).min(1).max(MAX_ITEMS),
    version: z.number().int().positive().optional(),
  })
  .strict()
  .refine(
    (v) => new Set(v.items.map((i) => i.id)).size === v.items.length,
    "品目IDが重複しています。",
  );
export const sessionInputSchema = z
  .object({
    name: label(100),
    kind: z.enum(["public", "workshop", "lesson"]),
    itemListId: idSchema,
    catalogVersion: z.number().int().positive().optional(),
    teamCount: z.number().int().min(1).max(50).default(1),
  })
  .strict();
export const ballotSchema = z
  .object({
    requestId: z.uuid(),
    generation: z.number().int().positive(),
    teamId: idSchema.nullable(),
    selectedItemIds: z
      .array(idSchema)
      .min(1)
      .max(MAX_SELECTION)
      .refine((ids) => new Set(ids).size === ids.length),
  })
  .strict();

export type CatalogItem = z.infer<typeof itemSchema>;
export type CatalogInput = z.infer<typeof catalogInputSchema>;
export type Catalog = CatalogInput & {
  id: string;
  version: number;
  createdAt: string;
};
export type CatalogSummary = Omit<Catalog, "items"> & {
  itemCount: number;
  deleting: boolean;
};
export type Page<T> = { entries: T[]; nextCursor: string | null };
export type SessionInput = z.infer<typeof sessionInputSchema>;
export type BallotInput = z.infer<typeof ballotSchema>;
export type SessionKind = SessionInput["kind"];
export type SessionStatus = "open" | "closed" | "deleting";
export interface SessionRecord {
  id: string;
  name: string;
  kind: SessionKind;
  status: SessionStatus;
  generation: number;
  itemListId: string;
  catalog: Catalog;
  teamCount: number;
  createdAt: string;
  accessCode?: string;
  legacySource?: string;
  importedFrom?: string;
}
export interface TeamRecord {
  id: string;
  teamNumber: number;
  accessCode: string;
}
export type SessionSummary = Pick<
  SessionRecord,
  "id" | "name" | "kind" | "status" | "teamCount" | "createdAt" | "generation"
> & {
  catalog: Pick<Catalog, "name" | "version">;
  archived: boolean;
};
export type SessionPage = {
  sessions: SessionSummary[];
  activeSessionId: string | null;
  nextCursor: string | null;
};
export interface Invitation {
  teamNumber: number | null;
  accessCode: string;
}
export interface Participation {
  session: Pick<SessionRecord, "id" | "name" | "kind" | "status" | "generation" | "catalog">;
  team?: Pick<TeamRecord, "id" | "teamNumber">;
}
export interface Aggregate {
  submittedCount: number;
  counts: Record<string, number>;
  updatedAt: string;
}
export interface ResultView {
  session: Participation["session"];
  aggregate: Aggregate;
}
export interface Actor {
  uid: string;
  admin: boolean;
}

export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfter?: number,
  ) {
    super(message);
  }
}

export function requireAdmin(actor: Actor) {
  if (!actor.admin) throw new AppError(403, "管理者権限が必要です。");
}

export function validateSelection(items: CatalogItem[], selected: string[]) {
  const valid = new Set(items.map((i) => i.id));
  if (
    !selected.length ||
    selected.length > MAX_SELECTION ||
    new Set(selected).size !== selected.length ||
    selected.some((id) => !valid.has(id))
  ) {
    throw new AppError(400, "教材に含まれる品目を1〜10個、重複せず選んでください。");
  }
}

export function restoreBallot(raw: string, info: Participation): BallotInput {
  const ballot = ballotSchema.parse(JSON.parse(raw));
  if (ballot.generation !== info.session.generation || ballot.teamId !== (info.team?.id ?? null))
    throw new Error("Unrelated ballot");
  validateSelection(info.session.catalog.items, ballot.selectedItemIds);
  return ballot;
}

export function emptyAggregate(): Aggregate {
  return { submittedCount: 0, counts: {}, updatedAt: new Date().toISOString() };
}

export function ballotChanges(before: string[] | null, after: string[]) {
  const changes = new Map<string, number>();
  for (const id of before ?? []) changes.set(id, -1);
  for (const id of after) changes.set(id, (changes.get(id) ?? 0) + 1);
  return changes;
}

export function applyBallot(
  aggregate: Aggregate,
  before: string[] | null,
  after: string[],
): Aggregate {
  const counts: Record<string, number> = Object.assign(Object.create(null), aggregate.counts);
  for (const [id, delta] of ballotChanges(before, after))
    counts[id] = Math.max(0, (counts[id] ?? 0) + delta);
  return {
    submittedCount: aggregate.submittedCount + (before ? 0 : 1),
    counts,
    updatedAt: new Date().toISOString(),
  };
}
