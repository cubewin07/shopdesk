import { z } from 'zod';

export const FEEDBACK_KINDS = ['bug', 'change', 'feature'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const TITLE_MAX = 120;
export const DESCRIPTION_MAX = 5000;

const LABELS: Record<FeedbackKind, string> = { bug: 'bug', change: 'change', feature: 'enhancement' };

/** What an issue calls the page that was open. A shop's own page is named by its platform, never by the shop. */
export const PAGE_NAMES = {
  overview: 'Tổng quan',
  inbox: 'Hộp thư',
  orders: 'Đơn hàng',
  approvals: 'Cần duyệt',
  history: 'Lịch sử trả lời',
  reviews: 'Đánh giá',
  money: 'Thu chi',
  handbooks: 'Sổ tay',
  activity: 'Nhật ký',
  settings: 'Cài đặt',
  shopee: 'Trang shop Shopee',
  tiktok: 'Trang shop TikTok Shop',
  lazada: 'Trang shop Lazada',
  fake: 'Trang shop thử nghiệm',
} as const;
export type FeedbackPage = keyof typeof PAGE_NAMES;

export const FeedbackInput = z.object({
  kind: z.enum(FEEDBACK_KINDS),
  title: z.string().trim().min(1).max(TITLE_MAX),
  description: z.string().trim().min(1).max(DESCRIPTION_MAX),
  includeContext: z.boolean(),
  page: z.enum(Object.keys(PAGE_NAMES) as [FeedbackPage, ...FeedbackPage[]]).nullable(),
});
export type FeedbackInput = z.infer<typeof FeedbackInput>;

export interface FeedbackContext {
  /** The commit this app was built from. */
  commit: string | null;
  macos: string;
}

export interface Issue {
  title: string;
  body: string;
  labels: string[];
}

/** Why nothing is known to be posted. `unclear`: GitHub may have the issue, so it must not be sent again blindly. */
export type PostFailure = 'missing_gh' | 'logged_out' | 'no_access' | 'offline' | 'refused' | 'unclear';

export type FeedbackResult =
  | { ok: true; number: number; labelled: boolean }
  | { ok: false; why: 'contact'; match: string }
  | { ok: false; why: PostFailure };

/** The line added to an issue; the dialog shows this same line before sending. */
export function contextLine(c: FeedbackContext, page: FeedbackPage | null): string {
  return [c.commit ? `Bản ${c.commit.slice(0, 7)}` : 'Không rõ bản', `macOS ${c.macos}`, ...(page ? [PAGE_NAMES[page]] : [])].join(', ');
}

export function buildIssue(input: FeedbackInput, context: FeedbackContext): Issue {
  // GitHub notifies whoever is named after an @; a zero-width space stops that and still reads the same.
  const text = input.description.replaceAll('@', '@\u200b');
  return {
    title: input.title,
    body: input.includeContext ? `${text}\n\n---\n${contextLine(context, input.page)}` : text,
    labels: [LABELS[input.kind]],
  };
}
