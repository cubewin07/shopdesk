// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { SHOP_INFO_KEYS } from './shop-info';
import { ShopInfoForm } from './ShopInfoForm';

afterEach(cleanup);

test('renders friendly intro, all 8 fields with cookware placeholders, and calls onChange', () => {
  const onChange = vi.fn();
  render(
    <ShopInfoForm
      value={{ hours: '8h–21h' }}
      onChange={onChange}
      hasExtraMarkdown={true}
    />,
  );

  expect(screen.getByText('Điền một lần để Claude trả lời đúng về shop')).toBeTruthy();
  expect(screen.getByText('Các ghi chú khác ngoài khối thông tin shop vẫn được giữ nguyên khi lưu.')).toBeTruthy();

  for (const key of SHOP_INFO_KEYS) {
    expect(screen.getByTestId(`shop-info-${key}`)).toBeTruthy();
  }

  const induction = screen.getByTestId('shop-info-induction') as HTMLTextAreaElement;
  expect(induction.placeholder).toBe('Ví dụ: Chảo vân đá, nồi inox 3 đáy dùng được bếp từ; quánh nhôm thì không');
  expect((screen.getByTestId('shop-info-hours') as HTMLInputElement).value).toBe('8h–21h');

  fireEvent.change(induction, { target: { value: 'Chảo vân đá dùng được bếp từ' } });
  expect(onChange).toHaveBeenCalledWith({
    hours: '8h–21h',
    induction: 'Chảo vân đá dùng được bếp từ',
  });
});

test('disables all inputs when disabled is true', () => {
  render(<ShopInfoForm value={{}} onChange={() => {}} disabled />);
  for (const key of SHOP_INFO_KEYS) {
    expect((screen.getByTestId(`shop-info-${key}`) as HTMLInputElement | HTMLTextAreaElement).disabled).toBe(true);
  }
});
