'use strict';

const DEFAULT_PREFS = {
  theme: 'light',
  view: 'cards',
  sort: 'updated_desc',
};

const ALLOWED_THEMES = new Set(['light', 'dark']);
const ALLOWED_VIEWS = new Set(['cards', 'table']);
const ALLOWED_SORTS = new Set(['updated_desc', 'acquired_desc', 'title_asc']);

function sanitizePrefs(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PREFS };
  }
  return {
    theme: ALLOWED_THEMES.has(raw.theme) ? raw.theme : DEFAULT_PREFS.theme,
    view: ALLOWED_VIEWS.has(raw.view) ? raw.view : DEFAULT_PREFS.view,
    sort: ALLOWED_SORTS.has(raw.sort) ? raw.sort : DEFAULT_PREFS.sort,
  };
}

function loadPreferences(req, res, next) {
  let parsed = null;
  try {
    const rawCookie = req.signedCookies?.tracker_prefs;
    if (typeof rawCookie === 'string' && rawCookie.length > 0) {
      parsed = JSON.parse(rawCookie);
    }
  } catch {
    parsed = null;
  }
  const prefs = sanitizePrefs(parsed);
  req.prefs = prefs;
  res.locals.prefs = prefs;
  next();
}

module.exports = {
  DEFAULT_PREFS,
  ALLOWED_THEMES,
  ALLOWED_VIEWS,
  ALLOWED_SORTS,
  sanitizePrefs,
  loadPreferences,
};