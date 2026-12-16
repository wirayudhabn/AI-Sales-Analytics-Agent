# Iris Chat UI

These rules apply only to `/iris-ai`. Do not change the appearance or behavior of
other pages when updating Iris Chat.

## Design tokens

- Use the semantic Iris color utilities mapped in `frontend/src/index.css`.
- Do not put color hex values in JSX, component styles, or chart configuration.
- Keep the existing Quicksand font.
- Use 15–16px for chat content, 14px for labels, and 12px for helper text.
- Use spacing values on a 4px grid.
- Use 8px radius for buttons and list items, 12px for cards, and 16px for
  message bubbles and the chat input.
- Use Lucide icons at 16px or 20px.

## Controls and layout

- Use the shadcn `Button` through the Iris-scoped `IrisButton` pattern.
- Ensure controls are at least 40px high on desktop and 44px on mobile.
- Keep messages, notices, and the input in one centered column with a maximum
  width of 768px.
- Preserve visible keyboard focus, accessible labels, disabled/loading states,
  reduced-motion support, and responsive drawer behavior.

## Content and states

- Use simple Indonesian UI copy. Use “Chat baru” and “Riwayat chat” consistently.
- Address the cafe owner as “kamu” in Iris responses and UI copy.
- Keep default, hover, focus, active, disabled, loading, empty, and error states
  visually consistent.
- Reuse Iris-scoped components for repeated patterns; do not change shared
  component defaults in a way that affects other pages.
- Do not change chat logic, API contracts, or usage-limit rules as part of UI work.

## Theme modes

- Do not introduce dark mode unless the application has an established dark
  theme to follow.
