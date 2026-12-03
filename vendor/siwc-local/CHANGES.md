# Changes from upstream

This folder vendors `packages/local` (`@siwc/local`) from
https://github.com/openai/sign-in-with-chatgpt-devkit at the commit in
`UPSTREAM_COMMIT`, under the Sign-in with ChatGPT DevKit Noncommercial License
(see `LICENSE`). `@siwc/local` is not published to npm, so the app vendors it.

Files changed by the Revision Brief project:

- `src/types.ts`: `ResponseInputMessage.content` also accepts an array of
  `input_text` / `input_image` parts. Adds the optional
  `StreamResponseOptions.textFormat` (JSON schema output).
- `src/responses.ts`: validates the new content parts (images must be
  `data:image/...` URLs) and passes `textFormat` as `text.format`.
- `src/index.ts`: exports the two new types.

`dist/` is compiled from `src/` with `tsc -p .`.
