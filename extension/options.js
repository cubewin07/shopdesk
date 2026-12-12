const $ = (id) => document.getElementById(id);
chrome.storage.local.get({ address: 'http://127.0.0.1:47820', token: '' }).then((s) => {
  $('address').value = s.address;
  $('token').value = s.token;
});
$('save').onclick = async () => {
  await chrome.storage.local.set({ address: $('address').value.trim().replace(/\/$/, ''), token: $('token').value.trim() });
  $('status').textContent = 'Đã lưu.';
};
$('test').onclick = async () => {
  const address = $('address').value.trim().replace(/\/$/, '');
  try {
    const res = await fetch(`${address}/sapo/health`, { headers: { authorization: `Bearer ${$('token').value.trim()}` } });
    const body = res.ok ? await res.json() : null;
    $('status').textContent = body ? `Kết nối được. ${body.dryRun ? 'Chạy thử: không gửi cho khách.' : 'Đang gửi thật.'} Số shop: ${body.pages.length}` : `Lỗi ${res.status}`;
  } catch (e) {
    $('status').textContent = `Không kết nối được ShopDesk (${e.message}). ShopDesk có đang mở không?`;
  }
};
