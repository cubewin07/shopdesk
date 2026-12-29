import vm from 'node:vm';
import { describe, expect, test } from 'vitest';
import type { InputKey, InputPage } from '../types';
import { findScript, sendViaChatBox, stateScript, WEBCHAT_URL, type ChatState } from './chat-box';

// ---------- a tiny DOM for the in-page scripts ----------

interface El {
  tag: string;
  classes?: string[];
  attrs?: Record<string, string>;
  text?: string;
  value?: string;
  rect?: [number, number, number, number];
  children?: El[];
}

function dom(root: El) {
  const all: { el: El; ancestors: El[] }[] = [];
  const walk = (el: El, anc: El[]) => {
    all.push({ el, ancestors: anc });
    for (const c of el.children ?? []) walk(c, [...anc, el]);
  };
  walk(root, []);
  const wrap = (el: El) => ({
    get value() {
      return el.value ?? '';
    },
    getAttribute: (n: string) => el.attrs?.[n] ?? null,
    getBoundingClientRect: () => {
      const [x, y, width, height] = el.rect ?? [0, 0, 10, 10];
      return { x, y, width, height };
    },
    childNodes: el.text === undefined ? [] : [{ nodeType: 3, textContent: el.text }],
  });
  const document = {
    querySelectorAll(sel: string) {
      const m = /^\.([\w-]+) \*$/.exec(sel);
      const hits = all.filter(({ el, ancestors }) => {
        if (sel === 'body *') return ancestors.length > 0;
        if (m) return ancestors.some((a) => a.classes?.includes(m[1]!));
        return el.tag === sel;
      });
      return hits.map((h) => wrap(h.el));
    },
  };
  return <T>(code: string) => vm.runInContext(code, vm.createContext({ document, Array, JSON })) as T;
}

const page = (o: { header?: string; list?: string[]; inputValue?: string; prompt?: string; iframe?: string } = {}) =>
  dom({
    tag: 'body',
    children: [
      { tag: 'input', attrs: { placeholder: 'Tìm kiếm' }, rect: [100, 50, 200, 30] },
      { tag: 'div', classes: ['ReactVirtualized__List'], children: (o.list ?? []).map((n, i) => ({ tag: 'div', text: n, rect: [100, 120 + i * 60, 80, 16] })) },
      { tag: 'div', classes: ['shopee-react-dropdown'], children: o.header ? [{ tag: 'div', text: o.header }] : [] },
      { tag: 'textarea', attrs: { placeholder: 'Nhập nội dung tin nhắn' }, value: o.inputValue ?? '', rect: [400, 650, 600, 80] },
      ...(o.prompt ? [{ tag: 'div', text: o.prompt }] : []),
      ...(o.iframe ? [{ tag: 'iframe', attrs: { src: o.iframe } }] : []),
    ],
  });

describe('chat-box scripts', () => {
  test('find the search box, the message box and the exact buyer in the list', () => {
    const run = page({ list: ['cubewin_2', 'cubewin'] });
    expect(run(findScript('search'))).toEqual({ x: 200, y: 65 });
    expect(run(findScript('input'))).toEqual({ x: 700, y: 690 });
    expect(run(findScript('listItem', 'cubewin'))).toEqual({ x: 140, y: 188 });
    expect(run(findScript('listItem', 'nobody'))).toBeNull();
  });

  test('state: header must match exactly; input value; verification prompts', () => {
    expect(page({ header: 'cubewin', inputValue: 'x' })(stateScript('cubewin'))).toEqual({ header: true, inputValue: 'x', verification: false });
    expect(page({ header: 'cubewin_2' })<ChatState>(stateScript('cubewin')).header).toBe(false);
    expect(page({ prompt: 'Please Try Again Later' })<ChatState>(stateScript('a')).verification).toBe(true);
    expect(page({ iframe: 'https://x.shopee.vn/captcha/v2' })<ChatState>(stateScript('a')).verification).toBe(true);
  });

  test("the list Shopee shows since 2026-12-22 (grouped, not virtualized): the buyer's row under the search box", () => {
    const run = dom({
      tag: 'body',
      children: [
        { tag: 'input', attrs: { placeholder: 'Tìm kiếm' }, rect: [100, 50, 200, 30] },
        { tag: 'section', children: [{ tag: 'div', text: 'Đã trả lời (1)', rect: [100, 100, 120, 16] }, { tag: 'span', text: 'cubewin', rect: [131, 180, 53, 16] }] },
      ],
    });
    expect(run(findScript('listItem', 'cubewin'))).toEqual({ x: 157.5, y: 188 });
  });

  test('outside the list column (an open chat header, a message) or above the search box is never the row', () => {
    const run = dom({
      tag: 'body',
      children: [
        { tag: 'input', attrs: { placeholder: 'Tìm kiếm' }, rect: [100, 50, 200, 30] },
        { tag: 'div', text: 'cubewin', rect: [700, 20, 60, 16] },
        { tag: 'div', text: 'cubewin', rect: [600, 300, 60, 16] },
        { tag: 'div', text: 'cubewin', rect: [120, 10, 60, 16] },
      ],
    });
    expect(run(findScript('listItem', 'cubewin'))).toBeNull();
  });

  describe("while Shopee's Chat AI assistant serves the buyer, the message box has no placeholder", () => {
    // From Webchat's own code (input-field, 2026-12-29): a notice in a <span> over a textarea with placeholder "".
    const NOTICE = 'Trợ lý Chat AI đang hỗ trợ phản hồi Người mua. Shop phản hồi trực tiếp để tiếp quản cuộc trò chuyện nhé.';
    const box = (rect: [number, number, number, number]): El => ({ tag: 'textarea', attrs: { placeholder: '' }, rect });
    const body = (...children: El[]) => dom({ tag: 'body', children });

    test('it is found by the notice', () => {
      const run = body({ tag: 'span', text: NOTICE, rect: [420, 660, 500, 16] }, box([400, 650, 600, 80]));
      expect(run(findScript('input'))).toEqual({ x: 700, y: 690 });
      expect(run<ChatState>(stateScript('a')).inputValue).toBe('');
    });

    test('never guessed: without the notice, or with two such boxes, there is no message box', () => {
      expect(body(box([400, 650, 600, 80]))(findScript('input'))).toBeNull();
      expect(body({ tag: 'span', text: NOTICE }, box([400, 650, 600, 80]), box([900, 100, 200, 80]))(findScript('input'))).toBeNull();
    });
  });

  test('names are embedded as data, not code', () => {
    const run = page({ list: ["a'); alert(1); ('"] });
    expect(run(findScript('listItem', "a'); alert(1); ('"))).not.toBeNull();
  });
});

