# Góp ý: send a bug, a change or a feature request from ShopDesk to GitHub

> **For agentic workers:** work through the tasks in order, ticking each checkbox. TDD, one commit per step.

**Spec:** §6.8 (UI), §6.10 (privacy)

## Context

Today, a problem or idea about ShopDesk only reaches the repo if someone opens GitHub and writes an issue. We want a **Góp ý** button in the app: pick a type, write a title and description, press **Gửi**, and a real issue appears on `cubewin07/shopdesk` with the right label.

This builds on [PR 17](https://github.com/cubewin07/shopdesk/pull/17). It uses that PR's build commit (`buildInfo()`), so each issue says which version it came from.

**Your choices (2026-12-26)**

- **Layout:** type cards, like the Add shop dialog.
- **Login:** the `gh` command. ShopDesk stores no key.
- **Repo:** issues are public, with safeguards.
- **Labels:** a new `change` label next to the existing two.

**Checked on this Mac:** with the bare environment an app gets from Finder, `zsh -lc` finds `gh` 2.106.0. It is logged in as `cubewin07`, with push rights. `gh` exits with 4 when logged out, and with 1 plus `(HTTP 404)` on an API error. The second Mac was not checked, and no test issue was posted.

## What the person sees

A quiet **Góp ý** button in the rail, under Cài đặt, so it is there on every page and on a shop's own page.

```
Góp ý cho ShopDesk
(•) Báo lỗi    ( ) Muốn thay đổi    ( ) Tính năng mới
Tiêu đề   [                                   ]
Mô tả     [                                   ]
[x] Kèm phiên bản và trang đang mở
    Bản 17f175d, macOS 27.2, Hộp thư
Góp ý hiện công khai trên GitHub. Đừng ghi tên, số điện thoại hay địa chỉ của khách.
                              [ Hủy ]  [ Gửi ]
```

| Type | Label |
|---|---|
| Báo lỗi | `bug` |
| Muốn thay đổi | `change` (new) |
| Tính năng mới | `enhancement` |

- **Sent:** the dialog closes and a toast says "Đã gửi góp ý #18", with **Xem** to open it in the browser.
- **Not sent:** the dialog stays open with the reason, and the text is kept. Closing the dialog also keeps the text until it is sent or ShopDesk quits.

## Rules

- Nothing is posted without a click on **Gửi**. A second click while sending does nothing.
- Text with a Vietnamese mobile number or an email address is refused, and the match is shown. It is never rewritten. Names and addresses can't be detected, so the warning is always visible.
- Only the version, macOS version and page name are attached, exactly as shown. On a shop's own page that is "Trang shop Shopee", never the shop's name. No logs or screenshots.
- **A result that isn't known is never retried automatically.** After a timeout or a dropped connection the issue may exist, so the message asks the person to check GitHub first.
- The repo name and labels are fixed in the main process. The window sends only the type, title, description, the checkbox and the page.

## Tasks

New branch `feat/in-app-feedback`, stacked on `feat/one-click-update`. TDD, one commit per step, with lint, typecheck and tests green each time. Push or open a PR only when you ask.

### 1. Docs first
- [ ] Copy this plan to `docs/superpowers/plans/2026-12-26-in-app-feedback.md` and add a roadmap row (12c).
- [ ] Update the spec: §6.8 (the button and dialog), §6.10 (it says all data stays local; feedback is the exception, only on click) and the decision log.

### 2. What an issue contains: `src/core/feedback/feedback.ts`
- [ ] Move the phone and email checks in `src/core/policy/guard.ts` into an exported `findContact(text)`, used by `checkContent` as before. Existing guard tests must pass unchanged. Own commit.
- [ ] `FeedbackInput` (zod): `kind`, `title` (1–120 characters), `description` (1–5000), `includeContext`, `page`. `page` is a tab ID or a platform.
- [ ] `buildIssue(input, context)` returns `{ title, body, labels }`. It puts a zero-width space after `@`, so the text can't notify strangers on GitHub.

### 3. Post it: `src/main/feedback/`
- [ ] `gh.ts`: run `gh api --method POST repos/cubewin07/shopdesk/issues --input -` through `/bin/zsh -lc 'exec "$0" "$@"'`, as `src/main/update/build.ts` does. The issue goes in as JSON on stdin, never in the command line. Use `--jq` for one line with the number and labels, read the last line of output and validate it with zod. Stop after 30 s. Test with fake `gh` scripts, like `build.test.ts`.

| What happens | Result shown |
|---|---|
| Exit 127 | `gh` isn't installed on this Mac |
| Exit 4, or HTTP 401 | Not logged in: run `gh auth login` in Terminal |
| HTTP 403, 404 or 410 | This GitHub account can't write issues here |
| "error connecting" | No network |
| Other HTTP 4xx | GitHub refused it |
| Timeout, HTTP 5xx, anything else | Unclear: check GitHub before sending again |

- [ ] `feedback-ipc.ts`: channels `feedback:context`, `feedback:send` and `feedback:open`. Send parses the input, runs `findContact`, posts and returns a typed result. Open takes only an issue number and builds the URL itself for `shell.openExternal`. Add an audit entry `feedback.sent` with the number and type, never the text.
- [ ] If GitHub returns the issue without its label, which it does silently for accounts without push rights, the toast says the label is missing.
- [ ] Wire it in `src/main/main.ts`, `src/shared/ipc.ts` and `src/preload/preload.ts`. A test-only `SHOPDESK_GH` points to a fake `gh`; packaged builds ignore it.

### 4. The dialog
- [ ] Move the radio card from `AddShopDialog.tsx` into `ui/RadioCard.tsx`, with no visual change. Own commit.
- [ ] `FeedbackDialog.tsx`, using `ui/Dialog`, `RadioCard`, `Spinner` and `useToast`. Text goes in `i18n/vi.ts`, including the Nhật ký name for `feedback.sent`. `Dialog` already hides the shop's native page while it is open.
- [ ] The rail button in `Rail.tsx` and the state in `App.tsx`. Add `feedback` to the API stub in `App.test.tsx`.

### 5. Finish
- [ ] `test/e2e/feedback.e2e.ts` with a fake `gh`: send each type and check the JSON it received, then a failure that keeps the text, then a phone number that is refused.
- [ ] README: on each Mac, `brew install gh` and `gh auth login`, with an account that can push to the repo.
- [ ] Create the label on GitHub: `gh label create change --description "Change to something that already exists"`.

## Verification

1. `pnpm lint && pnpm typecheck && pnpm test`.
2. `pnpm e2e` in a scratch clone, never in this folder while your app runs. Look at the dialog's screenshots.
3. **With you:** send one real issue from `pnpm start`, check its label and text on GitHub, then close it. I will ask before posting it.
4. **With you, after PR 17 and this are merged and installed:** send one from the installed app, then one from the second Mac.

## Watch out for

- The issue is posted as whoever is logged in to `gh` on that Mac.
- That `gh` login can do more than write issues. ShopDesk only ever runs the one command above.
- Merge PR 17 first. This branch then goes to `main`.
