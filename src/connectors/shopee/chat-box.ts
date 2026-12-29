import type { InputPage } from '../types';

/**
 * Sends one text reply by typing into Seller Center's own chat box, because Shopee signs every send
 * (docs/platforms/shopee.md → Phase 10). The in-page scripts here only *read* the layout; all input
 * goes through the page's trusted input methods. Elements are found by placeholder and buyer-name
 * text, never by Shopee's hashed class names.
 */
export const WEBCHAT_URL = 'https://banhang.shopee.vn/new-webchat/conversations';

const SEARCH = ['Tìm kiếm', 'Tìm theo tên khách hàng'];
const INPUT = 'Nhập nội dung tin nhắn';
/** Shown over an empty, placeholder-less message box while Shopee's Chat AI assistant serves the buyer. Replying takes the chat over from it. */
const AI_SERVING = 'Trợ lý Chat AI đang hỗ trợ phản hồi Người mua';
export const VERIFY_TEXT = ['Please Try Again Later', "Verification can't be completed", 'Xác minh không thành công'];

const HELPERS = `
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const own = (el) => Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
  const centre = (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const byPlaceholder = (tag, list) => Array.from(document.querySelectorAll(tag)).find((el) => list.includes(el.getAttribute('placeholder')) && visible(el)) || null;
  // Without its placeholder the message box is only taken when Shopee's own notice explains why, and there is just one candidate.
  const messageBox = () => {
    const named = byPlaceholder('textarea', [${JSON.stringify(INPUT)}]);
    if (named) return named;
    const bare = Array.from(document.querySelectorAll('textarea')).filter((el) => !el.getAttribute('placeholder') && visible(el));
    const notice = Array.from(document.querySelectorAll('body *')).some((el) => own(el).startsWith(${JSON.stringify(AI_SERVING)}) && visible(el));
    return notice && bare.length === 1 ? bare[0] : null;
  };
  // The conversation list: the virtualized list Seller Center used until 2026-12-21, else (grouped list,
  // 2026-12-22) the exact name in the search box's column, below it. The header check after the click
  // still decides whether it was the right chat.
  const listItem = (name) => {
    const virtual = Array.from(document.querySelectorAll('.ReactVirtualized__List *')).find((e) => own(e) === name && visible(e));
    if (virtual) return virtual;
    const search = byPlaceholder('input', ${JSON.stringify(SEARCH)});
    if (!search) return null;
    const b = search.getBoundingClientRect();
    return Array.from(document.querySelectorAll('body *')).find((e) => {
      if (own(e) !== name || !visible(e)) return false;
      const r = e.getBoundingClientRect();
      const cx = r.x + r.width / 2;
      return r.y >= b.y + b.height && cx >= b.x - 40 && cx <= b.x + b.width + 40;
    }) || null;
  };
`;

export type Target = 'search' | 'input' | 'listItem';

/** Centre of a target element, or null. `name` is required for `listItem`. */
export function findScript(target: Target, name = ''): string {
  return `/*sd:find:${target}*/(() => {${HELPERS}
    const NAME = ${JSON.stringify(name)};
    let el = null;
    if (${JSON.stringify(target)} === 'search') el = byPlaceholder('input', ${JSON.stringify(SEARCH)});
    if (${JSON.stringify(target)} === 'input') el = messageBox();
    if (${JSON.stringify(target)} === 'listItem') el = listItem(NAME);
    return el ? centre(el) : null;
  })()`;
}

export interface ChatState {
  /** The open chat's header shows exactly this buyer. */
  header: boolean;
  /** The message box's current text, or null if there is no message box. */
  inputValue: string | null;
  /** Shopee's verification or "try again later" prompt is showing. */
  verification: boolean;
}

export function stateScript(name: string): string {
  return `/*sd:state*/(() => {${HELPERS}
    const NAME = ${JSON.stringify(name)};
    const header = Array.from(document.querySelectorAll('.shopee-react-dropdown *')).some((e) => own(e) === NAME && visible(e));
    const box = messageBox();
    const frames = Array.from(document.querySelectorAll('iframe')).some((f) => /captcha|verify/i.test(f.getAttribute('src') || ''));
    const prompt = Array.from(document.querySelectorAll('body *')).some((e) => ${JSON.stringify(VERIFY_TEXT)}.includes(own(e)) && visible(e));
    return { header, inputValue: box ? box.value : null, verification: frames || prompt };
  })()`;
}

