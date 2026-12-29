import ordersHtml from '../../connectors/fake/fake-orders.html?raw';
import { DENTED_POT_PNG } from '../../connectors/fake/fake-photo-file';
import centerHtml from '../../connectors/fake/fake-seller-center.html?raw';

export { FAKE_SELLER_ORIGIN, FAKE_SELLER_SCHEME } from '../../connectors/fake/fake-origin';

export interface FakeSiteResponse {
  status: number;
  contentType: string;
  body: string | Uint8Array<ArrayBuffer>;
  headers?: Record<string, string>;
}

const HTML = 'text/html; charset=utf-8';
const EXPORT_CSV = '﻿Mã đơn,Sản phẩm,Trạng thái\n2781,CHẢO CHỐNG DÍNH VÂN ĐÁ (26cm),Đang giao\n';

/** The fake platform's website (development and tests only). Pure: no Electron. */
export function fakeSiteResponse(url: string): FakeSiteResponse {
  const path = new URL(url).pathname;
  switch (path) {
    case '/':
    case '':
      return { status: 200, contentType: HTML, body: centerHtml };
    case '/orders.html':
      return { status: 200, contentType: HTML, body: ordersHtml };
    case '/export.csv':
      return { status: 200, contentType: 'text/csv; charset=utf-8', body: EXPORT_CSV, headers: { 'Content-Disposition': 'attachment; filename="export.csv"' } };
    case '/noi-mop.png':
      return { status: 200, contentType: 'image/png', body: new Uint8Array(Buffer.from(DENTED_POT_PNG, 'base64')) };
    default:
      return { status: 404, contentType: HTML, body: '<!doctype html><title>404</title><p>Không tìm thấy trang</p>' };
  }
}
