/**
 * Client của `/api/studio` (luật bằng lời → Rule Spec, hàng đợi đánh giá cân bằng), dùng phiên đăng nhập. Mọi chuỗi từ
 * máy chủ (luật, spec, lời của engine và AI) chỉ được hiển thị dạng chữ. Không phụ thuộc React để test được.
 */
import type { Locale } from '../i18n';
import { studio } from '../i18n/studio';
import { apiErrorText } from './auth';

/** Trần kích thước tệp tải lên; máy chủ chặn theo số ký tự. */
export const MAX_FILE_BYTES = 64 * 1024;

export interface Issue {
  code: string;
  message: string;
}
export interface Check {
  ok: boolean;
  errors: Issue[];
  warnings: Issue[];
  notes: string[];
  info: { cells: number; players: { min: number; max: number }; playouts: { games: number; finished: number; moves: number } } | null;
}
export interface DraftSummary {
  id: string;
  title: string;
  mode: 'variant' | 'new';
  base: string | null;
  status: 'converting' | 'valid' | 'invalid' | 'failed';
  updatedAt: number;
  expiresAt: number;
}
export interface Draft extends DraftSummary {
  rules: string;
  spec: string | null;
  check: Check | null;
}
export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
export interface Job {
  id: string;
  title: string;
  status: JobStatus;
  error: string | null;
  createdAt: number;
}
export interface Rate {
  rate: number;
  ci95: [number, number];
}
export interface Play {
  bot: string;
  games: number;
  seats: Rate[];
  draws: Rate;
  truncated: Rate;
  length: { median: number; p95: number };
}
export interface Report {
  players: number;
  cells: number;
  random: Play;
  strong: Play | null;
  skill: { bot: string; games: number; wins: Rate; draws: Rate; fairShare: number };
}
export interface Studio {
  credits: { limit: number; used: number; resetsAt: number; convertCost: number; evaluateCost: number };
  limits: { rulesChars: number };
  aiAvailable: boolean;
  bases: { id: string; name: string }[];
  drafts: DraftSummary[];
  jobs: Job[];
}

export type Result<T> = { ok: true; data: T } | { ok: false; status: number; code: string; message: string };

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<Result<T>> {
  let res: Response;
  try {
    res = await fetch(`/api/studio${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, status: 0, code: 'network', message: '' };
  }
  const json: unknown = res.status === 204 ? null : await res.json().catch(() => undefined);
  if (res.ok && json !== undefined) return { ok: true, data: json as T };
  const err = (json as { error?: { code?: string; message?: string } } | undefined)?.error;
  return { ok: false, status: res.status, code: err?.code ?? 'http_error', message: err?.message ?? '' };
}

const enc = encodeURIComponent;
export const loadStudio = () => call<Studio>('');
export const createDraft = (input: { title: string; rules: string; mode: 'variant' | 'new'; base: string | null }) =>
  call<{ draft: Draft }>('/drafts', 'POST', input);
export const getDraft = (id: string) => call<{ draft: Draft }>(`/drafts/${enc(id)}`);
export const saveSpec = (id: string, spec: string) => call<{ draft: Draft }>(`/drafts/${enc(id)}/spec`, 'PUT', { spec });
export const deleteDraft = (id: string) => call<null>(`/drafts/${enc(id)}`, 'DELETE');
export const createJob = (draftId: string) => call<{ job: Job }>('/jobs', 'POST', { draftId });
export const getJob = (id: string) => call<{ job: Job & { report: Report | null } }>(`/jobs/${enc(id)}`);
export const deleteJob = (id: string) => call<null>(`/jobs/${enc(id)}`, 'DELETE');

export function studioErrorText(r: { code: string; message: string; status: number }, locale: Locale): string {
  return (studio[locale].errors as Record<string, string>)[r.code] ?? apiErrorText(r, locale);
}

/** Điểm của ghế đi trước ở ván hai người: thắng tính 1, hoà tính nửa. */
export const firstSeatScore = (play: Play): number => (play.seats[0]?.rate ?? 0) + play.draws.rate / 2;

/** Tên tệp tải về từ tên bản nháp: chỉ chữ, số và gạch ngang. */
export function specFileName(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${slug || 'game'}.spec.json`;
}