// ---------- a simulated chat window for the flow ----------

function chat(o: { open?: string | null; buyers?: string[]; insertBroken?: boolean; prefilled?: string; promptAfterEnter?: boolean; switchBeforeEnter?: string } = {}) {
  const st = { url: 'about:blank', open: o.open ?? null, search: '', focus: '' as 'search' | 'input' | '', input: o.prefilled ?? '', sent: [] as string[], prompt: false, log: [] as string[] };
  const buyers = o.buyers ?? ['cubewin', 'khach_khac'];
  const listed = () => buyers.filter((b) => st.search && b.includes(st.search));
  const p: InputPage = {
    url: () => st.url,
    loadURL: async (u) => void (st.url = u),
    onDomReady: () => () => {},
    executeJavaScript: async <T,>(code: string): Promise<T> => {
      const name = /const NAME = ("(?:[^"\\]|\\.)*")/.exec(code)?.[1];
      const buyer = name ? (JSON.parse(name) as string) : '';
      if (code.startsWith('/*sd:find:search*/')) return { x: 1, y: 1 } as T;
      if (code.startsWith('/*sd:find:input*/')) return { x: 2, y: 2 } as T;
      if (code.startsWith('/*sd:find:listItem*/')) return (listed().includes(buyer) ? { x: 3, y: buyers.indexOf(buyer) + 10 } : null) as T;
      if (code.startsWith('/*sd:state*/')) return { header: st.open === buyer, inputValue: st.input, verification: st.prompt } as T;
      throw new Error('unknown script');
    },
    click: async (_x, y) => {
      st.log.push(`click:${y}`);
      if (y === 1) st.focus = 'search';
      else if (y === 2) st.focus = 'input';
      else if (y >= 10) st.open = buyers[y - 10]!;
    },
    pressKey: async (k: InputKey) => {
      st.log.push(k);
      if (k === 'SelectAll' || k === 'Backspace') {
        if (k === 'Backspace' && st.focus === 'input') st.input = '';
        if (k === 'SelectAll' && st.focus === 'search') st.search = '';
      }
      if (k === 'Enter') {
        if (o.switchBeforeEnter) st.open = o.switchBeforeEnter;
        st.sent.push(`${st.open}:${st.input}`);
        st.input = '';
        if (o.promptAfterEnter) st.prompt = true;
      }
    },
    insertText: async (t) => {
      st.log.push(`type:${t}`);
      if (st.focus === 'search') st.search += t;
      if (st.focus === 'input') st.input += o.insertBroken ? t.slice(0, -1) : t;
    },
  };
  return { p, st };
}

const deps = { sleep: async () => {}, stepMs: 0 };

