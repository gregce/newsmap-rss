# Product

## Register

product

## Users

People who want an at-a-glance news wall they can leave running on a TV or
second monitor. Two contexts: (1) casual readers using the built-in Google News
editions, and (2) power users who wire up their own RSS/Atom feeds, grouped into
"boards", to watch specific sources. The primary task on any screen is *scan
headlines*; configuration is occasional and should get out of the way fast.

## Product Purpose

NewsMap.JS renders news headlines as a squarified treemap: colored blocks per
category/source, sized by recency. The custom-feed feature lets users visualize
their own feeds in that exact treemap. Success = a user can go from "I have a
site I read" to "its headlines are on my wall" in well under a minute, and the
config UI never makes them hunt for how to view what they just built.

## Brand Personality

Utilitarian, fast, unfussy. An information appliance, not a SaaS dashboard. The
chrome is dark so the colored headlines carry all the visual weight. Voice in UI
copy is plain and instructional ("Paste a site address", "View this board"), not
marketing.

## Anti-references

Not a heavy settings console with nested panels. Not a marketing surface (no
hero metrics, eyebrows, gradient text). Not glassmorphism. The config modal
should read like a focused tool panel (Raycast/Linear settings), not a webform.

## Design Principles

- **The task is scanning; config disappears.** The modal is a means to an end;
  optimize for getting back to the wall.
- **Earned familiarity.** Tabs, selects, color swatches behave exactly as users
  expect. No invented affordances for standard tasks.
- **One obvious next step.** Every state points at what to do next (create a
  board, add a feed, view it), so users never dead-end.
- **The headlines are the only color that matters.** Chrome stays neutral/dark;
  the accent is reserved for the current selection and primary actions.

## Accessibility & Inclusion

Dark UI; body/control text must hold ≥4.5:1 against the #222 panel. Tabs are
keyboard-navigable with proper roles/`aria-selected`. Respect
`prefers-reduced-motion` for any transitions. Feed colors are user-chosen, so
never rely on color alone to convey feed identity (always pair with the name).