export type NotSent = 'layout_changed' | 'chat_not_found' | 'wrong_chat' | 'text_mismatch' | 'verification_required';
/** Where a changed layout stopped the send; logged, so the next change is found without guessing. */
export type LayoutStep = 'page' | 'search' | 'message_box' | 'message_box_value' | 'script';
export type ChatBoxResult = { stage: 'not_sent'; error: NotSent; step?: LayoutStep } | { stage: 'submitted'; verification: boolean };

export interface ChatBoxDeps {
  sleep: (ms: number) => Promise<void>;
  /** Poll step in ms (tests use 0). */
  stepMs?: number;
}

async function until<T>(read: () => Promise<T>, ok: (v: T) => boolean, tries: number, d: ChatBoxDeps): Promise<T> {
  let v = await read();
  for (let i = 0; i < tries && !ok(v); i++) {
    await d.sleep(d.stepMs ?? 500);
    v = await read();
  }
  return v;
}

export async function sendViaChatBox(page: InputPage, buyerName: string, text: string, d: ChatBoxDeps): Promise<ChatBoxResult> {
  const find = (t: Target) => page.executeJavaScript<{ x: number; y: number } | null>(findScript(t, buyerName)).catch(() => null);
  const none: ChatState = { header: false, inputValue: null, verification: false };
  const state = () =>
    page.executeJavaScript<ChatState | null>(stateScript(buyerName)).then(
      (v) => v ?? none,
      () => none,
    );
  const clear = async () => {
    await page.pressKey('SelectAll');
    await page.pressKey('Backspace');
  };
  const notSent = (error: NotSent): ChatBoxResult => ({ stage: 'not_sent', error });
  const changed = (step: LayoutStep): ChatBoxResult => ({ stage: 'not_sent', error: 'layout_changed', step });

  const load = () => page.loadURL(WEBCHAT_URL).catch(() => undefined);
  const layout = () => until(async () => (await find('input')) ?? (await find('search')), (p) => p !== null, 60, d);
  const loadedNow = !page.url().startsWith(WEBCHAT_URL);
  if (loadedNow) await load();
  let ready = await layout();
  // A page left over from an earlier send may have failed to load (no network then): load it once more.
  if (!ready && !loadedNow && !(await state()).verification) {
    await load();
    ready = await layout();
  }
  let s = await state();
  if (s.verification) return notSent('verification_required');
  if (!ready) return changed('page');

  // 1. Open the buyer's chat unless it is already open.
  if (!s.header) {
    const search = await find('search');
    if (!search) return changed('search');
    await page.click(search.x, search.y);
    await page.pressKey('SelectAll');
    await page.insertText(buyerName);
    const item = await until(() => find('listItem'), (p) => p !== null, 12, d);
    if (!item) return notSent('chat_not_found');
    await page.click(item.x, item.y);
    s = await until(state, (v) => v.header || v.verification, 16, d);
    if (s.verification) return notSent('verification_required');
    if (!s.header) return notSent('wrong_chat');
  }

  // 2. Type the reply into an empty message box and check it holds exactly the text.
  // Webchat draws the header before the message box, so give the box a moment.
  const box = await until(() => find('input'), (p) => p !== null, 16, d);
  if (!box) return (await state()).verification ? notSent('verification_required') : changed('message_box');
  await page.click(box.x, box.y);
  s = await state();
  if (s.inputValue === null) return changed('message_box_value');
  if (s.inputValue !== '') {
    await clear();
    s = await state();
    if (s.inputValue !== '') return notSent('text_mismatch');
  }
  await page.insertText(text);
  s = await until(state, (v) => v.inputValue === text, 4, d);
  if (s.inputValue !== text) {
    await clear();
    return notSent('text_mismatch');
  }

  // 3. Last check that this is still the right buyer, then send.
  if (!s.header || s.verification) {
    await clear();
    return notSent(s.verification ? 'verification_required' : 'wrong_chat');
  }
  await page.pressKey('Enter');
  await d.sleep((d.stepMs ?? 500) * 3);
  return { stage: 'submitted', verification: (await state()).verification };
}
