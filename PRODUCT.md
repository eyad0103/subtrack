# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack
Vite + React + TypeScript (user-selected). Minimal deps: react-router-dom, recharts.

## Users
Individuals managing personal recurring subscriptions who want to track, understand, and control their recurring spend.

## Product Purpose
SubTrack helps users organize subscriptions, monitor recurring expenses, identify upcoming payments, and understand where their money goes. Success = users can see total commitments, upcoming charges, and spending patterns at a glance and keep records accurate.

## Positioning
A calm, premium, single-place view of recurring commitments with clear monthly/yearly impact and upcoming-payment awareness (not a bank aggregator; user-managed).

## Capabilities and Constraints
- Web app, local-first v1. Persistence: localStorage. No backend.
- Full CRUD for subscriptions; search/filter/sort; recurring payment calculations (monthly/yearly equivalents); calendar of upcoming payments; analytics.
- Freemium structure (no real payment processing): Free = up to 5 tracked subscriptions, basic dashboard, basic calendar. Pro = unlimited subscriptions, advanced analytics, data export, custom categories, multiple currencies, advanced reminders. Structure for future payment-provider integration.
- Realistic sample data on first load, clearly distinguished from user records.
- Currency preference; theme selection; data export/import/backup; notification preferences (UI-level).
- No fake payment processing. No secrets committed.

## Product Principles
- Clarity over clutter: every number and chart answers "what am I paying and when?"
- Premium restraint: calm, confident, trustworthy; no gimmicks.
- Honest by default: sample data labeled; calculations transparent.
- Solo-maintainable: small, modular, readable.

## Accessibility & Inclusion
Keyboard-navigable controls, visible focus, 4.5:1 text contrast, respects prefers-reduced-motion.
