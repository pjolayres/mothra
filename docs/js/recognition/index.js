// Screenshot recognition: which app and screen is this, and what's on it?
//
// Each supported screen is a *profile* in ./profiles/. One app can have
// several profiles (e.g. Shopee "order list" and, later, Shopee "order
// details"). To add one, see .claude/skills/add-screenshot-format/SKILL.md.
//
// A profile is an object with:
//   id        unique "<app>.<format>" string, e.g. "shopee.order-list"
//   app       display name of the app, e.g. "Shopee"
//   format    display name of the screen, e.g. "Order list"
//   shop      (optional) key in shops.js, for per-shop settings
//   help      (optional) one line for the Scan screen: what gets filled in
//   detect(page)              → confidence 0..1 that the page is this screen
//   parse(page)               → findings (any shape the profile likes)
//   toDrafts(results, ctx)    → transaction drafts; results = [{ findings, page }]
//                               for every page recognised as this profile
//
// A page is { lines, width, height } (see lines.js). The highest detect()
// score wins if it reaches MIN_SCORE; otherwise the page is "unrecognized".

import shopeeOrderList from './profiles/shopee-order-list.js';
import paymentConfirmation from './profiles/payment-confirmation.js';
import unrecognized from './profiles/unrecognized.js';

// Order matters only for ties: earlier wins.
export const PROFILES = [shopeeOrderList, paymentConfirmation];
export const FALLBACK = unrecognized;
export const MIN_SCORE = 0.5;

export function profileById(id) {
  return [...PROFILES, FALLBACK].find((p) => p.id === id) || null;
}

export function profileLabel(p) {
  return p === FALLBACK ? p.format : `${p.app} · ${p.format}`;
}

/** Scores every profile for one page. Returns [{ profile, score }] best first. */
export function rank(page) {
  return PROFILES.map((profile) => ({ profile, score: safe(() => profile.detect(page), 0) }))
    .sort((a, b) => b.score - a.score);
}

/**
 * Picks a profile for each page and parses it.
 * @param {object[]} pages   [{ lines, width, height }]
 * @param {object} [forced]  { [pageIndex]: profileId } chosen by the user
 * @returns {{ profile, score, findings, error }[]}  one entry per page
 */
export function recognize(pages, forced = {}) {
  return pages.map((page, i) => {
    let profile = forced[i] ? profileById(forced[i]) : null;
    let score = null;
    if (!profile) {
      const best = rank(page)[0];
      profile = best && best.score >= MIN_SCORE ? best.profile : FALLBACK;
      score = best?.score ?? 0;
    }
    try {
      return { profile, score, findings: profile.parse(page), error: null };
    } catch (e) {
      return { profile: FALLBACK, score: 0, findings: FALLBACK.parse(page), error: `${profile.id}: ${e.message}` };
    }
  });
}

/**
 * Groups recognised pages by profile and asks each profile for drafts.
 * @param {ReturnType<typeof recognize>} recognized
 * @param {{ settings, ref, aliases, now }} ctx
 */
export function buildDrafts(recognized, ctx) {
  const groups = new Map();
  recognized.forEach((r, page) => {
    if (!r) return;
    if (!groups.has(r.profile)) groups.set(r.profile, []);
    groups.get(r.profile).push({ findings: r.findings, page });
  });
  const drafts = [];
  for (const p of [...PROFILES, FALLBACK]) {
    if (groups.has(p)) drafts.push(...p.toDrafts(groups.get(p), ctx));
  }
  return drafts;
}

function safe(fn, fallback) {
  try { return fn(); } catch { return fallback; }
}
