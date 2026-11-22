# PrintNest Design System (Phase 1)

## Visual principles

- The public PrintNest landing page uses a white canvas and blue primary actions; its marketing styles are scoped so they do not leak into shop workflows.
- Keep customer-facing print, orders, services, shop, payment-history, QR, and profile pages light, clear, and phone-first.
- Where a dark admin surface is used, use the PrintNest midnight canvas with icy cyan and violet accents; reserve amber and rose for warnings and failures.
- Create depth with translucent glass panels, soft border highlights, ambient gradients, and restrained perspective on hero/product illustrations. Keep controls flat enough to remain clear and fast.
- Use Manrope for display and interface typography, system sans for body fallbacks, and a tabular monospace only for IDs, prices, and device diagnostics.
- Keep customer tasks short and thumb-friendly. Merchant and platform surfaces prioritize scanability, status, and dense information without horizontal scrolling on phones.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--nest-bg` | `#070b16` | Main canvas |
| `--nest-panel` | `rgba(17,27,52,.66)` | Glass surfaces |
| `--nest-panel-strong` | `rgba(13,21,42,.88)` | Dialogs/sidebars |
| `--nest-line` | `rgba(172,196,255,.16)` | Panel outlines |
| `--nest-muted` | `#a2afcb` | Secondary text |
| `--nest-cyan` | `#73eaff` | Primary interactive accent |
| `--nest-blue` | `#529fff` | Link/active accent |
| `--nest-violet` | `#a78bfa` | Secondary accent |
| Danger | `#fb7185` | Errors/destructive actions |
| Warning | `#fbbf24` | Offline/pending attention |
| Radius | `12 / 20 / 28px` | Control / card / hero |
| Motion | `160–280ms`, ease-out | Hover, focus, transitions |

Use a visible focus ring, semantic headings, button labels, and at least 44px touch targets. Honor `prefers-reduced-motion`; never rely on color alone for state. On narrow viewports collapse side navigation into a labeled menu and stack data cards and forms.

## Screen inventory and status

The main app provides the landing/auth pages, customer shop with quote/order/tracking, shop QR, service catalog, shop supplies, payment history/receipts, and profile, plus merchant overview, queue, pricing, services, QR, agent pairing, settings, live printer inventory, and order-based reports. The customer upload displays transfer progress. Features without backend support must be labeled unavailable and must not be simulated as saved data.

| Area | Required flows |
|---|---|
| Customer | QR shop; open/closed/offline; upload/validation/progress; print options/live quote; checkout; payment pending/success/failure; tracking; reprint/refund request. |
| Merchant | Onboarding; hours/holidays; prices; printer setup; queue/order detail; refund/reprint; staff; reports; QR; agent health. |
| Platform admin | Tenant/shop; order/payment; printer/agent health; support; audit; plans; feature flags. |

## Phase 1 exit checklist

- [x] Distinct visual system and documented tokens.
- [~] Core customer and merchant screens are in the main app. Refund/reprint request handling, staff management, dedicated onboarding, support cases, and full platform audit/feature-flag workflows remain incomplete.
- [x] Main screens use real local shop/order/device data; unsupported backend actions are labeled unavailable rather than presented as completed.
- [~] Representative desktop and emulated phone-width screens have been reviewed. Physical device checks and exhaustive per-screen QA remain outstanding.
