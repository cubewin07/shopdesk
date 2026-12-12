// Types an owner-approved reply into Sapo's composer. Disabled until selectors.js is verified
// against live recon; until then every command is refused and nothing is typed.
globalThis.shopdeskSend = async function shopdeskSend(_doc, _cmd) {
  const sel = globalThis.SHOPDESK_SELECTORS;
  if (!sel || !sel.verified) return { ok: false, error: 'sender_not_ready' };
  for (const name of ['composer', 'conversationRow', 'headerShopName', 'shopBubble']) {
    if (!sel[name]) {
      console.error(`[shopdesk] selector ${name} is not set`);
      return { ok: false, error: `selector_missing:${name}` };
    }
  }
  return { ok: false, error: 'sender_not_ready' };
};
