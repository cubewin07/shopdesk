# ShopDesk Sapo extension (Chrome, MV3)

Links the Sapo Chat OmniAI inbox (Shopee and TikTok shops connected in Sapo) to ShopDesk on this Mac.

- **Reads:** `hook.js` passively reads the Socket.IO frames the Sapo chat app receives and forwards only `social_notification` ones. It never writes to Sapo's socket.
- **Sends:** only commands ShopDesk hands out, which exist only after the owner approved a reply and ShopDesk's dry run is off. The sender (`sender.js`) stays disabled until `selectors.js` is filled and verified from live recon, so today every command is refused with `sender_not_ready`.
- **Talks to:** `http://127.0.0.1:<port>` only, with the token from ShopDesk → Cài đặt → Hộp thư Sapo.

## Install

1. In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick this `extension` folder.
2. Open the extension's **Options** (Tùy chọn), paste the Địa chỉ and Mã kết nối from ShopDesk, click **Lưu**, then **Kiểm tra kết nối**.
3. Reload the Sapo inbox tab and keep it open.

Remove the read-only recon extension (`spikes/sapo-recon`) once recon is finished: both may run side by side.
