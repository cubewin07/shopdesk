// Talks to ShopDesk on this Mac: forwards Sapo frames and long-polls for approved send commands.
const settings = () => chrome.storage.local.get({ address: 'http://127.0.0.1:47820', token: '' });

async function call(path, init = {}) {
  const { address, token } = await settings();
  if (!token) throw new Error('no_token');
  const res = await fetch(`${address}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`bridge_${res.status}`);
  return res.status === 204 ? null : res.json();
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'frames') call('/sapo/frames', { method: 'POST', body: JSON.stringify({ frames: msg.frames }) }).catch((e) => console.warn('[shopdesk] frames', e.message));
});

async function runCommand(cmd) {
  const tabs = await chrome.tabs.query({ url: 'https://*.mysapo.net/admin/apps/social-channel/*' });
  let result = { ok: false, error: 'sapo_tab_not_open' };
  for (const tab of tabs) {
    try {
      result = await chrome.tabs.sendMessage(tab.id, { type: 'send', command: cmd });
      if (result) break;
    } catch {
      // no content script in that tab's frames yet
    }
  }
  await call('/sapo/results', { method: 'POST', body: JSON.stringify({ id: cmd.id, ...result }) });
}

let polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  try {
    for (;;) {
      const { commands } = await call('/sapo/commands?wait=25');
      for (const cmd of commands) await runCommand(cmd);
    }
  } catch (e) {
    console.warn('[shopdesk] poll stopped', e.message);
  } finally {
    polling = false;
  }
}

chrome.alarms?.create('shopdesk-poll', { periodInMinutes: 1 });
chrome.alarms?.onAlarm.addListener(() => void poll());
void poll();
