/* FnTune i18n core — zero-build classic script. Catalogs are registered by client/locales/*.js. */
(function (global) {
  'use strict';

  const SUPPORTED = ['zh-CN', 'zh-TW', 'en-US'];
  const BASE = 'zh-CN';
  const MESSAGES = Object.create(null);
  let current = BASE;

  function has(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function define(locale, messages) {
    if (!SUPPORTED.includes(locale) || !messages || typeof messages !== 'object') return;
    MESSAGES[locale] ||= Object.create(null);
    Object.assign(MESSAGES[locale], messages);
  }

  function matchLanguage(tag) {
    const s = String(tag || '').trim().toLowerCase().replace(/_/g, '-');
    if (!s) return null;
    if (/^zh-(hant|tw|hk|mo)\b/.test(s) || s === 'zh-hant') return 'zh-TW';
    if (/^zh-(hans|cn|sg)\b/.test(s) || s === 'zh' || s === 'zh-hans') return 'zh-CN';
    if (/^en(?:-|$)/.test(s)) return 'en-US';
    return null;
  }

  function resolve(preference, systemLanguages) {
    if (SUPPORTED.includes(preference)) return preference;
    let list = systemLanguages;
    if (!list && typeof navigator !== 'undefined') {
      list = Array.isArray(navigator.languages) && navigator.languages.length ? navigator.languages : [navigator.language];
    }
    if (!Array.isArray(list)) list = list ? [list] : [];
    for (const tag of list) {
      const matched = matchLanguage(tag);
      if (matched) return matched;
    }
    return BASE;
  }

  function setLocale(locale) {
    current = SUPPORTED.includes(locale) ? locale : BASE;
    return current;
  }

  function lookup(locale, key) {
    const dict = MESSAGES[locale];
    return dict && has(dict, key) ? dict[key] : undefined;
  }

  function interpolate(message, params) {
    if (params == null) return message;
    return String(message).replace(/\{([a-zA-Z0-9_]+)\}/g, (whole, name) => (
      has(params, name) && params[name] !== undefined && params[name] !== null ? String(params[name]) : whole
    ));
  }

  function t(key, params) {
    let entry = lookup(current, key);
    if (entry === undefined) entry = lookup(BASE, key);
    if (entry === undefined) return key;
    if (entry && typeof entry === 'object') entry = entry.other ?? entry.one ?? Object.values(entry)[0];
    return interpolate(entry, params);
  }

  function tn(key, count, params) {
    let entry = lookup(current, key);
    if (entry === undefined) entry = lookup(BASE, key);
    if (entry === undefined) return key;
    let message;
    const values = Object.assign({}, params || {}, { count: number(count) });
    if (entry && typeof entry === 'object') {
      let category = 'other';
      try {
        category = new Intl.PluralRules(current).select(count);
      } catch (e) { /* keep other */ }
      message = entry[category] ?? entry.other ?? entry.one ?? entry.zero ?? Object.values(entry)[0];
    } else {
      message = entry;
    }
    return interpolate(message, values);
  }

  function number(n, options) {
    try { return new Intl.NumberFormat(current, options).format(n); }
    catch (e) { return String(n); }
  }

  function toDate(value) {
    if (value instanceof Date) return value;
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }

  function date(value, options) {
    const d = toDate(value);
    if (!d) return '';
    try { return new Intl.DateTimeFormat(current, options).format(d); }
    catch (e) { return d.toLocaleDateString(current); }
  }

  function time(value) {
    return date(value, { hour: '2-digit', minute: '2-digit' });
  }

  function dateTime(value) {
    return date(value, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function collator() {
    try { return new Intl.Collator(current); }
    catch (e) { return { compare: (a, b) => String(a).localeCompare(String(b)) }; }
  }

  function decodeWire(raw) {
    const text = String(raw || '');
    const prefix = 'fntune-i18n:';
    if (!text.startsWith(prefix)) return null;
    try {
      const parsed = JSON.parse(text.slice(prefix.length));
      if (parsed && typeof parsed.code === 'string') return parsed;
    } catch (e) { /* not a structured wire error */ }
    return null;
  }

  function formatError(code, params, detail) {
    const hasKey = lookup(current, code) !== undefined || lookup(BASE, code) !== undefined;
    if (!hasKey) return detail || code || '';
    const values = Object.assign({}, params || {});
    if (detail !== undefined && detail !== null && values.detail === undefined) values.detail = detail;
    return t(code, values);
  }

  function errorText(err) {
    if (err === undefined || err === null) return '';
    if (typeof err === 'object') {
      if (err.i18n && typeof err.i18n.code === 'string') {
        return formatError(err.i18n.code, err.i18n.params, err.i18n.detail) || err.message || '';
      }
      const rawObj = err.message !== undefined ? err.message : String(err);
      const wireObj = decodeWire(rawObj);
      if (wireObj) return formatError(wireObj.code, wireObj.params, wireObj.detail);
      return String(rawObj);
    }
    const raw = String(err);
    const wire = decodeWire(raw);
    if (wire) return formatError(wire.code, wire.params, wire.detail);
    return raw;
  }

  function makeError(code, params, detail) {
    const rawDetail = detail === undefined || detail === null ? '' : String(detail);
    const e = new Error(rawDetail || code);
    e.code = code;
    e.i18n = { code, params: params || {}, detail: rawDetail };
    return e;
  }

  function keys(locale) {
    return Object.keys(MESSAGES[locale] || {});
  }

  const api = {
    supported: SUPPORTED.slice(),
    base: BASE,
    define,
    resolve,
    setLocale,
    get locale() { return current; },
    t,
    tn,
    number,
    date,
    time,
    dateTime,
    collator,
    error: makeError,
    errorText,
    decodeWire,
    keys
  };

  global.I18N = api;
})(typeof window !== 'undefined' ? window : globalThis);