describe('sendViaChatBox', () => {
  test('opens the buyer by exact name, types, checks, and sends once', async () => {
    const c = chat();
    expect(await sendViaChatBox(c.p, 'cubewin', 'Dạ shop chào bạn ạ', deps)).toEqual({ stage: 'submitted', verification: false });
    expect(c.st.url).toBe(WEBCHAT_URL);
    expect(c.st.sent).toEqual(['cubewin:Dạ shop chào bạn ạ']);
  });

  test('an already open chat for the buyer skips the search', async () => {
    const c = chat({ open: 'cubewin' });
    await sendViaChatBox(c.p, 'cubewin', 'hi', deps);
    expect(c.st.log).not.toContain('type:cubewin');
    expect(c.st.sent).toEqual(['cubewin:hi']);
  });

  test('a chat open for someone else is never used', async () => {
    const c = chat({ open: 'khach_khac' });
    await sendViaChatBox(c.p, 'cubewin', 'hi', deps);
    expect(c.st.sent).toEqual(['cubewin:hi']);
  });

  /** The chat's header is there, its message box only after `polls` more looks. */
  const lateBox = (polls: number, c = chat()) => {
    const run = c.p.executeJavaScript;
    let looks = 0;
    c.p.executeJavaScript = (async (code: string) => {
      if (code.startsWith('/*sd:find:input*/')) return c.st.open && looks++ >= polls ? run(code) : null;
      return run(code);
    }) as InputPage['executeJavaScript'];
    return c;
  };

  test('the message box may come a moment after the chat opens', async () => {
    const c = lateBox(3);
    expect(await sendViaChatBox(c.p, 'cubewin', 'hi', deps)).toEqual({ stage: 'submitted', verification: false });
    expect(c.st.sent).toEqual(['cubewin:hi']);
  });

  test('a chat without a message box is not sent, and the result says where it stopped', async () => {
    const c = lateBox(Infinity);
    expect(await sendViaChatBox(c.p, 'cubewin', 'hi', deps)).toEqual({ stage: 'not_sent', error: 'layout_changed', step: 'message_box' });
    expect(c.st.sent).toEqual([]);
  });

  test('a verification prompt while waiting for the message box is reported as that', async () => {
    const c = lateBox(Infinity);
    const click = c.p.click;
    c.p.click = async (x, y) => {
      await click(x, y);
      if (y >= 10) setTimeout(() => (c.st.prompt = true), 0);
    };
    expect(await sendViaChatBox(c.p, 'cubewin', 'hi', { sleep: () => new Promise((r) => setTimeout(r, 1)), stepMs: 0 })).toEqual({ stage: 'not_sent', error: 'verification_required' });
  });

  test('an unknown buyer is not sent', async () => {
    const c = chat();
    expect(await sendViaChatBox(c.p, 'nobody', 'hi', deps)).toEqual({ stage: 'not_sent', error: 'chat_not_found' });
    expect(c.st.sent).toEqual([]);
  });

  test('a draft left in the box is cleared first', async () => {
    const c = chat({ open: 'cubewin', prefilled: 'old draft' });
    await sendViaChatBox(c.p, 'cubewin', 'new', deps);
    expect(c.st.sent).toEqual(['cubewin:new']);
  });

  test('text that does not land exactly is cleared and never sent', async () => {
    const c = chat({ open: 'cubewin', insertBroken: true });
    expect(await sendViaChatBox(c.p, 'cubewin', 'Dạ ạ', deps)).toEqual({ stage: 'not_sent', error: 'text_mismatch' });
    expect(c.st.sent).toEqual([]);
    expect(c.st.input).toBe('');
  });

  test('a verification prompt stops before typing', async () => {
    const c = chat({ open: 'cubewin' });
    c.st.prompt = true;
    expect(await sendViaChatBox(c.p, 'cubewin', 'hi', deps)).toEqual({ stage: 'not_sent', error: 'verification_required' });
    expect(c.st.sent).toEqual([]);
  });

  test('a prompt after Enter is reported with the submission', async () => {
    const c = chat({ open: 'cubewin', promptAfterEnter: true });
    expect(await sendViaChatBox(c.p, 'cubewin', 'hi', deps)).toEqual({ stage: 'submitted', verification: true });
  });

  test('a chat page left broken by an earlier failed load is loaded again once', async () => {
    const c = chat({ open: 'cubewin' });
    c.st.url = WEBCHAT_URL;
    let loads = 0;
    const run = c.p.executeJavaScript;
    c.p.loadURL = async () => void loads++;
    c.p.executeJavaScript = (async (code: string) => (loads ? run(code) : null)) as InputPage['executeJavaScript'];
    expect(await sendViaChatBox(c.p, 'cubewin', 'hi', deps)).toEqual({ stage: 'submitted', verification: false });
    expect(loads).toBe(1);
    expect(c.st.sent).toEqual(['cubewin:hi']);
  });

  test('no chat layout at all is a layout change, not a send', async () => {
    const c = chat();
    c.p.executeJavaScript = (async () => null) as InputPage['executeJavaScript'];
    expect(await sendViaChatBox(c.p, 'cubewin', 'hi', deps)).toEqual({ stage: 'not_sent', error: 'layout_changed', step: 'page' });
  });
});
