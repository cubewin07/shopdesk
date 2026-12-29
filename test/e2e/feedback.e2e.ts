import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, root, test } from './launch';

const shotsDir = path.join(root, 'test-results', 'screens');

test('feedback goes to gh with its label; a failure or a phone number keeps the text', async ({ launch }) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'shopdesk-gh-'));
  // A stand-in for gh: keeps what it was given, and fails while the file "fail" says so. Never GitHub.
  const gh = path.join(dir, 'gh');
  const sent = path.join(dir, 'sent.json');
  const fail = path.join(dir, 'fail');
  writeFileSync(
    gh,
    `#!/bin/zsh\nd="\${0:h}"\ncat > "$d/sent.json"\n[[ "$(cat "$d/fail")" == yes ]] && exit 4\nfor l in bug change enhancement; do grep -q "\\[\\"$l\\"\\]" "$d/sent.json" && print "{\\"number\\":18,\\"labels\\":[\\"$l\\"]}"; done\nexit 0\n`,
  );
  chmodSync(gh, 0o755);
  writeFileSync(fail, 'no');

  const { app, page } = await launch({ SHOPDESK_GH: gh });
  // Safety: this test must be running the unpackaged app, or SHOPDESK_GH is ignored and the issue would be real.
  expect(await app.evaluate(({ app: a }) => a.isPackaged)).toBe(false);
  const dialog = page.getByTestId('feedback-dialog');
  const submit = dialog.getByRole('button', { name: 'Gửi' });

  await page.getByTestId('rail-more').click();
  for (const [kind, label] of [['Báo lỗi', 'bug'], ['Muốn thay đổi', 'change'], ['Tính năng mới', 'enhancement']] as const) {
    await page.getByTestId('open-feedback').click();
    await dialog.getByRole('radio', { name: kind }).check();
    await dialog.getByLabel('Tiêu đề').fill(`Thử ${label}`);
    await dialog.getByLabel('Mô tả').fill('Đây là bản thử');
    await dialog.evaluate((el) => Promise.all(el.parentElement!.getAnimations({ subtree: true }).map((a) => a.finished)));
    if (label === 'bug') await page.screenshot({ path: path.join(shotsDir, 'feedback.png') });
    await submit.click();
    await expect(page.getByText('Đã gửi góp ý #18').last()).toBeVisible();
    await expect(dialog).toHaveCount(0);
    const issue = JSON.parse(readFileSync(sent, 'utf8')) as { title: string; body: string; labels: string[] };
    expect(issue).toMatchObject({ title: `Thử ${label}`, labels: [label] });
    expect(issue.body).toMatch(/^Đây là bản thử\n\n---\n.*macOS .*, Tổng quan$/);
  }

  writeFileSync(fail, 'yes');
  await page.getByTestId('open-feedback').click();
  await dialog.getByLabel('Tiêu đề').fill('Còn giữ');
  await dialog.getByLabel('Mô tả').fill('Đây là bản thử');
  await submit.click();
  await expect(dialog.getByRole('alert')).toContainText('gh auth login');
  await page.screenshot({ path: path.join(shotsDir, 'feedback-failed.png') });
  await dialog.getByRole('button', { name: 'Hủy' }).click();
  await expect(dialog).toHaveCount(0);

  writeFileSync(fail, 'no');
  writeFileSync(sent, 'untouched');
  await page.getByTestId('open-feedback').click();
  await expect(dialog.getByLabel('Tiêu đề')).toHaveValue('Còn giữ');
  await dialog.getByLabel('Mô tả').fill('Khách 0912 345 678 nhắn');
  await submit.click();
  await expect(dialog.getByRole('alert')).toContainText('0912345678');
  expect(readFileSync(sent, 'utf8')).toBe('untouched');
  await app.close();
});
