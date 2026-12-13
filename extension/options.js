const $ = (id) => document.getElementById(id);
const VERSION = chrome.runtime.getManifest().version;
$('version').textContent = `phiên bản ${VERSION}`;

async function localConfig() {
  try {
    const res = await fetch(chrome.runtime.getURL('local-config.json'), { cache: 'no-store' });
    const c = res.ok ? await res.json() : null;
    return c?.address && c?.token ? c : null;
  } catch {
    return null;
  }
}

(async () => {
  const auto = await localConfig();
  const s = auto ?? (await chrome.storage.local.get({ address: 'http://127.0.0.1:47820', token: '' }));
  $('address').value = s.address;
  $('token').value = s.token;
  if (auto) $('auto').textContent = `Đã tự nhận từ sapo-claude (${auto.address}).`;
})();

$('save').onclick = async () => {
  await chrome.storage.local.set({ address: $('address').value.trim().replace(/\/$/, ''), token: $('token').value.trim() });
  $('status').textContent = 'Đã lưu.';
};
$('test').onclick = async () => {
  const address = $('address').value.trim().replace(/\/$/, '');
  try {
    const res = await fetch(`${address}/sapo/health`, { headers: { authorization: `Bearer ${$('token').value.trim()}`, 'x-shopdesk-ext': VERSION } });
    const body = res.ok ? await res.json() : null;
    $('status').textContent = body ? `Kết nối được. ${body.dryRun ? 'Chạy thử: không gửi cho khách.' : 'Đang gửi thật.'}` : `Lỗi ${res.status}`;
  } catch (e) {
    $('status').textContent = `Không kết nối được ${address} (${e.message}). sapo-claude có đang chạy không?`;
  }
};
