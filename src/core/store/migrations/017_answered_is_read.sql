-- 2026-12-29: a chat the shop answered on another device kept its unread count. The same rule now runs on every new message.
UPDATE conversations SET unread_count = 0
WHERE unread_count > 0
  AND (SELECT m.sender FROM messages m WHERE m.conversation_id = conversations.id AND m.sender NOT IN ('platform_bot', 'system')
       ORDER BY m.sent_at DESC, m.rowid DESC LIMIT 1) IN ('seller_human', 'seller_ai');
