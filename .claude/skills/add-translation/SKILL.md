---

name: add-translation
description: Add, rename or change ClinicFlow UI text in English and Portuguese (messages/en.json and messages/pt.json) so the i18n checks pass. Use whenever a component, page, server action or validation message shows new or changed text, since UI strings are never hardcoded.
---

# Adding or changing UI text

The app uses next-intl with the locale in the `cf_locale` cookie (no locale routes). Every string a user sees,
including form validation and server action errors, is a key in `messages/en.json` **and** `messages/pt.json`.

## Rules

- Never hardcode UI strings in `src` (labels, buttons, toasts, `aria-label`, placeholders, errors). Server
  actions return an `ActionResult` whose `error` / `fieldErrors` are message keys (e.g. `errors.required`), and
  zod schemas in `src/lib/validation.ts` use `errors.*` keys as their messages.
- Both files have exactly the same keys, no empty values, and the same `{placeholders}` in each value.
- Put the key in the namespace of its screen (`dashboard`, `patients`, `reports`, `settings`, `assistant`, ...);
  shared words go in `common`, errors in `errors`, native form messages in `validation`. Do not add a top-level
  namespace without a reason.
- English is en-US for US private practices (Title Case in the nav, US payment terms). Portuguese is pt-BR.
  Locale-specific facts (currency, time zone, Pix, CPF, phone format) come from `src/lib/locale.ts`, not text.
- Build sentences in the message with placeholders (`"{count} questions left this hour"`, or ICU
  `{count, plural, ...}` when wording changes with the number), never by concatenating strings in code.

## Steps

1. Add the key to both `messages/en.json` and `messages/pt.json`, in the same position.
2. Use it: `useTranslations("<namespace>")` in client components, `await getTranslations("<namespace>")` in
   server components and actions, then `t("key")` or `t("key", { count })`. Write keys as full literals
   (`"errors.email"`) where possible: `tests/i18n-messages.test.ts` scans `src` for key-shaped literals and fails
   on any that is missing in either language. Keys built at runtime (`t(\`methods.${m}\`)`) are not scanned, so
   check every value of the variable has a key.
3. When renaming or removing a key, search `src` for its old name and delete it from both files.
4. Run `npm run i18n:check` and `npx vitest run tests/i18n-messages.test.ts` (both are in `npm run verify`).
5. Look at the screen in both languages (`npm run dev`, switch the language in Settings, or on the landing page)
   and check long Portuguese text does not break the layout.
