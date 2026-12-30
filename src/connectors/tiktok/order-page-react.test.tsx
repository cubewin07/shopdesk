// @vitest-environment jsdom
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, test } from 'vitest';
import table from '../../../test/fixtures/tiktok/order-table.json';
import { ORDER_TABLE_SCRIPT, type OrderTable } from './order-page';

/** The same nesting as TikTok's table, drawn by React itself: the script reads what React keeps on the page. */
const Row = ({ record }: { record: (typeof table)[number] }) => (
  <tr data-log_order_status={record.mainOrderStatus}>
    <td>{record.mainOrderId}</td>
  </tr>
);
const Body = ({ data }: { data: typeof table; loading: boolean }) => <tbody>{data.map((r) => <Row key={r.mainOrderId} record={r} />)}</tbody>;
const Table = ({ children }: { children: ReactNode; pagination: object }) => <table>{children}</table>;

test('the script finds the orders in a table that React drew', () => {
  render(
    <Table pagination={{ current: 1, size: 20, total: 2 }}>
      <Body data={table} loading={false} />
    </Table>,
  );
  const t = new Function(`return ${ORDER_TABLE_SCRIPT}`)() as OrderTable;
  expect(t).toMatchObject({ rows: 2, paging: { current: 1, size: 20, total: 2 }, loading: false, verification: false });
  expect(t.orders!.map((o) => [o.id, o.lines.map((l) => l.sku)])).toEqual([
    ['580000000000000001', ['NK16', '']],
    ['580000000000000002', ['NOI26']],
  ]);
});
