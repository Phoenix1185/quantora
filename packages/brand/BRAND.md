# QUANTORA Brand System

This folder is the **single source of truth** for the QUANTORA identity. The Mini App, admin panel, Telegram bot artwork and README all read from it. `scripts/sync-brand.mjs` copies the fonts and raster assets into `apps/web/public` and generates the typed `BRAND` constant in `packages/core/src/generated/brand.ts`. Never hardcode a hex value in a surface; import from `BRAND` / `tokens.json`.

## Essence

QUANTORA is a Telegram-native AI agent companion. You farm QUANT rewards, complete tasks and grow your circle. The personality is calm, precise and quietly playful, like a well-run trading desk that never shouts.

## Palette

| Token | Hex | Use |
| --- | --- | --- |
| `ink` | `#081128` | Midnight-navy app background and icon background |
| `deep` | `#0D1834` | Raised page surfaces |
| `surface` | `#142142` | Cards |
| `surface2` | `#1C2D53` | Raised cards, inputs |
| `mint` | `#C4FF3D` | Signature lime: primary buttons, balances, positive states |
| `mintDeep` | `#7DBB25` | Gradient partner for lime and pressed states |
| `violet` | `#2E82FF` | Electric-blue AI/orbit accent and secondary highlights |
| `gold` | `#FFC95A` | Points rewards and task badges |
| `text` | `#F3F6FF` | Primary text on dark |
| `muted` | `#A4B1D0` | Secondary text |
| `danger` | `#FF5D7A` | Errors, destructive actions |

The Mini App uses a consistent dark navy theme, with lime for primary actions and electric blue for secondary highlights.

## Typography

Display and numbers use **Sora** (600–800). Body copy uses **Inter** (400–600). Both are variable fonts, self-hosted in `fonts/` and served from `/fonts/`. Numbers in balances and charts are tabular.

## Logo

The mark is a Q built from a ring, an inner lime dot and a tail, crossed by an electric-blue orbit ring. It must always keep that geometry and color order. Available files:

| File | Use |
| --- | --- |
| `assets/svg/logo-mark.svg` | Mark on dark surfaces |
| `assets/svg/logo.svg` / `png/logo-horizontal.png` | Horizontal lockup (dark surfaces) |
| `assets/svg/logo-mark-mono.svg` | Mark on light surfaces or single-color print |
| `png/banner.png` (1600×600) | README, GitHub social preview, bot welcome |
| `png/og-image.png` (1200×630) | Link previews (og:image) |
| `png/app-icon-1024/512/192.png`, `apple-touch-icon-180.png` | App icons, favicons |
| `png/bot-avatar-512.png` | @BotFather avatar for @aiquantora_bot |

Clear space around the mark is at least 25% of its height. Never stretch, recolor or add effects to the mark.

## Voice

Short, confident, specific. Example lines: "Build rewards while your agent works." / "Your circle grows, your rewards grow." Never promise money, returns or withdrawals: QUANT rewards are virtual and have no cash value.

## Regenerating artwork

`pnpm brand:render` re-renders every PNG from the SVG sources with headless Chromium (Python Playwright). After editing `tokens.json`, run `pnpm sync:brand` so the core constants and web assets match.
