/* ==========================================================================
   ReadEase — script.js
   Adaptive Reading & Study Interface
   HCI & Computer Graphics — Project 28
   --------------------------------------------------------------------------
   This file is organised as small modules inside one IIFE so a student can
   follow it top to bottom. Each module exposes only the functions the rest of
   the application needs.

     Utils         – tiny helpers (formatting, escaping, dates, downloads)
     Validation    – checks and repairs everything that comes from storage
     Storage       – versioned localStorage adapter with backup + quota handling
     State         – the single in-memory application state
     Content       – sample documents, glossary and question banks
     Preferences   – themes, presets and the adaptive typography engine
     Reading       – document rendering, position and focus mode
     Library       – search, filters, cards and document actions
     Annotations   – highlights, notes and the notes view
     Glossary      – lookup popover, search and saved vocabulary
     Progress      – reading time, statistics and charts
     Quiz          – question flow, scoring and result history
     Speech        – Web Speech API controls
     Export        – Blob-based TXT/JSON downloads
     Navigation    – hash routing, roles and permissions
     Auth          – username/password sign-in, session and capability checks
     Studio        – admin content management
     Admin         – admin overview and account management
     Tests         – in-app automated test runner

   No frameworks, no build step, no network calls.
   ========================================================================== */
(function () {
  'use strict';

  /* ======================================================================
     0. CONSTANTS
     ====================================================================== */
  const APP = {
    name: 'ReadEase',
    version: '1.2.0',
    dataVersion: 4,
    storageKey: 'readease.v4',
    backupKey: 'readease.v4.backup',
    legacyKeys: ['readease.v3'],
    maxHistory: 30
  };

  // The three presets are intentionally separate: dyslexia-friendly and
  // low-vision needs overlap, but they are not the same thing.
  const PRESETS = {
    standard: {
      label: 'Standard',
      tagline: 'Balanced book typography',
      typography: {
        fontSize: 18,
        fontFamily: 'serif',
        lineHeight: 1.7,
        letterSpacing: 0,
        wordSpacing: 0,
        measure: 66,
        textColor: 'ink',
        bgColor: 'white'
      }
    },
    dyslexia: {
      label: 'Dyslexia-friendly',
      tagline: 'Generous spacing, shorter lines',
      typography: {
        fontSize: 19,
        fontFamily: 'legible',
        lineHeight: 2.05,
        letterSpacing: 0.045,
        wordSpacing: 0.16,
        measure: 56,
        textColor: 'ink',
        bgColor: 'cream'
      }
    },
    lowvision: {
      label: 'Low vision',
      tagline: 'Large, high-contrast text',
      typography: {
        fontSize: 26,
        fontFamily: 'sans',
        lineHeight: 1.85,
        letterSpacing: 0.015,
        wordSpacing: 0.06,
        measure: 52,
        textColor: 'ink',
        bgColor: 'white'
      }
    }
  };

  const FONT_FAMILIES = ['serif', 'sans', 'humanist', 'legible', 'mono'];
  const TEXT_COLORS = ['ink', 'slate', 'navy', 'forest', 'plum'];
  const BG_COLORS = ['white', 'cream', 'mint', 'sky', 'dark'];
  const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink'];
  const THEMES = ['light', 'dim', 'contrast'];
  const ROLES = {
    admin: {
      label: 'Admin',
      hint: 'Manage users, content, accessibility review and site-wide data.'
    },
    user: {
      label: 'User',
      hint: 'Read, highlight, take notes and track progress.'
    }
  };

  // The capability matrix is the single source of truth for action-level
  // permissions. Two roles are enough here: users study, while admins also
  // manage the workspace. Route visibility is declared separately on each
  // NAV_ITEMS entry, and both read the same role names so they cannot drift.
  const CAPABILITIES = {
    read: ['admin', 'user'],
    annotate: ['admin', 'user'],
    quiz: ['admin', 'user'],
    export: ['admin', 'user'],
    manageContent: ['admin'],
    reviewAccessibility: ['admin'],
    manageUsers: ['admin'],
    viewAudit: ['admin'],
    resetWorkspace: ['admin']
  };

  // Two seeded demo accounts. For this offline demonstration the passwords are
  // stored in plain text inside localStorage. That is only acceptable because
  // the app is a teaching prototype with no real accounts or server data; it
  // must never be presented as production-grade authentication.
  function seedUsers() {
    const now = new Date().toISOString();
    return [
      { id: 'user-admin', name: 'Nouman Ahmed', username: 'admin', password: 'admin123', role: 'admin', active: true, createdAt: now, lastLogin: null },
      { id: 'user-reader', name: 'Ayesha Malik', username: 'user', password: 'user123', role: 'user', active: true, createdAt: now, lastLogin: null }
    ];
  }

  const LIMITS = {
    fontSize: { min: 14, max: 40, step: 1 },
    lineHeight: { min: 1.2, max: 2.6, step: 0.1 },
    letterSpacing: { min: 0, max: 0.16, step: 0.01 },
    wordSpacing: { min: 0, max: 0.4, step: 0.02 },
    measure: { min: 38, max: 90, step: 2 },
    noteLength: 500,
    quizOptions: 4
  };

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  /* ======================================================================
     1. UTILS
     ====================================================================== */
  const Utils = {
    clamp(value, min, max) {
      const number = Number(value);
      if (!Number.isFinite(number)) return min;
      return Math.min(max, Math.max(min, number));
    },

    roundTo(value, step) {
      const decimals = String(step).includes('.') ? String(step).split('.')[1].length : 0;
      return Number(Number(value).toFixed(decimals));
    },

    uid(prefix) {
      return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    },

    /** Escape user and document text before inserting it into innerHTML. */
    esc(value) {
      return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    },

    normalizeSpace(value) {
      return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    },

    plural(count, one, many) {
      return count === 1 ? one : (many || one + 's');
    },

    /** 3725 → "1h 2m"; 42 → "42m" */
    formatDuration(seconds) {
      const total = Math.max(0, Math.round(Number(seconds) || 0));
      if (total < 60) return total === 0 ? '0m' : '<1m';
      const minutes = Math.round(total / 60);
      if (minutes < 60) return minutes + 'm';
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      return hours + 'h' + (rest ? ' ' + rest + 'm' : '');
    },

    formatMinutes(minutes) {
      const value = Math.max(0, Math.round(Number(minutes) || 0));
      return value + ' min';
    },

    todayKey() {
      return Utils.dayKey(new Date());
    },

    dayKey(date) {
      const d = new Date(date);
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return d.getFullYear() + '-' + month + '-' + day;
    },

    lastNDays(count) {
      const days = [];
      const today = new Date();
      for (let i = count - 1; i >= 0; i -= 1) {
        const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
        days.push({
          key: Utils.dayKey(date),
          label: date.toLocaleDateString(undefined, { weekday: 'short' }),
          fullLabel: date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
        });
      }
      return days;
    },

    formatDate(value, options) {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '—';
      return date.toLocaleDateString(undefined, options || { day: 'numeric', month: 'short', year: 'numeric' });
    },

    formatRelative(value) {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '—';
      const today = new Date();
      const sameDay = date.toDateString() === today.toDateString();
      if (sameDay) {
        return 'Today, ' + date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      }
      const yesterday = new Date(today);
      yesterday.setDate(today.getDate() - 1);
      if (date.toDateString() === yesterday.toDateString()) {
        return 'Yesterday, ' + date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      }
      return Utils.formatDate(date, { day: 'numeric', month: 'short' });
    },

    debounce(fn, wait) {
      let timer = null;
      return function debounced() {
        const args = arguments;
        const context = this;
        window.clearTimeout(timer);
        timer = window.setTimeout(function () {
          fn.apply(context, args);
        }, wait);
      };
    },

    deepClone(value) {
      return JSON.parse(JSON.stringify(value));
    },

    bytesLabel(bytes) {
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
      return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
    },

    safeJsonParse(text) {
      try {
        return { ok: true, value: JSON.parse(text) };
      } catch (error) {
        return { ok: false, error: error };
      }
    },

    /** Download a text file through the Blob API. Throws if blocked. */
    download(filename, content, mime) {
      const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1500);
    },

    slug(value) {
      return String(value || 'readease')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'readease';
    },

    /** Relative luminance and WCAG contrast ratio. */
    contrastRatio(hexA, hexB) {
      const lum = function (hex) {
        let clean = String(hex || '').replace('#', '');
        if (clean.length === 3) {
          clean = clean.split('').map(function (c) { return c + c; }).join('');
        }
        if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0;
        const channels = [0, 2, 4].map(function (index) {
          const value = parseInt(clean.slice(index, index + 2), 16) / 255;
          return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
      };
      const a = lum(hexA);
      const b = lum(hexB);
      const light = Math.max(a, b);
      const dark = Math.min(a, b);
      return (light + 0.05) / (dark + 0.05);
    },

    isHex(value) {
      return /^#[0-9a-fA-F]{6}$/.test(String(value || ''));
    }
  };

  /* ======================================================================
     2. VALIDATION
     ====================================================================== */
  const Validation = {
    typography(input, fallback) {
      const base = Object.assign({}, fallback || PRESETS.standard.typography);
      const raw = input && typeof input === 'object' ? input : {};
      const result = {};
      result.fontSize = Utils.clamp(raw.fontSize != null ? raw.fontSize : base.fontSize,
        LIMITS.fontSize.min, LIMITS.fontSize.max);
      result.lineHeight = Utils.clamp(raw.lineHeight != null ? raw.lineHeight : base.lineHeight,
        LIMITS.lineHeight.min, LIMITS.lineHeight.max);
      result.letterSpacing = Utils.clamp(raw.letterSpacing != null ? raw.letterSpacing : base.letterSpacing,
        LIMITS.letterSpacing.min, LIMITS.letterSpacing.max);
      result.wordSpacing = Utils.clamp(raw.wordSpacing != null ? raw.wordSpacing : base.wordSpacing,
        LIMITS.wordSpacing.min, LIMITS.wordSpacing.max);
      result.measure = Utils.clamp(raw.measure != null ? raw.measure : base.measure,
        LIMITS.measure.min, LIMITS.measure.max);
      result.fontFamily = FONT_FAMILIES.includes(raw.fontFamily) ? raw.fontFamily : base.fontFamily;
      result.textColor = TEXT_COLORS.includes(raw.textColor) ? raw.textColor : base.textColor;
      result.bgColor = BG_COLORS.includes(raw.bgColor) ? raw.bgColor : base.bgColor;
      return result;
    },

    question(raw, fallbackId) {
      if (!raw || typeof raw !== 'object') return null;
      const text = Utils.normalizeSpace(raw.q || raw.question || '').slice(0, 240);
      const options = Array.isArray(raw.options) ? raw.options.map(function (option) {
        return Utils.normalizeSpace(option).slice(0, 160);
      }) : [];
      if (!text || options.length < 2) return null;
      while (options.length < 4) options.push('—');
      const answer = Math.round(Utils.clamp(raw.answer, 0, options.length - 1));
      return {
        id: typeof raw.id === 'string' && raw.id ? raw.id : (fallbackId || Utils.uid('q')),
        q: text,
        options: options.slice(0, 4),
        answer: answer,
        explain: Utils.normalizeSpace(raw.explain || '').slice(0, 280)
      };
    },

    document(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const id = typeof raw.id === 'string' && raw.id ? raw.id : Utils.uid('doc');
      const title = Utils.normalizeSpace(raw.title || '').slice(0, 140);
      if (!title) return null;
      const blocks = Array.isArray(raw.blocks) ? raw.blocks : [];
      return {
        id: id,
        title: title,
        category: Utils.normalizeSpace(raw.category || 'General').slice(0, 40),
        description: Utils.normalizeSpace(raw.description || '').slice(0, 240),
        source: raw.source === 'custom' ? 'custom' : 'sample',
        minutes: Math.round(Utils.clamp(raw.minutes, 1, 90)),
        blocks: blocks.filter(function (block) {
          return block && typeof block === 'object' && typeof block.type === 'string';
        }).slice(0, 200)
      };
    },

    sanitize(raw) {
      const data = createDefaults();
      const messages = [];

      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { data: data, repaired: false, messages: ['No saved data was found. A fresh workspace was created.'] };
      }

      if (Number(raw.version) > APP.dataVersion) {
        return {
          data: data,
          repaired: false,
          incompatible: true,
          messages: ['Saved data comes from a newer version of ReadEase. It was left untouched; this tab is using a fresh temporary workspace.']
        };
      }

      // Preferences ------------------------------------------------------
      const prefs = raw.prefs && typeof raw.prefs === 'object' ? raw.prefs : {};
      data.prefs.theme = THEMES.includes(prefs.theme) ? prefs.theme : 'light';
      data.prefs.reducedMotion = prefs.reducedMotion === true;
      data.prefs.role = Object.prototype.hasOwnProperty.call(ROLES, prefs.role) ? prefs.role : 'user';
      data.prefs.defaultPreset = Object.prototype.hasOwnProperty.call(PRESETS, prefs.defaultPreset)
        ? prefs.defaultPreset : 'standard';
      data.prefs.activePreset = Object.prototype.hasOwnProperty.call(PRESETS, prefs.activePreset)
        ? prefs.activePreset : 'standard';
      data.prefs.typography = Validation.typography(prefs.typography, PRESETS[data.prefs.activePreset].typography);
      data.prefs.goalMinutes = Math.round(Utils.clamp(prefs.goalMinutes, 5, 240));
      data.prefs.hintDismissed = prefs.hintDismissed === true;
      const speech = prefs.speech && typeof prefs.speech === 'object' ? prefs.speech : {};
      data.prefs.speech = {
        rate: Utils.clamp(speech.rate != null ? speech.rate : 1, 0.5, 2),
        voice: typeof speech.voice === 'string' ? speech.voice.slice(0, 200) : ''
      };

      // Demo users, session and audit trail -------------------------------
      if (Array.isArray(raw.users)) {
        const seenUsers = {};
        const users = raw.users.filter(function (user) {
          if (!user || typeof user !== 'object') return false;
          if (typeof user.id !== 'string' || !user.id) return false;
          if (typeof user.name !== 'string' || !Utils.normalizeSpace(user.name)) return false;
          if (!Object.prototype.hasOwnProperty.call(ROLES, user.role)) return false;
          if (seenUsers[user.id]) return false;
          seenUsers[user.id] = true;
          return true;
        }).map(function (user) {
          return {
            id: user.id.slice(0, 60),
            name: Utils.normalizeSpace(user.name).slice(0, 80),
            username: typeof user.username === 'string'
              ? Utils.normalizeSpace(user.username).slice(0, 40) : '',
            password: typeof user.password === 'string' ? user.password.slice(0, 60) : '',
            role: user.role,
            active: user.active !== false,
            createdAt: typeof user.createdAt === 'string' ? user.createdAt : new Date().toISOString(),
            lastLogin: typeof user.lastLogin === 'string' ? user.lastLogin : null
          };
        });
        if (users.length) data.users = users;
      }
      // Never leave the workspace without an active admin: that would
      // make the management panel impossible to reach again. A recovery
      // admin is added instead of silently reactivating an account the
      // admin deliberately switched off.
      const activeAdmins = data.users.filter(function (user) {
        return user.role === 'admin' && user.active;
      });
      if (!activeAdmins.length) {
        const base = seedUsers()[0];
        let recoveryId = 'user-admin-recovery';
        let suffix = 1;
        while (data.users.some(function (user) { return user.id === recoveryId; })) {
          recoveryId = 'user-admin-recovery-' + suffix;
          suffix += 1;
        }
        data.users.push({
          id: recoveryId,
          name: base.name,
          username: recoveryId,
          password: base.password,
          role: 'admin',
          active: true,
          createdAt: new Date().toISOString(),
          lastLogin: null
        });
      }

      data.session = null;
      if (raw.session && typeof raw.session === 'object' && typeof raw.session.userId === 'string') {
        const signedIn = data.users.find(function (user) {
          return user.id === raw.session.userId && user.active;
        });
        if (signedIn) {
          data.session = {
            userId: signedIn.id,
            since: typeof raw.session.since === 'string' ? raw.session.since : new Date().toISOString()
          };
        }
      }

      if (Array.isArray(raw.auditLog)) {
        data.auditLog = raw.auditLog.filter(function (entry) {
          return entry && typeof entry === 'object' &&
            typeof entry.action === 'string' && entry.action.length > 0;
        }).map(function (entry) {
          return {
            id: typeof entry.id === 'string' && entry.id ? entry.id : Utils.uid('audit'),
            at: typeof entry.at === 'string' ? entry.at : new Date().toISOString(),
            actorId: typeof entry.actorId === 'string' ? entry.actorId : null,
            actorName: typeof entry.actorName === 'string' ? entry.actorName.slice(0, 80) : 'Unknown',
            action: entry.action.slice(0, 80),
            target: typeof entry.target === 'string' ? entry.target.slice(0, 120) : ''
          };
        }).slice(0, 200);
      }

      // Reading progress -------------------------------------------------
      if (raw.progress && typeof raw.progress === 'object' && !Array.isArray(raw.progress)) {
        Object.keys(raw.progress).forEach(function (docId) {
          const record = raw.progress[docId];
          if (!record || typeof record !== 'object') return;
          const sections = {};
          if (record.sections && typeof record.sections === 'object') {
            Object.keys(record.sections).forEach(function (key) {
              if (record.sections[key]) sections[key] = true;
            });
          }
          data.progress[docId] = {
            percent: Utils.clamp(record.percent, 0, 100),
            seconds: Utils.clamp(record.seconds, 0, 10000000),
            lastOpened: typeof record.lastOpened === 'string' ? record.lastOpened : null,
            sections: sections
          };
        });
      }

      // Daily activity for the charts ------------------------------------
      if (raw.activity && typeof raw.activity === 'object' && !Array.isArray(raw.activity)) {
        Object.keys(raw.activity).forEach(function (key) {
          if (/^\d{4}-\d{2}-\d{2}$/.test(key) && Number.isFinite(Number(raw.activity[key]))) {
            data.activity[key] = Math.max(0, Number(raw.activity[key]));
          }
        });
      }

      if (Array.isArray(raw.bookmarks)) {
        data.bookmarks = Array.from(new Set(raw.bookmarks.filter(function (id) {
          return typeof id === 'string' && id;
        })));
      }

      if (Array.isArray(raw.annotations)) {
        data.annotations = raw.annotations.filter(function (annotation) {
          return annotation && typeof annotation === 'object' &&
            typeof annotation.docId === 'string' &&
            typeof annotation.blockId === 'string' &&
            Utils.normalizeSpace(annotation.text).length > 0 &&
            Number.isFinite(Number(annotation.start)) &&
            Number(annotation.end) > Number(annotation.start) &&
            HIGHLIGHT_COLORS.includes(annotation.color);
        }).map(function (annotation) {
          return {
            id: typeof annotation.id === 'string' && annotation.id ? annotation.id : Utils.uid('ann'),
            docId: annotation.docId,
            blockId: annotation.blockId,
            start: Math.max(0, Math.round(Number(annotation.start))),
            end: Math.max(0, Math.round(Number(annotation.end))),
            text: String(annotation.text).slice(0, 1200),
            color: annotation.color,
            note: typeof annotation.note === 'string' ? annotation.note.slice(0, LIMITS.noteLength) : '',
            createdAt: typeof annotation.createdAt === 'string' ? annotation.createdAt : new Date().toISOString(),
            updatedAt: typeof annotation.updatedAt === 'string' ? annotation.updatedAt : null
          };
        });
      }

      if (Array.isArray(raw.vocabulary)) {
        const seen = {};
        data.vocabulary = raw.vocabulary.filter(function (entry) {
          if (!entry || typeof entry.term !== 'string') return false;
          const key = entry.term.toLowerCase();
          if (seen[key]) return false;
          seen[key] = true;
          return true;
        }).map(function (entry) {
          return {
            id: typeof entry.id === 'string' ? entry.id : Utils.uid('vocab'),
            term: String(entry.term).slice(0, 80),
            definition: String(entry.definition || '').slice(0, 500),
            category: String(entry.category || 'General').slice(0, 50),
            addedAt: typeof entry.addedAt === 'string' ? entry.addedAt : new Date().toISOString()
          };
        });
      }

      if (Array.isArray(raw.quizResults)) {
        data.quizResults = raw.quizResults.filter(function (result) {
          return result && typeof result.docId === 'string' && Number.isFinite(Number(result.total));
        }).map(function (result) {
          const total = Math.max(1, Math.round(Number(result.total)));
          return {
            id: typeof result.id === 'string' ? result.id : Utils.uid('res'),
            docId: result.docId,
            score: Math.round(Utils.clamp(result.score, 0, total)),
            total: total,
            date: typeof result.date === 'string' ? result.date : new Date().toISOString()
          };
        }).slice(-100);
      }

      if (Array.isArray(raw.history)) {
        data.history = raw.history.filter(function (entry) {
          return entry && typeof entry.docId === 'string';
        }).map(function (entry) {
          return {
            docId: entry.docId,
            at: typeof entry.at === 'string' ? entry.at : new Date().toISOString()
          };
        }).slice(0, APP.maxHistory);
      }

      if (Array.isArray(raw.customDocs)) {
        data.customDocs = raw.customDocs.map(function (doc) { return Validation.document(doc); })
          .filter(function (doc) { return doc !== null; });
      }

      if (Array.isArray(raw.glossary)) {
        data.customGlossary = raw.glossary.filter(function (entry) {
          return entry && typeof entry.term === 'string' && typeof entry.definition === 'string';
        }).map(function (entry) {
          return {
            id: typeof entry.id === 'string' ? entry.id : Utils.uid('g'),
            term: String(entry.term).slice(0, 60),
            definition: String(entry.definition).slice(0, 420),
            category: String(entry.category || 'General').slice(0, 40),
            example: String(entry.example || '').slice(0, 220)
          };
        });
      }

      if (raw.glossaryEdits && typeof raw.glossaryEdits === 'object' && !Array.isArray(raw.glossaryEdits)) {
        Object.keys(raw.glossaryEdits).forEach(function (id) {
          const entry = raw.glossaryEdits[id];
          if (entry && typeof entry === 'object' && typeof entry.term === 'string') {
            data.glossaryEdits[id] = {
              term: String(entry.term).slice(0, 60),
              definition: String(entry.definition || '').slice(0, 420),
              category: String(entry.category || 'General').slice(0, 40),
              example: String(entry.example || '').slice(0, 220)
            };
          }
        });
      }

      if (raw.customQuestions && typeof raw.customQuestions === 'object' && !Array.isArray(raw.customQuestions)) {
        Object.keys(raw.customQuestions).forEach(function (docId) {
          if (!Array.isArray(raw.customQuestions[docId])) return;
          data.customQuestions[docId] = raw.customQuestions[docId]
            .map(function (question) { return Validation.question(question); })
            .filter(function (question) { return question !== null; });
        });
      }

      if (raw.docEdits && typeof raw.docEdits === 'object' && !Array.isArray(raw.docEdits)) {
        Object.keys(raw.docEdits).forEach(function (id) {
          const edit = raw.docEdits[id];
          if (edit && typeof edit === 'object') {
            data.docEdits[id] = {
              title: Utils.normalizeSpace(edit.title || '').slice(0, 140),
              category: Utils.normalizeSpace(edit.category || '').slice(0, 40),
              description: Utils.normalizeSpace(edit.description || '').slice(0, 240),
              blocks: Array.isArray(edit.blocks) ? edit.blocks : []
            };
          }
        });
      }

      ['removedDocs', 'removedGlossary', 'removedQuestions'].forEach(function (key) {
        if (Array.isArray(raw[key])) {
          data[key] = raw[key].filter(function (id) { return typeof id === 'string'; });
        }
      });

      if (Array.isArray(raw.removedDocs)) {
        data.removedDocs = data.removedDocs.map(function (entry) {
          return typeof entry === 'string' ? entry : (entry && entry.id);
        }).filter(Boolean);
      }

      if (raw.presetOverrides && typeof raw.presetOverrides === 'object') {
        Object.keys(PRESETS).forEach(function (name) {
          if (raw.presetOverrides[name] && typeof raw.presetOverrides[name] === 'object') {
            data.presetOverrides[name] = Validation.typography(raw.presetOverrides[name], PRESETS[name].typography);
          }
        });
      }

      if (raw.reviewChecks && typeof raw.reviewChecks === 'object' && !Array.isArray(raw.reviewChecks)) {
        Object.keys(raw.reviewChecks).forEach(function (key) {
          const value = raw.reviewChecks[key];
          if (value && typeof value === 'object' && value.checked === true) {
            data.reviewChecks[key] = {
              checked: true,
              at: typeof value.at === 'string' ? value.at : null
            };
          }
        });
      }

      data.lastDocId = typeof raw.lastDocId === 'string' ? raw.lastDocId : null;
      data.createdAt = typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString();
      data.version = APP.dataVersion;

      if (raw.version !== APP.dataVersion) {
        messages.push('Saved data was upgraded to schema version ' + APP.dataVersion + '.');
      }
      return { data: data, repaired: messages.length > 0, messages: messages };
    },

    /** Used by the document form. Returns {ok, blocks, message}. */
    parseDocumentBody(text) {
      const body = String(text || '').replace(/\r\n/g, '\n').trim();
      if (body.length < 40) {
        return { ok: false, message: 'The document needs at least 40 characters of readable text.' };
      }
      if (body.length > 60000) {
        return { ok: false, message: 'The document is too long. Keep it below 60,000 characters.' };
      }
      const blocks = [];
      const sections = body.split(/\n\s*\n/);
      sections.forEach(function (section) {
        const lines = section.split('\n').map(function (line) { return line.trim(); }).filter(Boolean);
        if (!lines.length) return;
        if (lines[0].startsWith('## ')) {
          blocks.push({ type: 'h2', text: lines[0].slice(3).trim() });
          if (lines.length > 1) {
            blocks.push({ type: 'p', text: lines.slice(1).join(' ') });
          }
          return;
        }
        if (lines[0].startsWith('### ')) {
          blocks.push({ type: 'h3', text: lines[0].slice(4).trim() });
          if (lines.length > 1) {
            blocks.push({ type: 'p', text: lines.slice(1).join(' ') });
          }
          return;
        }
        if (lines.every(function (line) { return line.startsWith('- '); })) {
          blocks.push({ type: 'list', items: lines.map(function (line) { return line.slice(2).trim(); }) });
          return;
        }
        if (lines[0].startsWith('> ')) {
          blocks.push({ type: 'quote', text: lines.join(' ').replace(/^>\s*/, '') });
          return;
        }
        blocks.push({ type: 'p', text: lines.join(' ') });
      });
      if (!blocks.length) {
        return { ok: false, message: 'No readable blocks were found. Add at least one paragraph.' };
      }
      return { ok: true, blocks: blocks, message: '' };
    }
  };

  /* ======================================================================
     3. DEFAULTS + STORAGE
     ====================================================================== */
  function createDefaults() {
    return {
      version: APP.dataVersion,
      createdAt: new Date().toISOString(),
      prefs: {
        theme: 'light',
        reducedMotion: false,
        role: 'user',
        activePreset: 'standard',
        defaultPreset: 'standard',
        typography: Object.assign({}, PRESETS.standard.typography),
        speech: { rate: 1, voice: '' },
        goalMinutes: 20,
        hintDismissed: false
      },
      progress: {},
      activity: {},
      bookmarks: [],
      annotations: [],
      vocabulary: [],
      quizResults: [],
      history: [],
      customDocs: [],
      customQuestions: {},
      customGlossary: [],
      glossaryEdits: {},
      docEdits: {},
      removedDocs: [],
      removedGlossary: [],
      removedQuestions: [],
      presetOverrides: {},
      reviewChecks: {},
      lastDocId: null,
      users: seedUsers(),
      session: null,
      auditLog: []
    };
  }

  const Storage = {
    data: null,
    available: true,
    testMode: false,
    lastError: null,
    lastSaved: null,
    repairedMessages: [],
    loadNotice: null,

    defaults() {
      return createDefaults();
    },

    raw() {
      try {
        const value = window.localStorage.getItem(APP.storageKey);
        this.available = true;
        return value;
      } catch (error) {
        this.available = false;
        this.lastError = error;
        return null;
      }
    },

    /** The previous schema key, read once so an upgrade keeps existing data. */
    legacyRaw() {
      const keys = Array.isArray(APP.legacyKeys) ? APP.legacyKeys : [];
      for (let i = 0; i < keys.length; i += 1) {
        try {
          const value = window.localStorage.getItem(keys[i]);
          if (value) return value;
        } catch (error) {
          this.available = false;
          this.lastError = error;
        }
      }
      return null;
    },

    load() {
      const rawText = this.raw();
      if (!rawText) {
        const legacyText = this.legacyRaw();
        if (legacyText) {
          const migrated = Utils.safeJsonParse(legacyText);
          if (migrated.ok) {
            const upgraded = Validation.sanitize(migrated.value);
            this.data = upgraded.data;
            this.repairedMessages = ['Saved data was upgraded to schema version ' + APP.dataVersion + '.'];
            this.save();
            return this.data;
          }
        }
        this.data = createDefaults();
        this.save();
        return this.data;
      }

      const parsed = Utils.safeJsonParse(rawText);
      if (!parsed.ok) {
        this.backup(rawText);
        this.data = createDefaults();
        this.repairedMessages = ['The saved data was not valid JSON. A backup was kept and a fresh workspace was created.'];
        this.save();
        return this.data;
      }

      const result = Validation.sanitize(parsed.value);
      if (result.incompatible) {
        this.data = result.data;
        this.loadNotice = result.messages[0];
        return this.data;
      }
      if (result.repaired) {
        this.backup(rawText);
        this.repairedMessages = result.messages;
      }
      this.data = result.data;
      this.save();
      return this.data;
    },

    backup(rawText) {
      try {
        window.localStorage.setItem(APP.backupKey, rawText);
      } catch (error) {
        // A backup is best-effort; never block the app because of it.
        this.lastError = error;
      }
    },

    save(force) {
      if (this.testMode) return true;
      if (!this.data) return false;
      try {
        window.localStorage.setItem(APP.storageKey, JSON.stringify(this.data));
        this.available = true;
        this.lastError = null;
        this.lastSaved = new Date().toISOString();
        if (typeof this.onSave === 'function') this.onSave();
        return true;
      } catch (error) {
        this.available = false;
        this.lastError = error;
        if (typeof this.onError === 'function') this.onError(error);
        return false;
      }
    },

    snapshot() {
      return Utils.deepClone(this.data);
    },

    restoreSnapshot(snapshot) {
      this.data = snapshot;
      this.save();
    },

    sizeBytes() {
      try {
        const text = window.localStorage.getItem(APP.storageKey) || '';
        return text.length * 2;
      } catch (error) {
        return 0;
      }
    },

    clearAll() {
      try {
        const current = window.localStorage.getItem(APP.storageKey);
        if (current) window.localStorage.setItem(APP.backupKey, current);
        window.localStorage.removeItem(APP.storageKey);
      } catch (error) {
        this.lastError = error;
        return false;
      }
      this.data = createDefaults();
      this.save();
      return true;
    },

    restoreBackup() {
      try {
        const backup = window.localStorage.getItem(APP.backupKey);
        if (!backup) return { ok: false, message: 'No browser backup was found.' };
        const parsed = Utils.safeJsonParse(backup);
        if (!parsed.ok) return { ok: false, message: 'The browser backup is not valid JSON.' };
        const result = Validation.sanitize(parsed.value);
        this.data = result.data;
        this.save();
        return { ok: true, message: 'The previous browser backup was restored.' };
      } catch (error) {
        return { ok: false, message: 'The browser backup could not be restored.' };
      }
    }
  };

  /* ======================================================================
     4. STATE
     ====================================================================== */
  const State = {
    data: null,
    view: 'dashboard',
    currentDocId: null,
    selection: null,
    editingAnnotationId: null,
    quiz: null,
    speech: {
      supported: typeof window.speechSynthesis !== 'undefined' && typeof window.SpeechSynthesisUtterance !== 'undefined',
      speaking: false,
      paused: false,
      chunks: [],
      index: 0,
      utterance: null
    },
    testRunning: false,
    stats: null,
    charts: {},
    lastConfirm: null,
    glossaryFocus: null
  };

  /* ======================================================================
     5. CONTENT — curated documents, synthetic records, glossary, questions
     ====================================================================== */

  /** Build a self-contained SVG image as a data URI (works offline). */
  function svgImage(width, height, inner) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + ' ' + height + '" ' +
      'role="img" font-family="Segoe UI, Arial, sans-serif">' +
      '<rect width="' + width + '" height="' + height + '" rx="14" fill="#f7f3e9"/>' +
      inner + '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  const IMAGES = {
    comprehension: svgImage(760, 300,
      '<text x="40" y="46" font-size="17" font-weight="700" fill="#0e5c4e">Three levels of comprehension</text>' +
      '<rect x="40" y="70" width="680" height="52" rx="9" fill="#e3f0ec" stroke="#b9d8ce"/>' +
      '<text x="60" y="102" font-size="15" font-weight="600" fill="#191814">Literal — what the text says</text>' +
      '<rect x="40" y="136" width="680" height="52" rx="9" fill="#f7ebd6" stroke="#e3cba1"/>' +
      '<text x="60" y="168" font-size="15" font-weight="600" fill="#191814">Inferential — what the text implies</text>' +
      '<rect x="40" y="202" width="680" height="52" rx="9" fill="#e5eef8" stroke="#bdd2ea"/>' +
      '<text x="60" y="234" font-size="15" font-weight="600" fill="#191814">Evaluative — how far you trust and use it</text>'),

    typography: svgImage(760, 300,
      '<text x="40" y="44" font-size="17" font-weight="700" fill="#0e5c4e">Spacing changes the reading rhythm</text>' +
      '<rect x="40" y="66" width="330" height="196" rx="10" fill="#ffffff" stroke="#d8cfbd"/>' +
      '<text x="58" y="96" font-size="12" font-weight="700" fill="#686257">TIGHT</text>' +
      '<g font-family="Georgia, serif" font-size="16" fill="#191814">' +
      '<text x="58" y="126">The quick brown fox jumps over</text><text x="58" y="144">the lazy dog while the printer</text>' +
      '<text x="58" y="162">hums beside the window.</text><text x="58" y="180">Every line sits close to the next.</text>' +
      '<text x="58" y="198">The paragraph feels dense.</text></g>' +
      '<rect x="390" y="66" width="330" height="196" rx="10" fill="#ffffff" stroke="#d8cfbd"/>' +
      '<text x="408" y="96" font-size="12" font-weight="700" fill="#686257">GENEROUS</text>' +
      '<g font-family="Verdana, sans-serif" font-size="15" fill="#191814" letter-spacing="0.5">' +
      '<text x="408" y="130">The quick brown fox</text><text x="408" y="154">jumps over the lazy dog</text>' +
      '<text x="408" y="178">while the printer hums</text><text x="408" y="202">beside the window.</text>' +
      '<text x="408" y="226">Every line has room to breathe.</text></g>'),

    contrast: svgImage(760, 280,
      '<text x="40" y="44" font-size="17" font-weight="700" fill="#0e5c4e">Contrast ratio examples</text>' +
      '<rect x="40" y="70" width="210" height="160" rx="10" fill="#ffffff" stroke="#d8cfbd"/>' +
      '<text x="60" y="120" font-size="26" font-weight="700" fill="#1b1a17">21:1</text>' +
      '<text x="60" y="150" font-size="13" fill="#1b1a17">Black on white</text>' +
      '<text x="60" y="172" font-size="12" fill="#686257">Passes AA and AAA</text>' +
      '<rect x="275" y="70" width="210" height="160" rx="10" fill="#fff9ec" stroke="#d8cfbd"/>' +
      '<text x="295" y="120" font-size="26" font-weight="700" fill="#6b655a">5.1:1</text>' +
      '<text x="295" y="150" font-size="13" fill="#1b1a17">Muted grey on cream</text>' +
      '<text x="295" y="172" font-size="12" fill="#686257">Passes AA at this size</text>' +
      '<rect x="510" y="70" width="210" height="160" rx="10" fill="#ffffff" stroke="#d8cfbd"/>' +
      '<text x="530" y="120" font-size="26" font-weight="700" fill="#b9b2a5">1.9:1</text>' +
      '<text x="530" y="150" font-size="13" fill="#b9b2a5">Pale grey on white</text>' +
      '<text x="530" y="172" font-size="12" fill="#686257">Fails normal text</text>'),

    load: svgImage(760, 300,
      '<text x="40" y="44" font-size="17" font-weight="700" fill="#0e5c4e">Three sources of cognitive load</text>' +
      '<circle cx="380" cy="176" r="66" fill="#e3f0ec" stroke="#0e5c4e" stroke-width="2"/>' +
      '<text x="380" y="170" text-anchor="middle" font-size="14" font-weight="700" fill="#191814">Working</text>' +
      '<text x="380" y="188" text-anchor="middle" font-size="14" font-weight="700" fill="#191814">memory</text>' +
      '<rect x="40" y="92" width="190" height="56" rx="9" fill="#f7ebd6" stroke="#d9bd8d"/>' +
      '<text x="135" y="116" text-anchor="middle" font-size="13" font-weight="700" fill="#191814">Intrinsic</text>' +
      '<text x="135" y="134" text-anchor="middle" font-size="11" fill="#5a5346">the task itself</text>' +
      '<rect x="40" y="204" width="190" height="56" rx="9" fill="#fbe9e5" stroke="#e0b3a9"/>' +
      '<text x="135" y="228" text-anchor="middle" font-size="13" font-weight="700" fill="#191814">Extraneous</text>' +
      '<text x="135" y="246" text-anchor="middle" font-size="11" fill="#5a5346">the interface</text>' +
      '<rect x="530" y="148" width="190" height="56" rx="9" fill="#e5eef8" stroke="#b8cfe7"/>' +
      '<text x="625" y="172" text-anchor="middle" font-size="13" font-weight="700" fill="#191814">Germane</text>' +
      '<text x="625" y="190" text-anchor="middle" font-size="11" fill="#5a5346">useful effort</text>' +
      '<path d="M232 120 L310 158" stroke="#b9b2a5" stroke-width="2"/>' +
      '<path d="M232 232 L310 196" stroke="#b9b2a5" stroke-width="2"/>' +
      '<path d="M528 176 L452 176" stroke="#b9b2a5" stroke-width="2"/>'),

    forgetting: svgImage(760, 300,
      '<text x="40" y="44" font-size="17" font-weight="700" fill="#0e5c4e">Forgetting and review</text>' +
      '<path d="M60 70 V250 H720" stroke="#b9b2a5" stroke-width="1.5"/>' +
      '<path d="M60 92 C170 150, 240 200, 380 218 C500 232, 620 238, 720 242" stroke="#9f2d1d" stroke-width="3" fill="none"/>' +
      '<text x="86" y="86" font-size="12" fill="#9f2d1d">first learning</text>' +
      '<path d="M180 70 V230" stroke="#d8cfbd" stroke-dasharray="4 4"/>' +
      '<path d="M300 70 V234" stroke="#d8cfbd" stroke-dasharray="4 4"/>' +
      '<path d="M450 70 V238" stroke="#d8cfbd" stroke-dasharray="4 4"/>' +
      '<circle cx="180" cy="150" r="5" fill="#0e5c4e"/><circle cx="300" cy="196" r="5" fill="#0e5c4e"/><circle cx="450" cy="222" r="5" fill="#0e5c4e"/>' +
      '<text x="180" y="262" text-anchor="middle" font-size="11" fill="#5a5346">review 1</text>' +
      '<text x="300" y="262" text-anchor="middle" font-size="11" fill="#5a5346">review 2</text>' +
      '<text x="450" y="262" text-anchor="middle" font-size="11" fill="#5a5346">review 3</text>' +
      '<text x="708" y="278" font-size="11" fill="#5a5346">time</text>'),

    measure: svgImage(760, 260,
      '<text x="40" y="42" font-size="17" font-weight="700" fill="#0e5c4e">Line length and eye returns</text>' +
      '<rect x="40" y="66" width="320" height="150" rx="10" fill="#ffffff" stroke="#d8cfbd"/>' +
      '<text x="58" y="94" font-size="12" font-weight="700" fill="#686257">TOO WIDE</text>' +
      '<g fill="#b9b2a5"><rect x="58" y="110" width="284" height="7" rx="3"/><rect x="58" y="126" width="284" height="7" rx="3"/>' +
      '<rect x="58" y="142" width="284" height="7" rx="3"/><rect x="58" y="158" width="284" height="7" rx="3"/>' +
      '<rect x="58" y="174" width="284" height="7" rx="3"/><rect x="58" y="190" width="200" height="7" rx="3"/></g>' +
      '<rect x="400" y="66" width="320" height="150" rx="10" fill="#ffffff" stroke="#d8cfbd"/>' +
      '<text x="418" y="94" font-size="12" font-weight="700" fill="#686257">COMFORTABLE</text>' +
      '<g fill="#0e5c4e" opacity="0.45"><rect x="418" y="110" width="196" height="7" rx="3"/><rect x="418" y="126" width="196" height="7" rx="3"/>' +
      '<rect x="418" y="142" width="196" height="7" rx="3"/><rect x="418" y="158" width="196" height="7" rx="3"/>' +
      '<rect x="418" y="174" width="196" height="7" rx="3"/><rect x="418" y="190" width="140" height="7" rx="3"/></g>' +
      '<path d="M630 116 C660 140, 660 168, 630 190" stroke="#92560d" stroke-width="2" fill="none"/>' +
      '<text x="560" y="238" font-size="11" fill="#5a5346">shorter measure = fewer long eye returns</text>')
  };

  const CURATED_DOCS = [
    {
      id: 'doc_comprehension',
      title: 'The Science of Reading Comprehension',
      category: 'Learning Science',
      description: 'Why understanding is an active process, the three levels of comprehension, and the study strategies that survive scrutiny.',
      source: 'sample',
      minutes: 8,
      cover: 'images/comprehension.jpg',
      coverAlt: 'Open books and a handwritten notebook on a library table, suggesting active study and note-taking.',
      blocks: [
        { type: 'p', text: 'Reading feels effortless when the text matches our skills and the page matches our eyes. It becomes tiring when either the language or the layout asks for extra work. Comprehension sits between those two forces: it is what happens when words, knowledge and attention meet.' },
        { type: 'h2', text: 'Reading is active construction' },
        { type: 'p', text: 'A reader is not a camera. We build meaning by connecting new sentences to what we already know, predicting what comes next, and checking whether the result still makes sense. When a sentence surprises us, a good reader slows down and repairs the model instead of pushing on.' },
        { type: 'p', text: 'This is why two people can read the same page and leave with different understandings. Prior knowledge, vocabulary, purpose and fatigue all shape the result. A study interface cannot supply missing knowledge, but it can reduce unnecessary friction so attention goes to meaning rather than to decoding the layout.' },
        { type: 'h2', text: 'Three levels of comprehension' },
        { type: 'list', items: [
          'Literal comprehension: what the text states directly, such as a definition or a date.',
          'Inferential comprehension: what the text implies but does not say, such as a cause or an attitude.',
          'Evaluative comprehension: how credible, useful or persuasive the text is for a particular purpose.'
        ] },
        { type: 'table', caption: 'Comprehension levels at a glance', headers: ['Level', 'Question to ask', 'Study example'], rows: [
          ['Literal', 'What does it say?', 'Recall the three levels from memory.'],
          ['Inferential', 'What follows from it?', 'Explain why spacing might help a tired reader.'],
          ['Evaluative', 'How far do I trust it?', 'Decide whether a claim is supported by evidence.']
        ] },
        { type: 'img', src: IMAGES.comprehension, alt: 'Diagram with three stacked bars labelled literal, inferential and evaluative comprehension, showing increasing depth of interpretation.' },
        { type: 'h2', text: 'Strategies that carry their weight' },
        { type: 'p', text: 'Most study advice is a mixture of useful technique and folklore. The following activities have a clear mechanism: they force the reader to retrieve or reorganise meaning rather than simply move their eyes across the page.' },
        { type: 'list', items: [
          'Activate prior knowledge before reading, even with a two-minute brainstorm.',
          'Self-explain each section: say what it means in your own words.',
          'Write a short summary from memory, then check it against the text.',
          'Space review sessions instead of rereading everything the night before.',
          'Ask what would change your mind about the main claim.'
        ] },
        { type: 'quote', text: 'A reader who notices confusion can repair it. A reader who only notices completion has no signal to repair anything.' },
        { type: 'h2', text: 'Measuring understanding without guessing' },
        { type: 'p', text: 'A quiz can provide useful feedback, but only when the questions ask for meaning rather than surface wording. It should also explain the correct answer so a wrong response becomes a learning event instead of a dead end.' },
        { type: 'p', text: 'No single quiz proves understanding. Use results as one small signal, combine them with summaries and discussion, and treat confidence as a claim to be checked rather than a fact.' }
      ],
      quiz: [
        { id: 'q_comp_1', q: 'What does the chapter say a reader does when a sentence surprises them?', options: ['Skips it and keeps reading', 'Slows down and repairs their understanding', 'Memorises the exact wording', 'Stops reading permanently'], answer: 1, explain: 'The text describes comprehension as active construction, so a surprise prompts a check and a repair.' },
        { id: 'q_comp_2', q: 'Which is an example of inferential comprehension?', options: ['Recalling a date from the text', 'Working out a cause the text only implies', 'Judging whether the source is credible', 'Copying a definition word for word'], answer: 1, explain: 'Inference goes beyond what is stated directly; evaluation judges credibility.' },
        { id: 'q_comp_3', q: 'Why does the chapter recommend summarising from memory?', options: ['It makes the page look shorter', 'It forces retrieval and reorganising of meaning', 'It replaces the need to read', 'It guarantees a perfect quiz score'], answer: 1, explain: 'Retrieval plus reorganisation is the mechanism, not appearance or guarantees.' },
        { id: 'q_comp_4', q: 'How should quiz results be treated?', options: ['As proof of complete mastery', 'As one small signal among several', 'As irrelevant to study', 'As a substitute for feedback'], answer: 1, explain: 'The chapter frames quizzes as one signal, with explanation and other evidence still needed.' }
      ]
    },
    {
      id: 'doc_dyslexia',
      title: 'Designing for Dyslexia: Typography That Helps',
      category: 'Accessibility',
      description: 'What typography can and cannot do for dyslexic readers, with practical ranges for spacing, measure and alignment.',
      source: 'sample',
      minutes: 9,
      cover: 'images/dyslexia.jpg',
      coverAlt: 'A blank notebook page with a pencil resting on it, ready for writing and typographic practice.',
      blocks: [
        { type: 'p', text: 'Dyslexia is a difference in word reading and spelling that affects a substantial minority of readers. It is not a measure of intelligence, effort or taste. Typography cannot remove the difference, but it can remove avoidable friction.' },
        { type: 'h2', text: 'What the research supports' },
        { type: 'p', text: 'There is no single typeface proven to "fix" dyslexia. Claims for special fonts are often stronger than the evidence. What does help many readers is a combination of adequate size, generous line spacing, slightly wider letter and word spacing, and a line length that does not demand long eye returns.' },
        { type: 'table', caption: 'Typographic settings worth testing with readers', headers: ['Setting', 'Practical starting range', 'Why it may help'], rows: [
          ['Font size', '18–22 px for body text', 'Reduces effort in letter recognition.'],
          ['Line spacing', '1.6–2.0', 'Keeps lines visually separate.'],
          ['Letter spacing', '0.02–0.06 em', 'Limits letters crowding together.'],
          ['Word spacing', '0.10–0.20 em', 'Makes word boundaries clearer.'],
          ['Measure', '50–70 characters', 'Shortens the return sweep between lines.'],
          ['Alignment', 'Left aligned, ragged right', 'Avoids uneven gaps in justified text.']
        ] },
        { type: 'img', src: IMAGES.typography, alt: 'Side-by-side sample paragraphs. The tight version is dense; the generous version uses larger spacing and fewer words per line.' },
        { type: 'h2', text: 'Beyond typefaces' },
        { type: 'list', items: [
          'Use real headings so structure is visible before reading begins.',
          'Avoid long passages in italics, all capitals or very light weights.',
          'Keep contrast strong but avoid pure black on pure white if it feels harsh; cream is a common alternative.',
          'Do not justify body text and do not centre long paragraphs.',
          'Let readers change the settings and remember their choice.'
        ] },
        { type: 'p', text: 'Controls matter as much as defaults. A preset is a starting point, not a prescription. The reader should be able to adjust size, spacing and colour, compare the result immediately, and return to the default without hunting through menus.' },
        { type: 'h2', text: 'A note on honesty' },
        { type: 'p', text: 'ReadEase describes this preset as "dyslexia-friendly" because it follows commonly recommended adjustments. It does not diagnose dyslexia, and it cannot promise that every dyslexic reader will prefer it. Individual preference varies, which is exactly why the settings are adjustable.' },
        { type: 'quote', text: 'Accessible typography is not a special style for a special group. It is ordinary text with the unnecessary obstacles removed.' }
      ],
      quiz: [
        { id: 'q_dys_1', q: 'What does the chapter say about special "dyslexia fonts"?', options: ['They cure dyslexia', 'Evidence for one superior font is weaker than marketing claims', 'They are required by WCAG', 'They should replace all other fonts'], answer: 1, explain: 'The chapter explicitly warns that no single typeface is proven to fix dyslexia.' },
        { id: 'q_dys_2', q: 'Which combination is recommended for body text?', options: ['Justified text with tight leading', 'Left-aligned text with generous leading and a moderate measure', 'All capitals for clarity', 'Light grey text on white'], answer: 1, explain: 'Ragged-right alignment, generous leading and a moderate measure reduce friction.' },
        { id: 'q_dys_3', q: 'Why should reading settings be adjustable?', options: ['Because defaults are always wrong', 'Because individual preference varies', 'To make the interface look busier', 'To avoid writing documentation'], answer: 1, explain: 'A preset is a starting point; readers differ and should stay in control.' },
        { id: 'q_dys_4', q: 'Which claim would be honest for ReadEase to make?', options: ['This preset treats dyslexia', 'This preset follows commonly recommended adjustments', 'This preset is clinically validated', 'This preset replaces a specialist assessment'], answer: 1, explain: 'The app offers comfort and preference, not diagnosis or treatment.' }
      ]
    },
    {
      id: 'doc_contrast',
      title: 'Contrast, Colour and the Low-Vision Reader',
      category: 'Accessibility',
      description: 'How contrast ratios work, why colour alone fails, and a practical checklist for low-vision reading experiences.',
      source: 'sample',
      minutes: 7,
      cover: 'images/contrast.jpg',
      coverAlt: 'A pair of reading glasses resting on a closed book in bright, high-key light.',
      blocks: [
        { type: 'p', text: 'Low vision covers a wide range of experience: reduced acuity, patchy visual fields, sensitivity to glare, or difficulty distinguishing similar colours. A single "large text" switch helps some readers and does little for others. Good design offers several levers and keeps the result usable.' },
        { type: 'h2', text: 'Why contrast is measurable' },
        { type: 'p', text: 'Contrast ratio compares the relative luminance of foreground and background. It ranges from 1:1 (identical) to 21:1 (black on white). WCAG 2.2 sets 4.5:1 for normal text at AA and 7:1 at AAA; large text, roughly 18.66 px bold or 24 px regular, may use 3:1 at AA.' },
        { type: 'table', caption: 'Contrast thresholds used in this project', headers: ['Text type', 'AA minimum', 'AAA minimum'], rows: [
          ['Normal body text', '4.5:1', '7:1'],
          ['Large text (24 px regular)', '3:1', '4.5:1'],
          ['Interface icons and borders', '3:1', 'Not specified'],
          ['Disabled controls', 'Exempt, but should still be recognisable', '—']
        ] },
        { type: 'img', src: IMAGES.contrast, alt: 'Three contrast samples labelled 21 to 1, 5.1 to 1 and 1.9 to 1. The last pale sample is marked as failing normal text.' },
        { type: 'h2', text: 'Colour is not the only channel' },
        { type: 'list', items: [
          'Links should be underlined, not identified only by a different hue.',
          'Status should include a word or icon as well as a colour.',
          'Charts need a summary sentence and a data table.',
          'Highlight colours need labels in the notes list.',
          'Error messages should say what happened and what to do next.'
        ] },
        { type: 'p', text: 'Roughly one in twelve men and one in two hundred women experience some form of colour vision deficiency. Red and green pairs are a common failure point. Luminance contrast is more reliable than hue contrast, but neither replaces a text label.' },
        { type: 'h2', text: 'A practical low-vision checklist' },
        { type: 'list', items: [
          'Test the layout at 200% and 400% zoom; never disable browser zoom.',
          'Keep controls at least 44 by 44 pixels on touch screens.',
          'Make focus visible with a strong outline, not a subtle colour shift.',
          'Check dark and light themes separately rather than assuming one works for both.',
          'Allow text to grow without clipping or overlapping other content.',
          'Prefer a calm, glare-free background over pure white for long reading.'
        ] },
        { type: 'quote', text: 'Large text is not automatically readable text. Size, contrast, spacing and line length work as a system.' },
        { type: 'p', text: 'ReadEase exposes contrast ratios beside the reading presets so a reviewer can see the trade-off rather than guess. The numbers are a check, not a guarantee: real readers still decide whether a page feels comfortable.' }
      ],
      quiz: [
        { id: 'q_con_1', q: 'What is the WCAG AA minimum contrast ratio for normal body text?', options: ['2:1', '3:1', '4.5:1', '7:1'], answer: 2, explain: 'AA requires 4.5:1 for normal text; 3:1 applies to large text.' },
        { id: 'q_con_2', q: 'Which practice avoids relying on colour alone?', options: ['Underlining links as well as colouring them', 'Using red for all errors without text', 'Removing focus outlines', 'Encoding chart values only as bar colours'], answer: 0, explain: 'Underlines add a non-colour cue that survives colour vision deficiency.' },
        { id: 'q_con_3', q: 'Why is 400% zoom testing important?', options: ['It checks whether content reflows without loss', 'It makes the page faster', 'It proves the design is modern', 'It replaces screen-reader testing'], answer: 0, explain: 'Zoom testing reveals clipping and horizontal scrolling at high magnification.' },
        { id: 'q_con_4', q: 'What is the chapter’s view of large text?', options: ['Large text alone guarantees readability', 'Size must work with contrast, spacing and measure', 'Large text is only for mobile', 'Large text should hide controls'], answer: 1, explain: 'The quote states that size is one part of a system, not a complete solution.' }
      ]
    },
    {
      id: 'doc_cognitive',
      title: 'Cognitive Load and Interface Design',
      category: 'HCI',
      description: 'Intrinsic, extraneous and germane load — and how to remove interface effort without removing useful challenge.',
      source: 'sample',
      minutes: 8,
      cover: 'images/cognitive.jpg',
      coverAlt: 'Two blank sticky notes on a plain wall, a simple planning aid that reduces visual clutter.',
      blocks: [
        { type: 'p', text: 'Working memory is small and temporary. It holds the pieces we are currently manipulating, not everything we know. Interface design matters because every unnecessary decision, label or animation competes for that limited space.' },
        { type: 'h2', text: 'Three kinds of load' },
        { type: 'table', caption: 'Cognitive load in a learning interface', headers: ['Type', 'Source', 'Design response'], rows: [
          ['Intrinsic', 'The difficulty of the subject itself', 'Sequence ideas, provide worked examples, allow pacing.'],
          ['Extraneous', 'Effort caused by poor presentation', 'Remove decoration, clarify labels, keep placement stable.'],
          ['Germane', 'Productive effort that builds understanding', 'Encourage retrieval, comparison and explanation.']
        ] },
        { type: 'img', src: IMAGES.load, alt: 'Diagram of working memory receiving intrinsic load from the task, extraneous load from the interface, and germane effort that supports learning.' },
        { type: 'p', text: 'The categories are not always cleanly separable. A diagram can be intrinsic to understanding a process, while a decorative icon is almost always extraneous. The practical question is whether an element helps the current task or merely fills space.' },
        { type: 'h2', text: 'Reducing extraneous load' },
        { type: 'list', items: [
          'Keep navigation in the same place and use the same words for the same actions.',
          'Show settings next to the content they affect, so the result is visible immediately.',
          'Use progressive disclosure for advanced options instead of hiding everything.',
          'Prefer recognition: show the current preset and its values rather than asking readers to remember them.',
          'Remove competing calls to action from the reading surface.',
          'Provide feedback in place, not in a distant corner.'
        ] },
        { type: 'p', text: 'Removing load is not the same as making everything easy. Learning requires effort. The aim is to protect the useful effort — retrieving an idea, comparing two explanations, solving a problem — by removing the irrelevant effort of finding a button or decoding a low-contrast label.' },
        { type: 'h2', text: 'Measuring load responsibly' },
        { type: 'p', text: 'Task time, error counts and self-report instruments such as NASA-TLX can all provide signals, but none is a mind reader. A short questionnaire after a realistic task is more useful than asking "does this look clean?" A/B comparisons should use the same content and the same task.' },
        { type: 'quote', text: 'Good interfaces do not make thinking disappear. They make sure the thinking is about the thing the learner came to learn.' }
      ],
      quiz: [
        { id: 'q_cog_1', q: 'Which kind of load comes from poor presentation rather than the subject?', options: ['Intrinsic', 'Extraneous', 'Germane', 'Semantic'], answer: 1, explain: 'Extraneous load is effort caused by the interface or materials, not the task itself.' },
        { id: 'q_cog_2', q: 'What is the goal of reducing extraneous load?', options: ['Make all learning effortless', 'Protect productive effort by removing irrelevant effort', 'Remove all text from the interface', 'Increase the number of choices'], answer: 1, explain: 'Useful challenge remains; only irrelevant friction is removed.' },
        { id: 'q_cog_3', q: 'Why is placing settings next to the content helpful?', options: ['It increases extraneous load', 'It makes the effect of each change immediately visible', 'It hides advanced options forever', 'It removes the need for labels'], answer: 1, explain: 'Immediate, local feedback supports recognition and reduces mental bookkeeping.' },
        { id: 'q_cog_4', q: 'Which is a responsible way to study cognitive load?', options: ['Assume a clean look proves low load', 'Use task measures and self-report as complementary signals', 'Ignore error counts', 'Ask only whether participants liked the colours'], answer: 1, explain: 'No single measure captures load; combining signals is more honest.' }
      ]
    },
    {
      id: 'doc_memory',
      title: 'How Memory Shapes Study Habits',
      category: 'Cognitive Science',
      description: 'Encoding, storage and retrieval, plus spaced review, retrieval practice and the limits of memory advice.',
      source: 'sample',
      minutes: 10,
      cover: 'images/memory.jpg',
      coverAlt: 'Handwritten study notes, index cards and pens arranged around a laptop.',
      blocks: [
        { type: 'p', text: 'Memory is not a recording. It is a set of processes that encode, store and reconstruct information. Each process can fail, and each can be supported by different study habits. Confusing familiarity with learning is one of the most common study errors.' },
        { type: 'h2', text: 'Three processes, three failure points' },
        { type: 'p', text: 'Encoding depends on attention and meaning. Storage depends on consolidation over time, including sleep. Retrieval depends on cues and practice. Rereading a page mostly strengthens familiarity; it does not reliably strengthen the ability to recall the idea later without the page.' },
        { type: 'table', caption: 'A four-week spaced review plan', headers: ['Week', 'New material', 'Review'], rows: [
          ['1', 'Read and summarise section A', 'Recall A from memory after one day'],
          ['2', 'Read section B', 'Recall A after one week, then B after one day'],
          ['3', 'Read section C', 'Mix A, B and C questions'],
          ['4', 'Apply ideas to a new example', 'Retrieve all three sections without notes']
        ] },
        { type: 'img', src: IMAGES.forgetting, alt: 'Line chart showing memory declining after first learning, with three review points slowing the decline.' },
        { type: 'h2', text: 'Retrieval practice beats rereading' },
        { type: 'p', text: 'Trying to remember something and failing is informative when feedback follows. The effort of retrieval strengthens the route to the memory and reveals gaps that rereading hides. Short, low-stakes quizzes are useful for this reason.' },
        { type: 'list', items: [
          'Close the book and write what you remember before checking.',
          'Use questions that ask for explanation, not just recognition.',
          'Space reviews across days rather than massing them into one session.',
          'Interleave related topics so you practise choosing the right approach.',
          'Read the explanation for wrong answers instead of only noting the score.'
        ] },
        { type: 'p', text: 'Sleep and movement matter too, but they are not a substitute for practice. A tired reader can still use a well-designed page; a well-designed page cannot replace sleep. Be sceptical of any study system that promises to remove the need for effort.' },
        { type: 'h2', text: 'Honest limits' },
        { type: 'p', text: 'Memory research often uses short laboratory tasks with narrow materials. Effects that are reliable on average may be small for an individual, and motivation, prior knowledge and context all matter. Use the principles as hypotheses to test in your own study, not as laws.' },
        { type: 'quote', text: 'Familiarity says "I have seen this before". Learning asks "can I use it when the page is closed?"' }
      ],
      quiz: [
        { id: 'q_mem_1', q: 'Why is rereading a weak study strategy on its own?', options: ['It is too slow', 'It strengthens familiarity more than retrieval', 'It requires a computer', 'It always reduces comprehension'], answer: 1, explain: 'Rereading can create a feeling of knowing without practising recall.' },
        { id: 'q_mem_2', q: 'What makes a failed retrieval attempt useful?', options: ['It guarantees a correct answer next time', 'It is followed by feedback and another attempt', 'It is ignored to protect confidence', 'It replaces sleep'], answer: 1, explain: 'Errors become learning events when feedback corrects them.' },
        { id: 'q_mem_3', q: 'What does spacing reviews across days support?', options: ['Cramming everything once', 'Consolidation and repeated retrieval', 'Avoiding all errors', 'Memorising only the first page'], answer: 1, explain: 'Spacing distributes retrieval and allows consolidation between sessions.' },
        { id: 'q_mem_4', q: 'How should memory research be applied?', options: ['As universal laws that work identically for everyone', 'As hypotheses to test in your own context', 'As a replacement for feedback', 'As proof that effort is unnecessary'], answer: 1, explain: 'The chapter cautions that average effects vary by person and context.' }
      ]
    },
    {
      id: 'doc_screens',
      title: 'Reading on Screens: Layout, Line Length and Focus',
      category: 'Digital Reading',
      description: 'Line length, spacing, scanning behaviour and focus modes for long-form reading on a screen.',
      source: 'sample',
      minutes: 7,
      cover: 'images/screens.jpg',
      coverAlt: 'An open laptop on a desk, representing long-form reading and focus on a screen.',
      blocks: [
        { type: 'p', text: 'Screens invite scanning. Notifications, menus and the next tab are always a glance away. A reading interface cannot remove the rest of the browser, but it can make the text the most visually dominant thing on the page.' },
        { type: 'h2', text: 'Line length is a reading decision' },
        { type: 'p', text: 'A very long line forces the eye to travel far and makes it harder to find the start of the next line. A very short line breaks phrases into choppy fragments. For body text, 45 to 75 characters per line is a useful starting range; 60 to 70 is a common default.' },
        { type: 'table', caption: 'Layout choices and their effects', headers: ['Choice', 'Effect', 'Watch for'], rows: [
          ['45–75 character measure', 'Comfortable return sweep', 'Too narrow on large screens'],
          ['1.5–1.8 line height', 'Separates lines without floating them apart', 'Loose leading can break paragraph cohesion'],
          ['Left-aligned text', 'Even word spacing', 'Ragged edge needs enough margin'],
          ['Generous margins', 'Focuses the eye', 'Wasted space on small screens'],
          ['Calm background', 'Reduces glare', 'Low contrast if the text is also pale']
        ] },
        { type: 'img', src: IMAGES.measure, alt: 'Comparison of a very wide line length with a comfortable shorter measure, showing the shorter return path between lines.' },
        { type: 'h2', text: 'Scanning is not the enemy' },
        { type: 'p', text: 'Headings, short paragraphs and lists help readers scan for relevance before committing to deep reading. A reader who can see the structure is less likely to abandon a long document. The goal is not to force linear reading; it is to make both scanning and sustained reading possible.' },
        { type: 'list', items: [
          'Make headings descriptive rather than clever.',
          'Keep paragraphs to a few sentences where the content allows.',
          'Use lists for genuinely parallel items, not for every thought.',
          'Place definitions near the words they explain.',
          'Offer a reading progress indicator so the reader can judge the remaining effort.'
        ] },
        { type: 'h2', text: 'Focus modes and user control' },
        { type: 'p', text: 'Hiding navigation can help, but it can also trap someone who does not know how to bring it back. A focus mode should announce its state, keep an obvious exit, and never hide the only route to essential controls. ReadEase keeps the exit button visible and also allows Escape.' },
        { type: 'p', text: 'Finally, remember that a reading layout is a hypothesis. Test it with people, at different zoom levels and with real content. A page that looks calm in a screenshot may still be exhausting after twenty minutes.' },
        { type: 'quote', text: 'The best reading interface is not the one with the fewest features. It is the one whose features get out of the way at the right moment.' }
      ],
      quiz: [
        { id: 'q_scr_1', q: 'What is a commonly comfortable line length for body text?', options: ['10–20 characters', '25–35 characters', '45–75 characters', '120–160 characters'], answer: 2, explain: 'The chapter recommends roughly 45–75 characters, with 60–70 a common default.' },
        { id: 'q_scr_2', q: 'Why are headings useful in a digital document?', options: ['They let readers scan structure before deep reading', 'They replace the need for paragraphs', 'They make the text longer', 'They remove the need for progress indicators'], answer: 0, explain: 'Structure supports scanning and helps readers judge relevance.' },
        { id: 'q_scr_3', q: 'What should a focus mode always keep available?', options: ['A visible exit and essential controls', 'A hidden menu', 'Only the browser back button', 'A full settings panel'], answer: 0, explain: 'Focus must not trap the reader; the exit must remain obvious.' },
        { id: 'q_scr_4', q: 'How should a reading layout be evaluated?', options: ['By how calm it looks in a screenshot', 'With real content, at different zoom levels, over time', 'By the number of features it offers', 'By avoiding all headings'], answer: 1, explain: 'Real content and real usage reveal fatigue that screenshots cannot.' }
      ]
    }
  ];

  /* ---------- Synthetic records (100) ---------------------------------- */
  const SYNTHETIC_TOPICS = [
    { category: 'Learning Science', subject: 'retrieval practice', habit: 'closing the notes and recalling the main idea', angle: 'A short guide for first-year students' },
    { category: 'Accessibility', subject: 'focus indicators', habit: 'tabbing through a page before using a mouse', angle: 'Designing a visible keyboard path' },
    { category: 'Cognitive Science', subject: 'working memory', habit: 'grouping related ideas into small chunks', angle: 'Why less on screen can mean more in mind' },
    { category: 'HCI', subject: 'progressive disclosure', habit: 'putting advanced options one layer deeper', angle: 'Keeping simple tasks simple' },
    { category: 'Digital Reading', subject: 'line length', habit: 'checking the measure at the target screen size', angle: 'Finding a comfortable reading width' },
    { category: 'Study Skills', subject: 'spaced review', habit: 'scheduling short reviews across several days', angle: 'Building a repeatable weekly routine' },
    { category: 'Accessibility', subject: 'alt text', habit: 'describing the information an image carries', angle: 'Writing descriptions that help rather than decorate' },
    { category: 'HCI', subject: 'feedback', habit: 'confirming an action where the action happened', angle: 'Making system status visible' },
    { category: 'Learning Science', subject: 'self-explanation', habit: 'saying each section back in your own words', angle: 'Turning reading into understanding' },
    { category: 'Cognitive Science', subject: 'attention', habit: 'removing competing notifications during deep work', angle: 'Designing for one task at a time' },
    { category: 'Accessibility', subject: 'text spacing', habit: 'testing line, letter and word spacing together', angle: 'Small adjustments with a large effect' },
    { category: 'Study Skills', subject: 'note-taking', habit: 'writing short notes in your own words', angle: 'Notes that remain useful a month later' }
  ];

  const SYNTHETIC_ANGLES = [
    'A practical field note', 'Common questions answered', 'A short evidence-informed guide',
    'What to try this week', 'A design review checklist', 'Notes for a study group',
    'Five ideas worth testing', 'A plain-language briefing'
  ];

  function mulberry32(seed) {
    let value = seed >>> 0;
    return function random() {
      value += 0x6D2B79F5;
      let t = value;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick(list, random) {
    return list[Math.floor(random() * list.length) % list.length];
  }

  function shuffled(list, random) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      const temp = copy[i];
      copy[i] = copy[j];
      copy[j] = temp;
    }
    return copy;
  }

  function buildSyntheticDoc(index) {
    const random = mulberry32(4200 + index * 37);
    const topic = SYNTHETIC_TOPICS[index % SYNTHETIC_TOPICS.length];
    const angle = SYNTHETIC_ANGLES[Math.floor(random() * SYNTHETIC_ANGLES.length)];
    const variant = Math.floor(index / SYNTHETIC_TOPICS.length) + 1;
    const minutes = 4 + Math.floor(random() * 6);
    const title = topic.subject.charAt(0).toUpperCase() + topic.subject.slice(1) + ': ' + angle;

    const paragraphs = [
      'This practice excerpt looks at ' + topic.subject + ' through the lens of ' + topic.category.toLowerCase() +
        '. It is written for layout and study testing rather than as a cited source. The aim is to give you realistic paragraphs to read, adjust and annotate.',
      'A useful starting point is to treat ' + topic.subject + ' as something you can practise rather than a fixed trait. ' +
        'In this session, the suggested habit is ' + topic.habit + '. Try it for one short block of reading and notice what changes in your attention.',
      'When the page is comfortable, it becomes easier to judge the content rather than the presentation. ' +
        'That is the point of an adaptive reading interface: it should not make the decision for you, but it should make a good decision easy to try and easy to undo.',
      'A second observation is that context matters. The same setting can feel right in the morning and too loose at night. ' +
        'Rather than searching for one perfect configuration, keep a small set of presets and switch between them deliberately.'
    ];

    const blocks = [
      { type: 'p', text: paragraphs[0] },
      { type: 'h2', text: 'Key ideas' },
      { type: 'p', text: paragraphs[1] },
      { type: 'list', items: [
        'Start with one adjustable setting and observe the effect on your reading.',
        'Keep the measure short enough that your eye can find the next line.',
        'Use the glossary for unfamiliar words instead of guessing from context.',
        'Write one sentence at the end that summarises the section without looking back.'
      ] },
      { type: 'table', caption: 'A four-week practice routine (synthetic example)', headers: ['Week', 'Focus', 'Practice'], rows: [
        ['1', 'Notice', 'Try ' + topic.habit + ' for ten minutes.'],
        ['2', 'Adjust', 'Change one typography setting and compare comfort.'],
        ['3', 'Recall', 'Summarise the excerpt from memory before re-reading.'],
        ['4', 'Review', 'Return to your notes and test one idea in a new example.']
      ] },
      { type: 'p', text: paragraphs[2] },
      { type: 'quote', text: 'The most useful setting is the one you understand well enough to change again.' },
      { type: 'h2', text: 'What to notice next' },
      { type: 'p', text: paragraphs[3] },
      { type: 'p', text: 'Record one concrete observation before you leave the page. It can be a sentence in your notes or a highlight that you explain later. This excerpt is record ' +
        String(index + 1).padStart(3, '0') + ' in a set of one hundred synthetic practice texts.' }
    ];

    if (index % 9 === 4) {
      blocks.splice(6, 0, {
        type: 'img',
        src: svgImage(680, 220,
          '<text x="32" y="38" font-size="15" font-weight="700" fill="#0e5c4e">Practice routine</text>' +
          '<rect x="32" y="66" width="140" height="90" rx="8" fill="#e3f0ec"/><text x="102" y="105" text-anchor="middle" font-size="13" font-weight="700" fill="#191814">Notice</text><text x="102" y="126" text-anchor="middle" font-size="11" fill="#5a5346">10 minutes</text>' +
          '<rect x="192" y="66" width="140" height="90" rx="8" fill="#f7ebd6"/><text x="262" y="105" text-anchor="middle" font-size="13" font-weight="700" fill="#191814">Adjust</text><text x="262" y="126" text-anchor="middle" font-size="11" fill="#5a5346">one setting</text>' +
          '<rect x="352" y="66" width="140" height="90" rx="8" fill="#e5eef8"/><text x="422" y="105" text-anchor="middle" font-size="13" font-weight="700" fill="#191814">Recall</text><text x="422" y="126" text-anchor="middle" font-size="11" fill="#5a5346">from memory</text>' +
          '<rect x="512" y="66" width="136" height="90" rx="8" fill="#f2e8f4"/><text x="580" y="105" text-anchor="middle" font-size="13" font-weight="700" fill="#191814">Review</text><text x="580" y="126" text-anchor="middle" font-size="11" fill="#5a5346">in a new case</text>'),
        alt: 'Four-step practice routine diagram: notice, adjust, recall and review.'
      });
    }

    const otherTopics = SYNTHETIC_TOPICS.filter(function (item) { return item.category !== topic.category; });
    const distractors = shuffled(otherTopics, random).slice(0, 3).map(function (item) { return item.category; });
    const categoryOptions = shuffled([topic.category].concat(distractors), random);
    const habitOptions = shuffled([topic.habit].concat(shuffled(otherTopics, random).slice(0, 3).map(function (item) { return item.habit; })), random);
    const timeOptions = shuffled([minutes + ' minutes', (minutes + 2) + ' minutes', Math.max(1, minutes - 2) + ' minutes', (minutes + 4) + ' minutes'], random);

    const quiz = [
      {
        id: 'syn_' + index + '_q1',
        q: 'Which category does this practice excerpt belong to?',
        options: categoryOptions,
        answer: categoryOptions.indexOf(topic.category),
        explain: 'The excerpt is filed under ' + topic.category + ' in the library.'
      },
      {
        id: 'syn_' + index + '_q2',
        q: 'Which habit does the excerpt recommend trying?',
        options: habitOptions,
        answer: habitOptions.indexOf(topic.habit),
        explain: 'The suggested habit is: ' + topic.habit + '.'
      },
      {
        id: 'syn_' + index + '_q3',
        q: 'What reading time is suggested for this excerpt?',
        options: timeOptions,
        answer: timeOptions.indexOf(minutes + ' minutes'),
        explain: 'The library estimates about ' + minutes + ' minutes for this text.'
      }
    ];

    return {
      id: 'syn_' + String(index + 1).padStart(3, '0'),
      title: title,
      category: topic.category,
      description: 'Synthetic practice excerpt on ' + topic.subject + '. Generated for reading and layout testing; not a cited source.',
      source: 'synthetic',
      minutes: minutes,
      blocks: blocks,
      quiz: quiz,
      variant: variant
    };
  }

  const SYNTHETIC_DOCS = Array.from({ length: 100 }, function (_, index) {
    return buildSyntheticDoc(index);
  });

  /* ---------- Glossary (54 entries) ------------------------------------ */
  const SAMPLE_GLOSSARY = [
    { id: 'g01', term: 'Phoneme', category: 'Reading', definition: 'The smallest unit of sound that can change a word’s meaning, such as the difference between /b/ in bat and /c/ in cat.', example: 'English “ship” and “chip” differ by one phoneme.' },
    { id: 'g02', term: 'Phonics', category: 'Reading', definition: 'An approach to reading instruction that teaches the relationships between letters and the sounds they represent.', example: 'Learning that “sh” usually represents one sound.' },
    { id: 'g03', term: 'Fluency', category: 'Reading', definition: 'The ability to read words accurately, at a reasonable pace and with expression, so attention can go to meaning.', example: 'A fluent reader does not need to decode every word consciously.' },
    { id: 'g04', term: 'Comprehension', category: 'Reading', definition: 'The process of constructing meaning from text by connecting words, prior knowledge and purpose.', example: 'Explaining a chapter in your own words shows comprehension.' },
    { id: 'g05', term: 'Working memory', category: 'Cognition', definition: 'A limited mental workspace that holds and manipulates information for a short time.', example: 'Remembering the start of a sentence while reading its end.' },
    { id: 'g06', term: 'Cognitive load', category: 'Cognition', definition: 'The amount of mental effort required to process information and complete a task.', example: 'A cluttered page adds cognitive load to a simple reading task.' },
    { id: 'g07', term: 'Dyslexia', category: 'Accessibility', definition: 'A persistent difference in word reading and spelling that is not explained by intelligence or lack of instruction. It is not a disease.', example: 'A dyslexic reader may benefit from extra spacing and larger text.' },
    { id: 'g08', term: 'Low vision', category: 'Accessibility', definition: 'Reduced vision that cannot be fully corrected with ordinary glasses or contact lenses and affects everyday tasks.', example: 'A reader with low vision may need 200% zoom and high contrast.' },
    { id: 'g09', term: 'Contrast ratio', category: 'Accessibility', definition: 'A number from 1:1 to 21:1 comparing the relative luminance of text and its background. WCAG uses 4.5:1 for normal AA text.', example: 'Black on white is about 21:1.' },
    { id: 'g10', term: 'WCAG', category: 'Accessibility', definition: 'The Web Content Accessibility Guidelines, published by the W3C, define testable success criteria for accessible web content.', example: 'WCAG 2.2 AA is the target used by this project.' },
    { id: 'g11', term: 'Screen reader', category: 'Accessibility', definition: 'Assistive software that converts interface content and structure into speech or braille.', example: 'NVDA and VoiceOver are common screen readers.' },
    { id: 'g12', term: 'Alt text', category: 'Accessibility', definition: 'A short text alternative that communicates the purpose or information of an image.', example: '“Bar chart showing reading minutes rising from Monday to Friday.”' },
    { id: 'g13', term: 'Semantic HTML', category: 'Accessibility', definition: 'Using elements for their meaning, such as button, nav and table, so browsers and assistive technology can interpret structure.', example: 'A clickable div is not a substitute for a button.' },
    { id: 'g14', term: 'Focus indicator', category: 'Accessibility', definition: 'A visible marker showing which control currently has keyboard focus.', example: 'A 3-pixel outline around a button when it is tabbed to.' },
    { id: 'g15', term: 'Leading', category: 'Design', definition: 'The vertical space between lines of text, usually expressed as line height or a multiple of font size.', example: 'A line height of 1.7 gives body text room to breathe.' },
    { id: 'g16', term: 'Tracking', category: 'Design', definition: 'The uniform spacing between letters across a range of text, also called letter spacing.', example: 'Slightly increased tracking can reduce crowding.' },
    { id: 'g17', term: 'Measure', category: 'Design', definition: 'The length of a line of text, commonly measured in characters.', example: 'A measure of 60–70 characters is comfortable for long reading.' },
    { id: 'g18', term: 'Serif', category: 'Design', definition: 'A typeface style with small strokes or “feet” at the ends of letter shapes.', example: 'Georgia and Times New Roman are serif typefaces.' },
    { id: 'g19', term: 'Sans-serif', category: 'Design', definition: 'A typeface style without the small end strokes found in serif fonts.', example: 'Segoe UI and Arial are sans-serif typefaces.' },
    { id: 'g20', term: 'Typography', category: 'Design', definition: 'The arrangement of type: typeface, size, spacing, alignment, measure and hierarchy.', example: 'Typography affects reading speed and comfort.' },
    { id: 'g21', term: 'Readability', category: 'Reading', definition: 'How easy text is to understand, shaped by language, structure and prior knowledge as well as presentation.', example: 'Short sentences and clear headings improve readability.' },
    { id: 'g22', term: 'Legibility', category: 'Design', definition: 'How easily individual letters and words can be distinguished from one another.', example: 'Low contrast reduces legibility.' },
    { id: 'g23', term: 'Annotation', category: 'Reading', definition: 'A note, highlight or comment added by a reader without changing the original document.', example: 'Highlighting a sentence and adding a question beside it.' },
    { id: 'g24', term: 'Retrieval practice', category: 'Cognition', definition: 'A study strategy that involves recalling information from memory rather than rereading it.', example: 'Closing the book and writing what you remember.' },
    { id: 'g25', term: 'Spaced practice', category: 'Cognition', definition: 'Distributing study sessions over time instead of concentrating them into one block.', example: 'Reviewing a chapter on days 1, 4 and 10.' },
    { id: 'g26', term: 'Metacognition', category: 'Cognition', definition: 'Awareness and regulation of your own thinking, including judging what you know and choosing strategies.', example: 'Noticing that a paragraph felt unclear and deciding to reread it.' },
    { id: 'g27', term: 'Executive function', category: 'Cognition', definition: 'The mental processes that manage planning, attention, inhibition and task switching.', example: 'Staying on one task despite a notification.' },
    { id: 'g28', term: 'Attention', category: 'Cognition', definition: 'The selective allocation of mental resources to some information while ignoring other information.', example: 'Reading a paragraph while tuning out background conversation.' },
    { id: 'g29', term: 'Chunking', category: 'Cognition', definition: 'Grouping separate pieces of information into a smaller number of meaningful units.', example: 'Remembering a phone number as three chunks rather than ten digits.' },
    { id: 'g30', term: 'Visual hierarchy', category: 'Design', definition: 'The arrangement of visual weight so readers know what to notice first, second and last.', example: 'A large title followed by a smaller subtitle and body text.' },
    { id: 'g31', term: 'Affordance', category: 'HCI', definition: 'A property of an object that suggests how it can be used.', example: 'A raised button affords pressing.' },
    { id: 'g32', term: 'Signifier', category: 'HCI', definition: 'A visible cue that indicates where and how an action can be performed.', example: 'A magnifying-glass icon next to a search field.' },
    { id: 'g33', term: 'Feedback', category: 'HCI', definition: 'Information returned to the user about the result or status of an action.', example: '“Saved” confirmation after adding a note.' },
    { id: 'g34', term: 'Natural mapping', category: 'HCI', definition: 'A design where controls and their effects correspond in an obvious spatial or conceptual way.', example: 'A volume slider that increases to the right.' },
    { id: 'g35', term: 'Consistency', category: 'HCI', definition: 'Using the same words, layouts and behaviours for the same concepts throughout an interface.', example: 'Calling the same area “Library” on every screen.' },
    { id: 'g36', term: 'Error prevention', category: 'HCI', definition: 'Designing controls and flows so likely mistakes are difficult or impossible to make.', example: 'Asking for confirmation before clearing all data.' },
    { id: 'g37', term: 'Recognition over recall', category: 'HCI', definition: 'Showing options and current state so users do not have to remember information from another screen.', example: 'Displaying the active reading preset beside the text.' },
    { id: 'g38', term: 'Progressive disclosure', category: 'HCI', definition: 'Showing only the options needed for the current task and revealing advanced options on request.', example: 'Keeping speech rate inside the read-aloud panel.' },
    { id: 'g39', term: 'Inclusive design', category: 'Accessibility', definition: 'Designing for the widest range of human diversity from the start rather than adding accommodations later.', example: 'Offering keyboard access and touch targets from the first prototype.' },
    { id: 'g40', term: 'Universal design', category: 'Accessibility', definition: 'The principle of creating products usable by as many people as possible without adaptation.', example: 'Captions on video benefit many viewers, not only deaf viewers.' },
    { id: 'g41', term: 'Reflow', category: 'Accessibility', definition: 'Content rearranging into one column without loss of information or horizontal scrolling at high zoom.', example: 'A table becoming a stacked card list at 400% zoom.' },
    { id: 'g42', term: 'Text spacing', category: 'Accessibility', definition: 'Adjustable line height, letter spacing and word spacing so readers can reduce crowding.', example: 'WCAG 1.4.12 specifies minimum adjustable spacing values.' },
    { id: 'g43', term: 'Target size', category: 'Accessibility', definition: 'The clickable or touchable area of a control. WCAG 2.2 AA expects at least 24 by 24 CSS pixels, with larger targets preferred.', example: 'A 44-pixel button is comfortable on a phone.' },
    { id: 'g44', term: 'Reduced motion', category: 'Accessibility', definition: 'A user preference that asks interfaces to minimise non-essential animation and movement.', example: 'Respecting prefers-reduced-motion in CSS.' },
    { id: 'g45', term: 'ARIA live region', category: 'Accessibility', definition: 'A page area that announces updated content to assistive technology without moving focus.', example: 'A status message after a file download starts.' },
    { id: 'g46', term: 'Tab order', category: 'Accessibility', definition: 'The sequence in which focus moves through interactive elements when the Tab key is pressed.', example: 'Following the visual order of the page.' },
    { id: 'g47', term: 'Skip link', category: 'Accessibility', definition: 'A link at the start of a page that lets keyboard users jump past repeated navigation to the main content.', example: '“Skip to main content” visible on first Tab.' },
    { id: 'g48', term: 'Colour blindness', category: 'Accessibility', definition: 'A reduced ability to distinguish certain colours, most commonly red and green.', example: 'Pairing colour with text labels in charts.' },
    { id: 'g49', term: 'Luminance', category: 'Design', definition: 'The perceived brightness of a colour, used to calculate contrast ratios.', example: 'Pure white has high luminance; navy has low luminance.' },
    { id: 'g50', term: 'White space', category: 'Design', definition: 'Empty space around and between elements that separates groups and improves scanning.', example: 'Margins around a paragraph.' },
    { id: 'g51', term: 'Wayfinding', category: 'HCI', definition: 'The cues and structure that help people know where they are and where they can go next.', example: 'Highlighting the current section in the sidebar.' },
    { id: 'g52', term: 'Cognitive walkthrough', category: 'HCI', definition: 'A usability inspection method that steps through a task from a new user’s perspective.', example: 'Checking whether a first-time reader can find the settings.' },
    { id: 'g53', term: 'Heuristic evaluation', category: 'HCI', definition: 'A review in which evaluators compare an interface against recognised usability principles.', example: 'Checking visibility of system status and user control.' },
    { id: 'g54', term: 'Usability', category: 'HCI', definition: 'The extent to which a product can be used effectively, efficiently and satisfactorily by its intended users.', example: 'A reader completing a task without help or confusion.' }
  ];

  /* ---------- Content lookups ------------------------------------------ */
  function applyDocEdit(doc) {
    const edit = State.data && State.data.docEdits ? State.data.docEdits[doc.id] : null;
    if (!edit) return doc;
    return Object.assign({}, doc, {
      title: edit.title || doc.title,
      category: edit.category || doc.category,
      description: edit.description || doc.description,
      blocks: Array.isArray(edit.blocks) && edit.blocks.length ? edit.blocks : doc.blocks
    });
  }

  const Content = {
    curated: CURATED_DOCS,
    synthetic: SYNTHETIC_DOCS,
    images: IMAGES,

    allDocuments() {
      const removed = State.data ? State.data.removedDocs : [];
      const custom = State.data ? State.data.customDocs : [];
      return CURATED_DOCS.concat(SYNTHETIC_DOCS, custom)
        .filter(function (doc) { return !removed.includes(doc.id); })
        .map(applyDocEdit);
    },

    document(id) {
      return this.allDocuments().find(function (doc) { return doc.id === id; }) || null;
    },

    categories() {
      const set = {};
      this.allDocuments().forEach(function (doc) { set[doc.category] = true; });
      return Object.keys(set).sort();
    },

    allGlossary() {
      const removed = State.data ? State.data.removedGlossary : [];
      const edits = State.data ? State.data.glossaryEdits : {};
      const custom = State.data ? State.data.customGlossary : [];
      const merged = SAMPLE_GLOSSARY.concat(custom).filter(function (entry) {
        return !removed.includes(entry.id);
      });
      return merged.map(function (entry) {
        return edits[entry.id] ? Object.assign({}, entry, edits[entry.id]) : entry;
      }).sort(function (a, b) { return a.term.localeCompare(b.term); });
    },

    glossaryEntry(id) {
      return this.allGlossary().find(function (entry) { return entry.id === id; }) || null;
    },

    glossaryCategories() {
      const set = {};
      this.allGlossary().forEach(function (entry) { set[entry.category] = true; });
      return Object.keys(set).sort();
    },

    coreQuestions(doc) {
      const docQuestions = doc && doc.quiz ? doc.quiz : [];
      const removed = State.data ? State.data.removedQuestions : [];
      return docQuestions.filter(function (question) { return !removed.includes(question.id); });
    },

    questions(docId) {
      const doc = this.document(docId);
      if (!doc) return [];
      const custom = State.data && State.data.customQuestions[docId] ? State.data.customQuestions[docId] : [];
      return this.coreQuestions(doc).concat(custom);
    },

    questionCount(docId) {
      return this.questions(docId).length;
    },

    wordCount(doc) {
      return doc.blocks.reduce(function (total, block) {
        if (block.text) return total + String(block.text).split(/\s+/).filter(Boolean).length;
        if (block.items) return total + block.items.join(' ').split(/\s+/).filter(Boolean).length;
        if (block.rows) {
          return total + block.rows.map(function (row) { return row.join(' '); }).join(' ').split(/\s+/).filter(Boolean).length;
        }
        return total;
      }, 0);
    }
  };

  /* ======================================================================
     6. UI HELPERS — toasts, dialogs, storage status
     ====================================================================== */
  const Views = {};

  const UI = {
    toast(message, options) {
      const settings = options || {};
      const region = $('#toastRegion');
      if (!region) return;
      const toast = document.createElement('div');
      toast.className = 'toast' + (settings.type === 'error' ? ' toast--error' : '');
      const icon = settings.type === 'error' ? 'i-alert' : (settings.type === 'info' ? 'i-info' : 'i-check');
      toast.innerHTML =
        '<span class="toast__icon" aria-hidden="true"><svg class="icon"><use href="#' + icon + '"></use></svg></span>' +
        '<div class="toast__body"></div>' +
        (settings.action ? '<button class="toast__action" type="button"></button>' : '') +
        '<button class="toast__close" type="button" aria-label="Dismiss notification"><svg class="icon icon--xs" aria-hidden="true"><use href="#i-close"></use></svg></button>';
      $('.toast__body', toast).textContent = message;
      if (settings.action) {
        const actionBtn = $('.toast__action', toast);
        actionBtn.textContent = settings.action.label || 'Undo';
        actionBtn.addEventListener('click', function () {
          try {
            settings.action.onClick();
          } finally {
            toast.remove();
          }
        });
      }
      $('.toast__close', toast).addEventListener('click', function () {
        toast.remove();
      });
      region.appendChild(toast);
      this.announce(message + (settings.type === 'error' ? '. Error.' : ''));
      window.setTimeout(function () {
        if (toast.isConnected) toast.remove();
      }, settings.duration || (settings.action ? 9000 : 5200));
    },

    announce(message) {
      const live = $('#liveRegion');
      if (live) {
        live.textContent = '';
        window.setTimeout(function () { live.textContent = message; }, 30);
      }
    },

    openDialog(id) {
      const dialog = document.getElementById(id);
      if (!dialog) return null;
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.setAttribute('open', 'open');
      }
      return dialog;
    },

    closeDialog(id) {
      const dialog = document.getElementById(id);
      if (!dialog) return;
      if (typeof dialog.close === 'function' && dialog.open) {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    },

    confirm(options) {
      const settings = Object.assign({
        title: 'Are you sure?',
        message: '',
        confirmLabel: 'Confirm',
        cancelLabel: 'Cancel',
        danger: true,
        onConfirm: function () {}
      }, options);
      $('#confirmTitle').textContent = settings.title;
      $('#confirmMessage').textContent = settings.message;
      const action = $('#confirmAction');
      action.textContent = settings.confirmLabel;
      action.className = 'btn ' + (settings.danger ? 'btn--danger' : 'btn--primary');
      const error = $('#confirmError');
      error.hidden = true;
      error.textContent = '';
      State.pendingConfirm = settings;
      this.openDialog('confirmDialog');
    },

    runConfirm() {
      const settings = State.pendingConfirm;
      if (!settings) return;
      try {
        settings.onConfirm();
        this.closeDialog('confirmDialog');
        State.pendingConfirm = null;
      } catch (error) {
        const box = $('#confirmError');
        box.hidden = false;
        box.textContent = 'The action could not be completed: ' + (error && error.message ? error.message : 'unknown error');
      }
    },

    syncStorageMeter() {
      const fill = $('#storageFill');
      const value = $('#storageValue');
      const hint = $('#storageHint');
      if (!fill || !value) return;
      const bytes = Storage.sizeBytes();
      const estimate = 5 * 1024 * 1024;
      const percent = Math.min(100, Math.round((bytes / estimate) * 100));
      fill.style.width = Math.max(percent, bytes > 0 ? 2 : 0) + '%';
      value.textContent = Utils.bytesLabel(bytes);
      if (hint) {
        hint.textContent = Storage.available
          ? 'Saved in this browser only.'
          : 'Storage is unavailable. Changes may not persist.';
      }
    },

    showStorageBanner(message) {
      if ($('#storageBanner')) return;
      const main = $('#mainContent');
      if (!main) return;
      const banner = document.createElement('div');
      banner.id = 'storageBanner';
      banner.className = 'storage-banner';
      banner.setAttribute('role', 'alert');
      banner.innerHTML = '<svg class="icon icon--sm" aria-hidden="true"><use href="#i-alert"></use></svg>' +
        '<span></span><button class="btn btn--quiet btn--sm" type="button">Manage data</button>';
      $('span', banner).textContent = message || 'Local storage is unavailable or full. Your latest changes may not be saved.';
      $('button', banner).addEventListener('click', function () {
        Nav.go('settings');
      });
      main.insertBefore(banner, main.firstChild);
    },

    header(title, subtitle) {
      const heading = $('#pageTitle');
      const sub = $('#pageSubtitle');
      if (heading) heading.textContent = title;
      if (sub) sub.textContent = subtitle;
      document.title = title + ' — ReadEase';
    }
  };

  /* ======================================================================
     7. PREFERENCES & ADAPTIVE READING ENGINE
     ====================================================================== */
  const TEXT_HEX = {
    ink: '#1b1a17',
    slate: '#1f2937',
    navy: '#10243e',
    forest: '#14301f',
    plum: '#2c1b33'
  };
  const BG_HEX = {
    white: '#ffffff',
    cream: '#fff9ec',
    mint: '#eff7f1',
    sky: '#eef4fb',
    dark: '#14181a'
  };
  const EFFECTIVE_TEXT_ON_DARK = {
    ink: '#f2ede2',
    slate: '#e8edf5',
    navy: '#e3ecf7',
    forest: '#e4f1e8',
    plum: '#f0e6f3'
  };

  const Preferences = {
    prefs() {
      return State.data.prefs;
    },

    typography() {
      return State.data.prefs.typography;
    },

    baseFor(presetName) {
      const base = PRESETS[presetName] ? PRESETS[presetName].typography : PRESETS.standard.typography;
      const override = State.data.presetOverrides[presetName];
      return Object.assign({}, base, override || {});
    },

    save() {
      Storage.save();
    },

    /** Applies interface theme and motion preference. */
    applyInterface() {
      const prefs = this.prefs();
      document.documentElement.setAttribute('data-theme', prefs.theme);
      document.documentElement.setAttribute('data-reduced-motion', prefs.reducedMotion ? 'true' : 'false');

      const themeRadios = $$('input[name="appTheme"]');
      themeRadios.forEach(function (radio) {
        radio.checked = radio.value === prefs.theme;
      });
      const motion = $('#reducedMotionToggle');
      if (motion) motion.checked = prefs.reducedMotion;
      const defaultPreset = $('#defaultPresetSelect');
      if (defaultPreset) defaultPreset.value = prefs.defaultPreset;

      const icon = $('#themeBtn use');
      if (icon) icon.setAttribute('href', prefs.theme === 'dim' ? '#i-moon' : (prefs.theme === 'contrast' ? '#i-contrast' : '#i-sun'));
      const themeBtn = $('#themeBtn');
      if (themeBtn) {
        themeBtn.setAttribute('aria-label', 'Colour theme: ' + prefs.theme + '. Switch theme');
        themeBtn.setAttribute('title', 'Theme: ' + prefs.theme.charAt(0).toUpperCase() + prefs.theme.slice(1));
      }
    },

    /** Applies the reading typography to the live reading surface. */
    apply() {
      const reader = $('#readerScroll');
      if (!reader) return;
      const t = this.typography();
      reader.setAttribute('data-font', t.fontFamily);
      reader.setAttribute('data-text', t.textColor);
      reader.setAttribute('data-bg', t.bgColor);
      reader.style.setProperty('--read-size', t.fontSize + 'px');
      reader.style.setProperty('--read-leading', String(t.lineHeight));
      reader.style.setProperty('--read-tracking', t.letterSpacing + 'em');
      reader.style.setProperty('--read-word', t.wordSpacing + 'em');
      reader.style.setProperty('--read-measure', t.measure + 'ch');
      this.updateRail();
      this.updateContrastNote();
    },

    updateRail() {
      const t = this.typography();
      const prefs = this.prefs();
      const fontSize = $('#outFontSize');
      if (!fontSize) return;
      fontSize.textContent = t.fontSize + ' px';
      $('#outLineHeight').textContent = Number(t.lineHeight).toFixed(1);
      $('#outLetterSpacing').textContent = Number(t.letterSpacing).toFixed(2) + ' em';
      $('#outWordSpacing').textContent = Number(t.wordSpacing).toFixed(2) + ' em';
      $('#outReadWidth').textContent = t.measure + ' characters';
      $('#readWidth').value = String(t.measure);
      $('#fontFamily').value = t.fontFamily;

      $$('#textSwatches .swatch').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.dataset.text === t.textColor));
      });
      $$('#bgSwatches .swatch').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.dataset.bg === t.bgColor));
      });
      $$('#presetGrid .preset-btn').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.dataset.preset === prefs.activePreset));
      });
      const preset = PRESETS[prefs.activePreset] || PRESETS.standard;
      $('#presetChip').textContent = preset.label;
      const modified = this.isModified();
      $('#presetModified').hidden = !modified;
      $('#savePresetBtn').disabled = !modified;

      const rate = $('#speechRate');
      if (rate) {
        rate.value = String(prefs.speech.rate);
        $('#speechRateValue').textContent = Number(prefs.speech.rate).toFixed(1).replace('.0', '') + '×';
      }
    },

    isModified() {
      const prefs = this.prefs();
      const base = this.baseFor(prefs.activePreset);
      const current = this.typography();
      return Object.keys(base).some(function (key) {
        return String(base[key]) !== String(current[key]);
      });
    },

    clamp(key, value) {
      const limit = LIMITS[key];
      if (!limit) return value;
      const numeric = Utils.roundTo(Utils.clamp(value, limit.min, limit.max), limit.step);
      return numeric;
    },

    set(key, value, options) {
      const t = this.typography();
      if (key === 'fontFamily') {
        if (!FONT_FAMILIES.includes(value)) return false;
        t.fontFamily = value;
      } else if (key === 'textColor') {
        if (!TEXT_COLORS.includes(value)) return false;
        t.textColor = value;
      } else if (key === 'bgColor') {
        if (!BG_COLORS.includes(value)) return false;
        t.bgColor = value;
      } else if (LIMITS[key]) {
        t[key] = this.clamp(key, value);
      } else {
        return false;
      }
      this.apply();
      this.save();
      if (!options || options.announce !== false) {
        UI.announce(this.settingLabel(key) + ' updated');
      }
      return true;
    },

    nudge(key, direction) {
      const limit = LIMITS[key];
      if (!limit) return;
      const t = this.typography();
      this.set(key, Number(t[key]) + limit.step * direction, { announce: false });
      UI.announce(this.settingLabel(key) + ': ' + $('#out' + key.charAt(0).toUpperCase() + key.slice(1)).textContent);
    },

    settingLabel(key) {
      return {
        fontSize: 'Font size',
        lineHeight: 'Line spacing',
        letterSpacing: 'Letter spacing',
        wordSpacing: 'Word spacing',
        measure: 'Reading width',
        fontFamily: 'Font family',
        textColor: 'Text colour',
        bgColor: 'Background colour'
      }[key] || key;
    },

    selectPreset(name, options) {
      if (!PRESETS[name]) return;
      State.data.prefs.activePreset = name;
      State.data.prefs.typography = Object.assign({}, this.baseFor(name));
      this.apply();
      this.save();
      if (!options || options.silent !== true) {
        UI.toast(PRESETS[name].label + ' preset applied.', { type: 'success' });
      }
      UI.announce(PRESETS[name].label + ' preset applied.');
    },

    saveOverride() {
      const name = this.prefs().activePreset;
      State.data.presetOverrides[name] = Utils.deepClone(this.typography());
      this.save();
      this.updateRail();
      UI.toast('Your changes were saved to the ' + PRESETS[name].label + ' preset.', { type: 'success' });
    },

    restorePreset() {
      const name = this.prefs().activePreset;
      delete State.data.presetOverrides[name];
      State.data.prefs.typography = Object.assign({}, PRESETS[name].typography);
      this.apply();
      this.save();
      UI.toast(PRESETS[name].label + ' restored to its default values.', { type: 'success' });
    },

    resetAll() {
      State.data.prefs.activePreset = 'standard';
      State.data.prefs.typography = Object.assign({}, this.baseFor('standard'));
      this.apply();
      this.save();
      UI.toast('Reading settings reset to the Standard preset.');
    },

    setTheme(theme) {
      if (!THEMES.includes(theme)) return;
      State.data.prefs.theme = theme;
      this.applyInterface();
      this.save();
      if (typeof Charts !== 'undefined' && Charts.redrawAll) Charts.redrawAll();
      UI.announce('Interface theme: ' + theme);
    },

    cycleTheme() {
      const order = ['light', 'dim', 'contrast'];
      const current = this.prefs().theme;
      const next = order[(order.indexOf(current) + 1) % order.length];
      this.setTheme(next);
      UI.toast('Theme: ' + next.charAt(0).toUpperCase() + next.slice(1));
    },

    setReducedMotion(enabled) {
      State.data.prefs.reducedMotion = Boolean(enabled);
      this.applyInterface();
      this.save();
      UI.announce(enabled ? 'Reduced motion enabled' : 'Reduced motion disabled');
    },

    setDefaultPreset(name) {
      if (!PRESETS[name]) return;
      State.data.prefs.defaultPreset = name;
      this.save();
      UI.toast('Default preset set to ' + PRESETS[name].label + '.');
    },

    setRole(role) {
      if (!ROLES[role]) return;
      State.data.prefs.role = role;
      this.save();
    },

    contrast() {
      const t = this.typography();
      const text = t.bgColor === 'dark'
        ? (EFFECTIVE_TEXT_ON_DARK[t.textColor] || '#f2ede2')
        : (TEXT_HEX[t.textColor] || TEXT_HEX.ink);
      const bg = BG_HEX[t.bgColor] || '#ffffff';
      const ratio = Utils.contrastRatio(text, bg);
      return { text: text, bg: bg, ratio: ratio, passAA: ratio >= 4.5, passAAA: ratio >= 7 };
    },

    updateContrastNote() {
      const note = $('#readingContrastText');
      const dot = $('#readingContrast .contrast-dot');
      const fix = $('#fixContrastBtn');
      if (!note) return;
      const result = this.contrast();
      note.textContent = 'Contrast ' + result.ratio.toFixed(1) + ':1 — ' +
        (result.passAA ? (result.passAAA ? 'AAA' : 'AA') + ' pass' : 'fails AA for body text');
      if (dot) dot.classList.toggle('contrast-dot--warn', !result.passAA);
      if (fix) fix.hidden = result.passAA;
    },

    fixContrast() {
      const t = this.typography();
      if (t.bgColor === 'dark') {
        this.set('textColor', 'ink');
      } else {
        this.set('textColor', 'ink');
      }
      UI.toast('Text colour set to ink for stronger contrast.');
    }
  };

  /* ======================================================================
     7b. AUTH — credential sign-in, session and capability checks
     ====================================================================== */
  const Auth = {
    bound: false,

    init() {
      if (this.bound) return;
      this.bound = true;

      const switchBtn = $('#switchAccountBtn');
      if (switchBtn) {
        switchBtn.addEventListener('click', function () { Auth.showGate(); });
      }
      const logoutBtn = $('#logoutBtn');
      if (logoutBtn) {
        logoutBtn.addEventListener('click', function () { Auth.confirmSignOut(); });
      }
      const form = $('#authForm');
      if (form) {
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          Auth.attemptSignIn();
        });
      }

      const user = this.current();
      if (user) {
        // The session is the authority; keep the viewing role in step with it.
        State.data.prefs.role = user.role;
        this.hideGate();
      } else {
        State.data.session = null;
        this.showGate();
      }
      this.renderAccount();
    },

    users() {
      return State.data && Array.isArray(State.data.users) ? State.data.users : [];
    },

    find(userId) {
      return this.users().find(function (user) { return user.id === userId; }) || null;
    },

    current() {
      const session = State.data ? State.data.session : null;
      if (!session || typeof session.userId !== 'string') return null;
      const user = this.find(session.userId);
      if (!user || !user.active) return null;
      return user;
    },

    role() {
      const user = this.current();
      if (user) return user.role;
      return State.data && State.data.prefs ? State.data.prefs.role : 'user';
    },

    /** Action-level permission check backed by CAPABILITIES. */
    can(capability) {
      const roles = CAPABILITIES[capability];
      if (!roles) return false;
      return roles.includes(this.role());
    },

    require(capability, message) {
      if (this.can(capability)) return true;
      UI.toast(message || 'This action needs a different account.', { type: 'error' });
      return false;
    },

    signIn(username, password) {
      const wanted = String(username == null ? '' : username).trim().toLowerCase();
      const secret = String(password == null ? '' : password);
      if (!wanted) return { ok: false, message: 'Enter your username.' };
      const user = this.users().find(function (item) {
        return String(item.username || '').toLowerCase() === wanted;
      });
      if (!user) return { ok: false, message: 'No account matches that username.' };
      if (!user.active) return { ok: false, message: 'That account has been deactivated. Ask an admin to restore it.' };
      if (String(user.password || '') !== secret) {
        return { ok: false, message: 'Incorrect password. Try again.' };
      }
      State.data.session = { userId: user.id, since: new Date().toISOString() };
      State.data.prefs.role = user.role;
      user.lastLogin = new Date().toISOString();
      this.log('Signed in', user.name);
      Storage.save();
      this.hideGate();
      Nav.build();
      Nav.chrome();
      this.renderAccount();
      Nav.go(user.role === 'admin' ? 'admin' : 'dashboard');
      UI.announce('Signed in as ' + user.name);
      return { ok: true, user: user };
    },

    /** Read the sign-in form and show any credential problem inline. */
    attemptSignIn() {
      const usernameField = $('#authUsername');
      const passwordField = $('#authPassword');
      const error = $('#authError');
      const result = this.signIn(
        usernameField ? usernameField.value : '',
        passwordField ? passwordField.value : ''
      );
      if (!result.ok) {
        if (error) {
          error.textContent = result.message;
          error.hidden = false;
        }
        UI.toast(result.message, { type: 'error' });
        if (passwordField) {
          passwordField.value = '';
          try { passwordField.focus({ preventScroll: true }); } catch (focusError) { passwordField.focus(); }
        }
        return false;
      }
      if (error) {
        error.hidden = true;
        error.textContent = '';
      }
      if (usernameField) usernameField.value = '';
      if (passwordField) passwordField.value = '';
      return true;
    },

    /** Change a stored password. Admin-only at the UI level; audited here. */
    setPassword(userId, password) {
      const user = this.find(userId);
      const value = String(password == null ? '' : password);
      if (!user) return { ok: false, message: 'That account no longer exists.' };
      if (value.length < 4) return { ok: false, message: 'Use a password of at least four characters.' };
      user.password = value;
      this.log('Reset password', user.name);
      Storage.save();
      return { ok: true, user: user };
    },

    signOut() {
      const user = this.current();
      if (user) this.log('Signed out', user.name);
      State.data.session = null;
      Storage.save();
      this.renderAccount();
      this.showGate();
      UI.announce('Signed out');
    },

    confirmSignOut() {
      if (!this.current()) {
        this.showGate();
        return;
      }
      UI.confirm({
        title: 'Log out of ReadEase?',
        message: 'You will return to the sign-in screen. Your reading data stays in this browser.',
        confirmLabel: 'Log out',
        danger: false,
        onConfirm: function () { Auth.signOut(); }
      });
    },

    /** Append an admin-relevant action to the audit trail. */
    log(action, target) {
      if (!State.data) return;
      const user = this.current();
      if (!Array.isArray(State.data.auditLog)) State.data.auditLog = [];
      State.data.auditLog.unshift({
        id: Utils.uid('audit'),
        at: new Date().toISOString(),
        actorId: user ? user.id : null,
        actorName: user ? user.name : 'Guest',
        action: action,
        target: target || ''
      });
      if (State.data.auditLog.length > 200) {
        State.data.auditLog.length = 200;
      }
    },

    initials(name) {
      return String(name || '?').split(/\s+/).filter(Boolean)
        .map(function (part) { return part.charAt(0); })
        .join('').slice(0, 2).toUpperCase() || '?';
    },

    renderGate() {
      const error = $('#authError');
      if (error) {
        error.hidden = true;
        error.textContent = '';
      }
      const password = $('#authPassword');
      if (password) password.value = '';
      const hint = $('#authAccountsHint');
      if (hint) {
        const active = this.users().filter(function (user) { return user.active; });
        hint.textContent = active.length
          ? 'Accounts in this browser: ' + active.map(function (user) {
            return user.username + ' (' + (ROLES[user.role] || ROLES.user).label + ')';
          }).join(', ') + '.'
          : 'No active accounts are stored. Clear the site data to restore the seeded admin and user.';
      }
    },

    showGate() {
      this.renderGate();
      const gate = $('#authGate');
      const shell = $('.app-shell');
      if (gate) gate.hidden = false;
      if (shell) shell.setAttribute('inert', '');
      document.body.classList.add('auth-open');
      const first = $('#authUsername');
      if (first) {
        try { first.focus({ preventScroll: true }); } catch (error) { first.focus(); }
      }
    },

    hideGate() {
      const gate = $('#authGate');
      const shell = $('.app-shell');
      if (gate) gate.hidden = true;
      if (shell) shell.removeAttribute('inert');
      document.body.classList.remove('auth-open');
      const main = $('#mainContent');
      if (main) {
        try { main.focus({ preventScroll: true }); } catch (error) { /* ignore */ }
      }
    },

    renderAccount() {
      const user = this.current();
      const role = user ? user.role : (State.data && State.data.prefs ? State.data.prefs.role : 'user');
      const info = ROLES[role] || ROLES.user;

      const name = $('#accountName');
      if (name) name.textContent = user ? user.name : 'Not signed in';
      const roleLabel = $('#accountRole');
      if (roleLabel) roleLabel.textContent = user ? info.label : 'Sign in to continue';
      const avatar = $('#accountAvatar');
      if (avatar) {
        avatar.textContent = Auth.initials(user ? user.name : '?');
        avatar.setAttribute('data-role', role);
      }
      const hint = $('#roleHint');
      if (hint) hint.textContent = user ? info.hint : 'Sign in to open your workspace.';
      const pill = $('#rolePill');
      if (pill) {
        pill.textContent = user
          ? user.name.split(' ')[0] + ' · ' + info.label
          : 'Signed out';
      }
      const switchBtn = $('#switchAccountBtn');
      if (switchBtn) switchBtn.disabled = !user;
      const logoutBtn = $('#logoutBtn');
      if (logoutBtn) logoutBtn.disabled = !user;
    }
  };

  /* ======================================================================
     8. NAVIGATION, ROLES & ROUTING
     ====================================================================== */
  const NAV_ITEMS = [
    { view: 'dashboard', label: 'Dashboard', icon: 'home', group: 'Workspace', roles: ['admin', 'user'], title: 'Dashboard', subtitle: 'Your reading, at a glance' },
    { view: 'library', label: 'Library', icon: 'library', group: 'Workspace', roles: ['admin', 'user'], title: 'Document library', subtitle: 'Find something worth reading' },
    { view: 'glossary', label: 'Glossary', icon: 'glossary', group: 'Workspace', roles: ['admin', 'user'], title: 'Glossary', subtitle: 'Definitions in plain language' },
    { view: 'notes', label: 'Notes & highlights', icon: 'note', group: 'Workspace', roles: ['admin', 'user'], title: 'Notes & highlights', subtitle: 'Your annotations, separate from the text' },
    { view: 'progress', label: 'Progress', icon: 'chart', group: 'Workspace', roles: ['admin', 'user'], title: 'Reading progress', subtitle: 'Real activity from this browser' },
    { view: 'quiz', label: 'Knowledge check', icon: 'quiz', group: 'Workspace', roles: ['admin', 'user'], title: 'Knowledge check', subtitle: 'Short checks with feedback' },
    { view: 'export', label: 'Export centre', icon: 'export', group: 'Workspace', roles: ['admin', 'user'], title: 'Export centre', subtitle: 'Your data, in portable files' },
    { view: 'admin', label: 'Admin overview', icon: 'shield', group: 'Administration', roles: ['admin'], badge: 'Admin', title: 'Admin overview', subtitle: 'Workspace health and management' },
    { view: 'users', label: 'Users', icon: 'user', group: 'Administration', roles: ['admin'], badge: 'Manage', title: 'User management', subtitle: 'Accounts, roles and access' },
    { view: 'accessibility', label: 'Accessibility review', icon: 'access', group: 'Roles', roles: ['admin'], badge: 'Review', title: 'Accessibility review', subtitle: 'Contrast, presets and keyboard checks' },
    { view: 'studio', label: 'Content studio', icon: 'studio', group: 'Roles', roles: ['admin'], badge: 'Edit', title: 'Content studio', subtitle: 'Documents, glossary and questions' },
    { view: 'settings', label: 'Settings', icon: 'settings', group: 'Project', roles: ['admin', 'user'], title: 'Settings', subtitle: 'Preferences, data and shortcuts' },
    { view: 'docs', label: 'Documentation', icon: 'docs', group: 'Project', roles: ['admin', 'user'], title: 'Project documentation', subtitle: 'Requirements, decisions and viva guide' },
    { view: 'tests', label: 'Test lab', icon: 'tests', group: 'Project', roles: ['admin', 'user'], title: 'Test lab', subtitle: 'Run the automated checks' },
    { view: 'reader', label: 'Reader', icon: 'book', group: 'Hidden', roles: ['admin', 'user'], title: 'Reading', subtitle: 'Adaptive reading surface' }
  ];

  const NAV_MAP = {};
  NAV_ITEMS.forEach(function (item) { NAV_MAP[item.view] = item; });

  const Nav = {
    init() {
      this.build();
      this.chrome();

      window.addEventListener('hashchange', function () {
        const hash = window.location.hash;
        if (!hash.startsWith('#/')) return; // in-page documentation anchors are not routes
        const view = hash.slice(2).split('?')[0];
        Nav.show(view, { fromHash: true });
      });

      const menuBtn = $('#menuBtn');
      if (menuBtn) {
        menuBtn.addEventListener('click', function () {
          Nav.toggleSidebar(!$('#sidebar').classList.contains('is-open'));
        });
      }
      const scrim = $('#sidebarScrim');
      if (scrim) {
        scrim.addEventListener('click', function () { Nav.toggleSidebar(false); });
      }
      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && $('#sidebar').classList.contains('is-open')) {
          Nav.toggleSidebar(false);
        }
      });

      const themeBtn = $('#themeBtn');
      if (themeBtn) {
        themeBtn.addEventListener('click', function () { Preferences.cycleTheme(); });
      }
      const helpBtn = $('#helpBtn');
      if (helpBtn) {
        helpBtn.addEventListener('click', function () { UI.openDialog('helpDialog'); });
      }
      const openHelp = $('#openHelpBtn');
      if (openHelp) {
        openHelp.addEventListener('click', function () { UI.openDialog('helpDialog'); });
      }
    },

    build() {
      const nav = $('#primaryNav');
      if (!nav) return;
      const role = Auth.role();
      const items = NAV_ITEMS.filter(function (item) {
        return item.group !== 'Hidden' && item.roles.includes(role);
      });
      const groups = [];
      items.forEach(function (item) {
        if (!groups.includes(item.group)) groups.push(item.group);
      });

      nav.innerHTML = groups.map(function (group) {
        const links = items.filter(function (item) { return item.group === group; }).map(function (item) {
          return '<a class="nav-item" href="#/' + item.view + '" data-nav="' + item.view + '">' +
            '<svg class="icon" aria-hidden="true"><use href="#i-' + item.icon + '"></use></svg>' +
            '<span>' + Utils.esc(item.label) + '</span>' +
            (item.badge ? '<span class="nav-badge">' + Utils.esc(item.badge) + '</span>' : '') +
            '</a>';
        }).join('');
        return '<p class="nav-label">' + Utils.esc(group) + '</p>' + links;
      }).join('');

      nav.querySelectorAll('a').forEach(function (link) {
        link.addEventListener('click', function () { Nav.toggleSidebar(false); });
      });
      this.markCurrent();
    },

    markCurrent() {
      $$('#primaryNav .nav-item').forEach(function (link) {
        const isCurrent = link.dataset.nav === State.view;
        if (isCurrent) {
          link.setAttribute('aria-current', 'page');
        } else {
          link.removeAttribute('aria-current');
        }
      });
    },

    chrome() {
      // The account box and role pill are driven by the signed-in account.
      Auth.renderAccount();
    },

    canView(view) {
      const item = NAV_MAP[view];
      if (!item) return false;
      return item.roles.includes(Auth.role());
    },

    toggleSidebar(open) {
      const sidebar = $('#sidebar');
      const scrim = $('#sidebarScrim');
      const button = $('#menuBtn');
      if (!sidebar) return;
      sidebar.classList.toggle('is-open', open);
      if (scrim) scrim.hidden = !open;
      if (button) button.setAttribute('aria-expanded', String(open));
      if (open) {
        const first = $('#primaryNav .nav-item');
        if (first) first.focus();
      }
    },

    /** Navigate through the hash so back/forward work naturally. */
    go(view) {
      if (!Auth.current()) {
        Auth.showGate();
        return;
      }
      if (!NAV_MAP[view]) return;
      if (!this.canView(view)) {
        UI.toast('Your current role does not include that view.', { type: 'error' });
        view = 'dashboard';
      }
      if (view === 'reader' && !State.currentDocId) {
        view = 'library';
        UI.toast('Open a document first, then the reader will appear here.', { type: 'info' });
      }
      const target = '#/' + view;
      if (window.location.hash !== target) {
        window.location.hash = target;
        return;
      }
      this.show(view);
    },

    show(view, options) {
      if (!Auth.current()) {
        Auth.showGate();
        return;
      }
      if (!NAV_MAP[view]) view = 'dashboard';
      if (!this.canView(view)) {
        UI.toast('That workspace belongs to another role.', { type: 'error' });
        view = 'dashboard';
      }
      if (view === 'reader' && !State.currentDocId) {
        view = 'library';
      }
      State.view = view;

      $$('.view').forEach(function (section) {
        section.hidden = section.dataset.view !== view;
      });
      const item = NAV_MAP[view] || NAV_MAP.dashboard;
      UI.header(item.title, item.subtitle);
      this.markCurrent();
      this.toggleSidebar(false);

      if (typeof Views[view] === 'function') {
        try {
          Views[view]();
        } catch (error) {
          console.error('View render failed:', error);
          UI.toast('This view could not be rendered. You can retry or open another section.', {
            type: 'error',
            action: { label: 'Retry', onClick: function () { Nav.show(view); } }
          });
        }
      }

      if (view !== 'reader') {
        window.scrollTo(0, 0);
      }
      const main = $('#mainContent');
      if (main && !(options && options.fromHash === false)) {
        main.focus({ preventScroll: true });
      }
    }
  };

  /* ======================================================================
     9. READING ENGINE
     ====================================================================== */
  const Reading = {
    lastRenderedId: null,
    scrollSave: null,
    bound: false,

    init() {
      if (this.bound) return;
      this.bound = true;

      const reader = $('#readerScroll');
      if (reader) {
        reader.addEventListener('scroll', function () {
          Reading.handleScroll();
          $('#selectionBar').hidden = true;
        }, { passive: true });
      }

      const back = $('#backToLibrary');
      if (back) back.addEventListener('click', function () { Nav.go('library'); });

      const bookmark = $('#bookmarkBtn');
      if (bookmark) {
        bookmark.addEventListener('click', function () {
          if (State.currentDocId) Reading.toggleBookmark(State.currentDocId);
        });
      }

      const focus = $('#focusBtn');
      if (focus) focus.addEventListener('click', function () { Reading.toggleFocus(); });

      const railBtn = $('#railBtn');
      if (railBtn) {
        railBtn.addEventListener('click', function () {
          const rail = $('#settingsRail');
          const open = !rail.classList.contains('is-open');
          rail.classList.toggle('is-open', open);
          $('#railScrim').hidden = !open;
          railBtn.setAttribute('aria-expanded', String(open));
          if (open) $('#railCloseBtn').focus();
        });
      }
      const railClose = $('#railCloseBtn');
      if (railClose) {
        railClose.addEventListener('click', function () {
          $('#settingsRail').classList.remove('is-open');
          $('#railScrim').hidden = true;
          $('#railBtn').setAttribute('aria-expanded', 'false');
          $('#railBtn').focus();
        });
      }
      const railScrim = $('#railScrim');
      if (railScrim) {
        railScrim.addEventListener('click', function () {
          $('#settingsRail').classList.remove('is-open');
          railScrim.hidden = true;
          $('#railBtn').setAttribute('aria-expanded', 'false');
        });
      }

      this.bindReadingControls();

      const detailsBtn = $('#docDetailsBtn');
      if (detailsBtn) detailsBtn.addEventListener('click', function () { Reading.openDetails(); });
      const quizBtn = $('#docQuizBtn');
      if (quizBtn) {
        quizBtn.addEventListener('click', function () {
          const selected = $('#quizDocSelect');
          if (selected && State.currentDocId) selected.value = State.currentDocId;
          Nav.go('quiz');
        });
      }
      const completeBtn = $('#completeBtn');
      if (completeBtn) completeBtn.addEventListener('click', function () { Reading.markComplete(); });
      const topBtn = $('#topBtn');
      if (topBtn) {
        topBtn.addEventListener('click', function () {
          $('#readerScroll').scrollTo({ top: 0, behavior: Preferences.prefs().reducedMotion ? 'auto' : 'smooth' });
        });
      }
      const resetBtn = $('#resetProgressBtn');
      if (resetBtn) {
        resetBtn.addEventListener('click', function () {
          if (State.currentDocId) Reading.resetProgress(State.currentDocId, true);
        });
      }
      const dismiss = $('#dismissHintBtn');
      if (dismiss) {
        dismiss.addEventListener('click', function () {
          State.data.prefs.hintDismissed = true;
          Storage.save();
          $('#readingHint').hidden = true;
        });
      }

      const readerScroll = $('#readerScroll');
      if (readerScroll) {
        readerScroll.addEventListener('mouseup', function () {
          window.setTimeout(function () { Reading.captureSelection(); }, 10);
        });
        readerScroll.addEventListener('keyup', function (event) {
          if (event.shiftKey || event.key === 'Shift') {
            window.setTimeout(function () { Reading.captureSelection(); }, 10);
          }
        });
      }

      const noteBtn = $('#selectionNoteBtn');
      if (noteBtn) {
        noteBtn.addEventListener('click', function () {
          if (State.selection && typeof Annotations !== 'undefined') {
            Annotations.openNoteDialog(State.selection);
          }
        });
      }
      const selectionClose = $('#selectionCloseBtn');
      if (selectionClose) {
        selectionClose.addEventListener('click', function () {
          $('#selectionBar').hidden = true;
        });
      }
      $$('#selectionBar [data-color]').forEach(function (button) {
        button.addEventListener('click', function () {
          if (!State.selection) return;
          if (typeof Annotations !== 'undefined') {
            Annotations.create(State.selection, button.dataset.color, '');
          }
        });
      });

      document.addEventListener('mousedown', function (event) {
        const bar = $('#selectionBar');
        if (bar.hidden) return;
        if (bar.contains(event.target)) return;
        const article = $('#docArticle');
        if (article && article.contains(event.target)) return;
        bar.hidden = true;
      });

      // Delegate clicks inside the article for annotations and glossary terms.
      const article = $('#docArticle');
      if (article) {
        article.addEventListener('click', function (event) {
          const mark = event.target.closest('.ann-mark');
          if (mark && typeof Annotations !== 'undefined') {
            Annotations.openEditor(mark.dataset.ann);
            return;
          }
          const term = event.target.closest('.gloss-term');
          if (term && typeof Glossary !== 'undefined') {
            Glossary.open(term.dataset.gloss, term);
          }
        });
      }
    },

    bindReadingControls() {
      $$('#presetGrid .preset-btn').forEach(function (button) {
        button.addEventListener('click', function () {
          Preferences.selectPreset(button.dataset.preset);
        });
      });
      $$('[data-step]').forEach(function (button) {
        button.addEventListener('click', function () {
          Preferences.nudge(button.dataset.step, Number(button.dataset.dir));
        });
      });
      const fontFamily = $('#fontFamily');
      if (fontFamily) {
        fontFamily.addEventListener('change', function () {
          Preferences.set('fontFamily', fontFamily.value);
        });
      }
      const width = $('#readWidth');
      if (width) {
        width.addEventListener('input', function () {
          Preferences.set('measure', Number(width.value), { announce: false });
        });
      }
      $$('#textSwatches .swatch').forEach(function (button) {
        button.addEventListener('click', function () {
          Preferences.set('textColor', button.dataset.text);
        });
      });
      $$('#bgSwatches .swatch').forEach(function (button) {
        button.addEventListener('click', function () {
          Preferences.set('bgColor', button.dataset.bg);
        });
      });
      const savePreset = $('#savePresetBtn');
      if (savePreset) savePreset.addEventListener('click', function () { Preferences.saveOverride(); });
      const restorePreset = $('#restorePresetBtn');
      if (restorePreset) restorePreset.addEventListener('click', function () { Preferences.restorePreset(); });
      const resetReading = $('#resetReadingBtn');
      if (resetReading) resetReading.addEventListener('click', function () { Preferences.resetAll(); });
      const fixContrast = $('#fixContrastBtn');
      if (fixContrast) fixContrast.addEventListener('click', function () { Preferences.fixContrast(); });
    },

    open(docId) {
      const doc = Content.document(docId);
      if (!doc) {
        UI.toast('That document could not be found. It may have been removed.', {
          type: 'error',
          action: { label: 'Open library', onClick: function () { Nav.go('library'); } }
        });
        return;
      }
      State.currentDocId = doc.id;
      State.data.lastDocId = doc.id;
      if (typeof Progress !== 'undefined') {
        Progress.touch(doc.id);
      }
      Storage.save();
      Nav.go('reader');
    },

    render() {
      const doc = Content.document(State.currentDocId);
      if (!doc) {
        const article = $('#docArticle');
        if (article) {
          article.innerHTML = '<div class="empty-state"><h3>Document unavailable</h3>' +
            '<p>This document could not be loaded. Your other documents and notes are unchanged.</p>' +
            '<button class="btn btn--primary btn--sm" type="button" data-go-library>Return to library</button></div>';
          const recover = article.querySelector('[data-go-library]');
          if (recover) recover.addEventListener('click', function () { Nav.go('library'); });
        }
        UI.toast('The document could not be loaded.', { type: 'error' });
        return;
      }

      const savedPercent = this.percent(doc.id);
      UI.header('Reading', doc.title);
      $('#readerCategory').textContent = doc.category;
      $('#readerTitle').textContent = doc.title;
      $('#readerMeta').textContent = doc.minutes + ' min read · ' + Content.wordCount(doc) + ' words';
      $('#docHeaderCategory').textContent = doc.category;
      $('#docHeaderTitle').textContent = doc.title;
      $('#docHeaderDesc').textContent = doc.description;
      const cover = $('#docCover');
      const coverImg = $('#docCoverImg');
      if (cover && coverImg) {
        if (doc.cover) {
          coverImg.src = doc.cover;
          coverImg.alt = doc.coverAlt || '';
          cover.hidden = false;
        } else {
          cover.hidden = true;
          coverImg.removeAttribute('src');
          coverImg.alt = '';
        }
      }
      $('#docHeaderMeta').innerHTML =
        '<li><svg class="icon icon--xs" aria-hidden="true"><use href="#i-book"></use></svg>' + doc.minutes + ' min read</li>' +
        '<li>' + Content.wordCount(doc) + ' words</li>' +
        '<li>' + this.sourceLabel(doc) + '</li>' +
        '<li>' + Content.questionCount(doc.id) + ' quiz questions</li>';
      $('#readingHint').hidden = State.data.prefs.hintDismissed === true;

      this.renderArticle(doc);
      Preferences.apply();
      this.updateBookmarkUI(doc.id);
      this.updateProgressUI(savedPercent);

      const reader = $('#readerScroll');
      const isNew = this.lastRenderedId !== doc.id;
      this.lastRenderedId = doc.id;
      if (isNew && reader) {
        window.requestAnimationFrame(function () {
          window.requestAnimationFrame(function () {
            const max = Math.max(0, reader.scrollHeight - reader.clientHeight);
            reader.scrollTop = (savedPercent / 100) * max;
          });
        });
      }
    },

    sourceLabel(doc) {
      if (doc.source === 'custom') return 'Your document';
      if (doc.source === 'synthetic') return 'Practice excerpt';
      return 'Original sample';
    },

    renderArticle(doc) {
      const article = $('#docArticle');
      if (!article) return;
      const previousScroll = $('#readerScroll') ? $('#readerScroll').scrollTop : 0;
      try {
        article.innerHTML = doc.blocks.map(function (block, index) {
          return Reading.blockHtml(block, index, doc);
        }).join('');
      } catch (error) {
        console.error('Document render failed', error);
        article.innerHTML = '<div class="empty-state"><h3>This document could not be displayed</h3>' +
          '<p>The content may contain an unsupported block. Your reading position and notes are safe.</p></div>';
        UI.toast('Document content could not be displayed.', { type: 'error' });
        return;
      }
      this.wrapGlossaryTerms();
      if ($('#readerScroll')) $('#readerScroll').scrollTop = previousScroll;
    },

    blockHtml(block, index, doc) {
      const blockId = 'b' + index;
      if (!block || typeof block.type !== 'string') {
        return '<p class="muted">[Unsupported content block]</p>';
      }
      if (block.type === 'h2') {
        return '<h2 id="sec-' + blockId + '" data-section="' + blockId + '">' + Utils.esc(block.text) + '</h2>';
      }
      if (block.type === 'h3') {
        return '<h3 id="sec-' + blockId + '" data-section="' + blockId + '">' + Utils.esc(block.text) + '</h3>';
      }
      if (block.type === 'p') {
        return '<p data-block="' + blockId + '">' + this.inlineText(block.text, blockId, doc) + '</p>';
      }
      if (block.type === 'quote') {
        return '<blockquote data-block="' + blockId + '">' + this.inlineText(block.text, blockId, doc) + '</blockquote>';
      }
      if (block.type === 'list') {
        const items = Array.isArray(block.items) ? block.items : [];
        return '<ul>' + items.map(function (item) {
          return '<li>' + Utils.esc(item) + '</li>';
        }).join('') + '</ul>';
      }
      if (block.type === 'table') {
        const headers = Array.isArray(block.headers) ? block.headers : [];
        const rows = Array.isArray(block.rows) ? block.rows : [];
        return '<div class="doc-table-wrap"><table class="doc-table">' +
          (block.caption ? '<caption>' + Utils.esc(block.caption) + '</caption>' : '') +
          '<thead><tr>' + headers.map(function (header) {
            return '<th scope="col">' + Utils.esc(header) + '</th>';
          }).join('') + '</tr></thead><tbody>' +
          rows.map(function (row) {
            return '<tr>' + row.map(function (cell, cellIndex) {
              return cellIndex === 0
                ? '<th scope="row">' + Utils.esc(cell) + '</th>'
                : '<td>' + Utils.esc(cell) + '</td>';
            }).join('') + '</tr>';
          }).join('') + '</tbody></table></div>';
      }
      if (block.type === 'img') {
        return '<figure class="doc-figure"><img src="' + Utils.esc(block.src) + '" alt="' + Utils.esc(block.alt || '') + '" loading="lazy">' +
          (block.alt ? '<figcaption>' + Utils.esc(block.alt) + '</figcaption>' : '') + '</figure>';
      }
      return '<p class="muted">[Unsupported block: ' + Utils.esc(block.type) + ']</p>';
    },

    /** Escapes paragraph text and inserts saved highlight marks. */
    inlineText(text, blockId, doc) {
      const source = String(text || '');
      if (typeof Annotations === 'undefined') return Utils.esc(source);
      const annotations = Annotations.forBlock(doc.id, blockId);
      if (!annotations.length) return Utils.esc(source);

      let html = '';
      let cursor = 0;
      annotations.slice().sort(function (a, b) { return a.start - b.start; }).forEach(function (annotation) {
        let start = annotation.start;
        let end = annotation.end;
        if (start < cursor || start >= source.length) return;
        // If an admin edited the text, try to recover the quoted phrase.
        if (source.slice(start, end) !== annotation.text) {
          const found = source.indexOf(annotation.text);
          if (found === -1) return;
          start = found;
          end = found + annotation.text.length;
          if (start < cursor) return;
        }
        html += Utils.esc(source.slice(cursor, start));
        html += '<mark class="ann-mark ann-' + Utils.esc(annotation.color) + '" data-ann="' + Utils.esc(annotation.id) + '" tabindex="0" role="button" aria-label="Annotation: ' +
          Utils.esc(annotation.note ? 'note attached' : annotation.color + ' highlight') + '">' +
          Utils.esc(source.slice(start, end)) + '</mark>';
        cursor = end;
      });
      html += Utils.esc(source.slice(cursor));
      return html;
    },

    /** Wrap the first few glossary words in each paragraph with buttons. */
    wrapGlossaryTerms() {
      if (typeof Glossary === 'undefined') return;
      const article = $('#docArticle');
      if (!article) return;
      const entries = Glossary.entriesForLinks();
      if (!entries.length) return;
      const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT, {
        acceptNode: function (node) {
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (parent.closest('.ann-mark, .gloss-term, h2, h3, .doc-title, figcaption, caption')) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      let wrapped = 0;
      nodes.forEach(function (node) {
        if (wrapped >= 7) return;
        const text = node.nodeValue;
        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          const pattern = new RegExp('(^|[^A-Za-z])(' + entry.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?=[^A-Za-z]|$)', 'i');
          const match = pattern.exec(text);
          if (!match) continue;
          const start = match.index + match[1].length;
          const end = start + match[2].length;
          const before = text.slice(0, start);
          const after = text.slice(end);
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'gloss-term';
          button.dataset.gloss = entry.id;
          button.textContent = text.slice(start, end);
          button.setAttribute('aria-label', 'Definition of ' + entry.term);
          button.title = 'Show definition of ' + entry.term;
          const parent = node.parentNode;
          if (before) parent.insertBefore(document.createTextNode(before), node);
          parent.insertBefore(button, node);
          if (after) parent.insertBefore(document.createTextNode(after), node);
          parent.removeChild(node);
          wrapped += 1;
          break;
        }
      });
    },

    percent(docId) {
      const record = State.data.progress[docId];
      return record ? Utils.clamp(record.percent, 0, 100) : 0;
    },

    handleScroll() {
      const reader = $('#readerScroll');
      if (!reader) return;
      const max = Math.max(1, reader.scrollHeight - reader.clientHeight);
      let percent = (reader.scrollTop / max) * 100;
      if (percent > 96.5) percent = 100;
      percent = Utils.clamp(percent, 0, 100);
      this.updateProgressUI(percent);
      this.markSections(percent);
      if (!this.scrollSave) {
        this.scrollSave = Utils.debounce(function () {
          Reading.persistPosition();
        }, 450);
      }
      this.scrollSave();
    },

    updateProgressUI(percent) {
      const value = Math.round(percent);
      const bar = $('#readerProgressBar');
      const fill = $('#readerProgressFill');
      const text = $('#readerProgressText');
      if (bar) bar.setAttribute('aria-valuenow', String(value));
      if (fill) fill.style.width = percent + '%';
      if (text) text.textContent = value + '%';
    },

    markSections(percent) {
      const docId = State.currentDocId;
      if (!docId) return;
      const reader = $('#readerScroll');
      const record = State.data.progress[docId];
      if (!reader || !record) return;
      const threshold = reader.scrollTop + reader.clientHeight * 0.35;
      const headings = $$('#docArticle [data-section]');
      headings.forEach(function (heading) {
        if (heading.offsetTop <= threshold) {
          record.sections[heading.dataset.section] = true;
        }
      });
      if (percent >= 99) record.sections.end = true;
    },

    persistPosition() {
      const docId = State.currentDocId;
      const reader = $('#readerScroll');
      if (!docId || !reader) return;
      const max = Math.max(1, reader.scrollHeight - reader.clientHeight);
      let percent = (reader.scrollTop / max) * 100;
      if (percent > 96.5) percent = 100;
      const record = State.data.progress[docId] || { percent: 0, seconds: 0, lastOpened: null, sections: {} };
      record.percent = Utils.clamp(percent, 0, 100);
      record.lastOpened = record.lastOpened || new Date().toISOString();
      State.data.progress[docId] = record;
      Storage.save();
    },

    resetProgress(docId, announce) {
      const record = State.data.progress[docId];
      if (record) {
        record.percent = 0;
        record.sections = {};
      }
      Storage.save();
      const reader = $('#readerScroll');
      if (reader && docId === State.currentDocId) reader.scrollTop = 0;
      this.updateProgressUI(0);
      if (announce) UI.toast('Reading position reset. Annotations and notes were kept.', { type: 'info' });
      UI.announce('Reading position reset');
    },

    markComplete() {
      const docId = State.currentDocId;
      if (!docId) return;
      const record = State.data.progress[docId] || { percent: 0, seconds: 0, lastOpened: null, sections: {} };
      record.percent = 100;
      record.sections.end = true;
      record.lastOpened = new Date().toISOString();
      State.data.progress[docId] = record;
      Storage.save();
      this.updateProgressUI(100);
      const reader = $('#readerScroll');
      if (reader) reader.scrollTop = reader.scrollHeight;
      UI.toast('Document marked as complete.', { type: 'success' });
      if (typeof Charts !== 'undefined') Charts.redrawAll();
    },

    toggleBookmark(docId) {
      const index = State.data.bookmarks.indexOf(docId);
      if (index === -1) {
        State.data.bookmarks.push(docId);
        UI.toast('Added to bookmarks.', { type: 'success' });
      } else {
        State.data.bookmarks.splice(index, 1);
        UI.toast('Removed from bookmarks.', { type: 'info' });
      }
      Storage.save();
      this.updateBookmarkUI(docId);
      const cardButton = $('[data-bookmark="' + docId + '"]');
      if (cardButton) {
        cardButton.setAttribute('aria-pressed', String(State.data.bookmarks.includes(docId)));
      }
    },

    updateBookmarkUI(docId) {
      const button = $('#bookmarkBtn');
      if (!button) return;
      const saved = State.data.bookmarks.includes(docId);
      button.setAttribute('aria-pressed', String(saved));
      $('#bookmarkBtnText').textContent = saved ? 'Bookmarked' : 'Bookmark';
    },

    toggleFocus(force) {
      const enable = typeof force === 'boolean' ? force : !document.body.classList.contains('focus-mode');
      document.body.classList.toggle('focus-mode', enable);
      const button = $('#focusBtn');
      if (button) {
        button.setAttribute('aria-pressed', String(enable));
        button.setAttribute('aria-label', enable ? 'Exit focus mode' : 'Enter focus mode');
        button.title = enable ? 'Exit focus mode (Alt+F)' : 'Focus mode (Alt+F)';
      }
      if (enable) {
        $('#settingsRail').classList.remove('is-open');
        $('#railScrim').hidden = true;
        UI.announce('Focus mode on. Press Escape to exit.');
      } else {
        UI.announce('Focus mode off.');
        if (button) button.focus();
      }
    },

    captureSelection() {
      const selection = window.getSelection();
      const article = $('#docArticle');
      if (!selection || selection.isCollapsed || !selection.rangeCount || !article) {
        $('#selectionBar').hidden = true;
        return;
      }
      const range = selection.getRangeAt(0);
      if (!article.contains(range.commonAncestorContainer)) {
        $('#selectionBar').hidden = true;
        return;
      }
      const block = range.commonAncestorContainer.nodeType === 1
        ? range.commonAncestorContainer.closest('[data-block]')
        : range.commonAncestorContainer.parentElement.closest('[data-block]');
      if (!block) {
        $('#selectionBar').hidden = true;
        return;
      }
      const selectedText = selection.toString();
      if (Utils.normalizeSpace(selectedText).length < 2) {
        $('#selectionBar').hidden = true;
        return;
      }
      const preRange = document.createRange();
      preRange.selectNodeContents(block);
      preRange.setEnd(range.startContainer, range.startOffset);
      let start = preRange.toString().length;
      let end = start + selectedText.length;
      if (!block.textContent.slice(start, end).trim()) {
        const leading = selectedText.length - selectedText.replace(/^\s+/, '').length;
        const cleaned = selectedText.trim();
        start += leading;
        end = start + cleaned.length;
      }
      const text = block.textContent.slice(start, end);
      if (!text || !text.trim()) {
        $('#selectionBar').hidden = true;
        return;
      }
      State.selection = {
        docId: State.currentDocId,
        blockId: block.dataset.block,
        start: start,
        end: end,
        text: text
      };
      const bar = $('#selectionBar');
      const rect = range.getBoundingClientRect();
      bar.hidden = false;
      const width = 330;
      let left = rect.left + rect.width / 2 - width / 2;
      left = Math.max(10, Math.min(window.innerWidth - width - 10, left));
      let top = rect.top - 52;
      if (top < 76) top = rect.bottom + 10;
      bar.style.left = left + 'px';
      bar.style.top = Math.max(76, top) + 'px';
      UI.announce('Text selected. Choose a highlight colour, add a note, or press Escape to cancel.');
    },

    openDetails() {
      const doc = Content.document(State.currentDocId);
      if (!doc) return;
      const record = State.data.progress[doc.id] || { percent: 0, seconds: 0, sections: {}, lastOpened: null };
      const annotations = State.data.annotations.filter(function (item) { return item.docId === doc.id; });
      const headings = doc.blocks.filter(function (block) { return block.type === 'h2' || block.type === 'h3'; });
      const detail = $('#docDetailsBody');
      detail.innerHTML =
        '<dl class="detail-list">' +
        '<div><dt>Category</dt><dd>' + Utils.esc(doc.category) + '</dd></div>' +
        '<div><dt>Source</dt><dd>' + this.sourceLabel(doc) + '</dd></div>' +
        '<div><dt>Length</dt><dd>' + Content.wordCount(doc) + ' words · ' + doc.minutes + ' min</dd></div>' +
        '<div><dt>Progress</dt><dd>' + Math.round(record.percent) + '%</dd></div>' +
        '<div><dt>Reading time</dt><dd>' + Utils.formatDuration(record.seconds) + '</dd></div>' +
        '<div><dt>Last opened</dt><dd>' + (record.lastOpened ? Utils.formatRelative(record.lastOpened) : 'Not started') + '</dd></div>' +
        '<div><dt>Annotations</dt><dd>' + annotations.length + '</dd></div>' +
        '<div><dt>Quiz questions</dt><dd>' + Content.questionCount(doc.id) + '</dd></div>' +
        '</dl>' +
        '<h3 class="mini-heading details-subheading">Sections</h3>' +
        '<ul class="checklist">' + headings.map(function (block, index) {
          const blockId = 'b' + doc.blocks.indexOf(block);
          const done = record.sections[blockId] || record.sections.end;
          return '<li><span class="status-badge ' + (done ? 'is-pass' : '') + '">' + (done ? 'Read' : 'Open') + '</span>' +
            '<span>' + Utils.esc(block.text) + '</span></li>';
        }).join('') + '</ul>';
      $('#detailsResetBtn').dataset.docId = doc.id;
      UI.openDialog('docDetailsDialog');
    }
  };

  Views.reader = function () { Reading.render(); };

  /* ======================================================================
     10. LIBRARY
     ====================================================================== */
  const Library = {
    bound: false,
    filters: { query: '', category: 'all', status: 'all', sort: 'recent' },

    init() {
      if (this.bound) return;
      this.bound = true;

      const search = $('#librarySearch');
      if (search) {
        search.addEventListener('input', Utils.debounce(function () {
          Library.filters.query = search.value;
          Library.render();
        }, 180));
      }
      ['libraryCategory', 'libraryStatus', 'librarySort'].forEach(function (id) {
        const element = document.getElementById(id);
        if (!element) return;
        element.addEventListener('change', function () {
          if (id === 'libraryCategory') Library.filters.category = element.value;
          if (id === 'libraryStatus') Library.filters.status = element.value;
          if (id === 'librarySort') Library.filters.sort = element.value;
          Library.render();
        });
      });
      const clear = $('#clearFiltersBtn');
      if (clear) clear.addEventListener('click', function () { Library.clearFilters(); });
      const emptyClear = $('#emptyClearBtn');
      if (emptyClear) emptyClear.addEventListener('click', function () { Library.clearFilters(); });
      const emptyRestore = $('#emptyRestoreBtn');
      if (emptyRestore) emptyRestore.addEventListener('click', function () { Library.restoreSamples(); });
      const restore = $('#restoreSamplesBtn');
      if (restore) restore.addEventListener('click', function () { Library.restoreSamples(); });

      const add = $('#addDocBtn');
      if (add) {
        add.addEventListener('click', function () {
          if (!Auth.require('manageContent', 'Only an admin can add documents.')) {
            return;
          }
          Nav.go('studio');
          window.setTimeout(function () {
            const field = $('#docTitle');
            if (field) field.focus();
          }, 250);
        });
      }

      const grid = $('#libraryGrid');
      if (grid) {
        grid.addEventListener('click', function (event) {
          const open = event.target.closest('[data-open]');
          if (open) {
            event.preventDefault();
            Reading.open(open.dataset.open);
            return;
          }
          const bookmark = event.target.closest('[data-bookmark]');
          if (bookmark) {
            Reading.toggleBookmark(bookmark.dataset.bookmark);
            return;
          }
          const details = event.target.closest('[data-details]');
          if (details) {
            Library.openDetails(details.dataset.details);
            return;
          }
          const remove = event.target.closest('[data-delete]');
          if (remove) {
            Library.confirmDelete(remove.dataset.delete);
          }
        });
      }

      const detailsReset = $('#detailsResetBtn');
      if (detailsReset) {
        detailsReset.addEventListener('click', function () {
          const id = detailsReset.dataset.docId;
          if (id) {
            Reading.resetProgress(id, false);
            UI.closeDialog('docDetailsDialog');
            UI.toast('Reading position reset for this document.', { type: 'info' });
          }
        });
      }
    },

    render() {
      const canManage = Auth.can('manageContent');
      const add = $('#addDocBtn');
      if (add) add.hidden = !canManage;
      const restore = $('#restoreSamplesBtn');
      if (restore) restore.hidden = !canManage || !State.data.removedDocs.length;

      const categories = Content.categories();
      const categorySelect = $('#libraryCategory');
      if (categorySelect) {
        const current = this.filters.category;
        categorySelect.innerHTML = '<option value="all">All categories</option>' + categories.map(function (category) {
          return '<option value="' + Utils.esc(category) + '">' + Utils.esc(category) + '</option>';
        }).join('');
        categorySelect.value = categories.includes(current) ? current : 'all';
        this.filters.category = categorySelect.value;
        const datalist = $('#categoryOptions');
        if (datalist) {
          datalist.innerHTML = categories.map(function (category) {
            return '<option value="' + Utils.esc(category) + '"></option>';
          }).join('');
        }
      }

      const all = Content.allDocuments();
      if (!all.length) {
        $('#libraryGrid').innerHTML = '';
        const empty = $('#libraryEmpty');
        empty.hidden = false;
        $('#libraryEmptyText').textContent = 'There are no documents available. Restore the sample library to start reading.';
        $('#emptyClearBtn').hidden = true;
        $('#emptyRestoreBtn').hidden = false;
        $('#libraryResultNote').textContent = '0 documents available';
        return;
      }
      $('#emptyClearBtn').hidden = false;

      const query = this.filters.query.trim().toLowerCase();
      let docs = all.filter(function (doc) {
        const matchesQuery = !query ||
          doc.title.toLowerCase().includes(query) ||
          doc.description.toLowerCase().includes(query) ||
          doc.category.toLowerCase().includes(query);
        const matchesCategory = Library.filters.category === 'all' || doc.category === Library.filters.category;
        const percent = Library.percent(doc.id);
        const matchesStatus = Library.filters.status === 'all' ||
          (Library.filters.status === 'unread' && percent === 0) ||
          (Library.filters.status === 'reading' && percent > 0 && percent < 95) ||
          (Library.filters.status === 'completed' && percent >= 95);
        return matchesQuery && matchesCategory && matchesStatus;
      });

      const progressRecord = function (doc) {
        return State.data.progress[doc.id] || { percent: 0, seconds: 0, lastOpened: null };
      };

      docs.sort(function (a, b) {
        if (Library.filters.sort === 'title') return a.title.localeCompare(b.title);
        if (Library.filters.sort === 'progress') return Library.percent(b.id) - Library.percent(a.id);
        if (Library.filters.sort === 'time') return (progressRecord(b).seconds || 0) - (progressRecord(a).seconds || 0);
        const aDate = progressRecord(a).lastOpened || '';
        const bDate = progressRecord(b).lastOpened || '';
        return bDate.localeCompare(aDate) || a.title.localeCompare(b.title);
      });

      $('#libraryCount').textContent = all.length + ' documents in your library · ' +
        all.filter(function (doc) { return doc.source === 'synthetic'; }).length + ' practice excerpts · ' +
        all.filter(function (doc) { return doc.source !== 'synthetic'; }).length + ' original and custom texts';
      $('#libraryResultNote').textContent = 'Showing ' + docs.length + ' of ' + all.length + ' documents.' +
        (query ? ' Search: “' + this.filters.query + '”.' : '');

      const grid = $('#libraryGrid');
      grid.innerHTML = docs.map(function (doc) {
        const record = progressRecord(doc);
        const percent = Math.round(record.percent);
        const status = percent >= 95 ? 'completed' : (percent > 0 ? 'reading' : 'unread');
        const saved = State.data.bookmarks.includes(doc.id);
        return '<article class="doc-card">' +
          (doc.cover ? '<a class="doc-card__cover" href="#/reader" data-open="' + doc.id + '" tabindex="-1" aria-hidden="true">' +
            '<img src="' + Utils.esc(doc.cover) + '" alt="" loading="lazy"></a>' : '') +
          '<div class="doc-card__top">' +
            '<span class="doc-card__cat">' + Utils.esc(doc.category) + '</span>' +
            '<button class="bookmark-toggle" type="button" data-bookmark="' + doc.id + '" aria-pressed="' + saved + '" aria-label="' +
              (saved ? 'Remove bookmark: ' : 'Bookmark: ') + Utils.esc(doc.title) + '">' +
              '<svg class="icon icon--sm" aria-hidden="true"><use href="#i-bookmark"></use></svg></button>' +
          '</div>' +
          '<h3 class="doc-card__title"><a href="#/reader" data-open="' + doc.id + '">' + Utils.esc(doc.title) + '</a></h3>' +
          '<p class="doc-card__desc">' + Utils.esc(doc.description) + '</p>' +
          '<div class="doc-card__meta">' +
            '<span><span class="status-dot status-dot--' + status + '" aria-hidden="true"></span>' +
              (status === 'completed' ? 'Completed' : (status === 'reading' ? 'In progress' : 'Not started')) + '</span>' +
            '<span class="dot-sep" aria-hidden="true"></span>' +
            '<span>' + doc.minutes + ' min</span>' +
            '<span class="dot-sep" aria-hidden="true"></span>' +
            '<span>' + Content.wordCount(doc) + ' words</span>' +
            '<span class="dot-sep" aria-hidden="true"></span>' +
            '<span>' + Reading.sourceLabel(doc) + '</span>' +
          '</div>' +
          '<div class="doc-progress">' +
            '<div class="doc-progress__head"><span>' + percent + '% read</span><span>' + Utils.formatDuration(record.seconds) + '</span></div>' +
            '<div class="progressbar"><span data-progress-width="' + percent + '"></span></div>' +
          '</div>' +
          '<div class="doc-card__actions">' +
            '<button class="btn btn--primary btn--sm" type="button" data-open="' + doc.id + '">' +
              (percent > 0 && percent < 95 ? 'Continue' : 'Open') + '</button>' +
            '<button class="btn btn--quiet btn--sm" type="button" data-details="' + doc.id + '">Details</button>' +
            (canManage ? '<button class="icon-btn icon-btn--sm" type="button" data-delete="' + doc.id + '" aria-label="Delete ' + Utils.esc(doc.title) + '" title="Delete document"><svg class="icon icon--sm" aria-hidden="true"><use href="#i-trash"></use></svg></button>' : '') +
          '</div>' +
        '</article>';
      }).join('');

      // Progress widths are applied as live values, not inline styles in markup.
      grid.querySelectorAll('[data-progress-width]').forEach(function (bar) {
        bar.style.width = bar.dataset.progressWidth + '%';
      });

      const empty = $('#libraryEmpty');
      empty.hidden = docs.length > 0;
      if (!docs.length) {
        $('#libraryEmptyText').textContent = 'No documents match these filters. Clear the filters to see all ' + all.length + ' documents.';
        $('#emptyRestoreBtn').hidden = !State.data.removedDocs.length;
      }
    },

    percent(docId) {
      const record = State.data.progress[docId];
      return record ? Utils.clamp(record.percent, 0, 100) : 0;
    },

    clearFilters() {
      this.filters = { query: '', category: 'all', status: 'all', sort: 'recent' };
      if ($('#librarySearch')) $('#librarySearch').value = '';
      if ($('#libraryCategory')) $('#libraryCategory').value = 'all';
      if ($('#libraryStatus')) $('#libraryStatus').value = 'all';
      if ($('#librarySort')) $('#librarySort').value = 'recent';
      this.render();
      UI.announce('Library filters cleared');
    },

    openDetails(docId) {
      const doc = Content.document(docId);
      if (!doc) return;
      const record = State.data.progress[docId] || { percent: 0, seconds: 0, lastOpened: null };
      const annotationCount = State.data.annotations.filter(function (item) { return item.docId === docId; }).length;
      $('#docDetailsBody').innerHTML =
        '<p class="dialog-sub">' + Utils.esc(doc.description) + '</p>' +
        '<dl class="detail-list">' +
        '<div><dt>Category</dt><dd>' + Utils.esc(doc.category) + '</dd></div>' +
        '<div><dt>Source</dt><dd>' + Reading.sourceLabel(doc) + '</dd></div>' +
        '<div><dt>Length</dt><dd>' + Content.wordCount(doc) + ' words · ' + doc.minutes + ' min</dd></div>' +
        '<div><dt>Progress</dt><dd>' + Math.round(record.percent) + '%</dd></div>' +
        '<div><dt>Reading time</dt><dd>' + Utils.formatDuration(record.seconds) + '</dd></div>' +
        '<div><dt>Annotations</dt><dd>' + annotationCount + '</dd></div>' +
        '<div><dt>Quiz questions</dt><dd>' + Content.questionCount(docId) + '</dd></div>' +
        '<div><dt>Last opened</dt><dd>' + (record.lastOpened ? Utils.formatRelative(record.lastOpened) : 'Not started') + '</dd></div>' +
        '</dl>';
      $('#detailsResetBtn').dataset.docId = docId;
      UI.openDialog('docDetailsDialog');
    },

    confirmDelete(docId) {
      if (!Auth.require('manageContent', 'Only an admin can remove documents.')) return;
      const doc = Content.document(docId);
      if (!doc) return;
      UI.confirm({
        title: 'Remove this document?',
        message: '“' + doc.title + '” will be removed from your library. Its notes, highlights and progress are kept and return if you undo. You can also restore samples from Settings.',
        confirmLabel: 'Remove document',
        danger: true,
        onConfirm: function () {
          if (!State.data.removedDocs.includes(docId)) State.data.removedDocs.push(docId);
          if (State.data.lastDocId === docId) State.data.lastDocId = null;
          Storage.save();
          Library.render();
          if (typeof Charts !== 'undefined') Charts.redrawAll();
          UI.toast('Document removed from the library.', {
            type: 'success',
            action: {
              label: 'Undo',
              onClick: function () {
                State.data.removedDocs = State.data.removedDocs.filter(function (id) { return id !== docId; });
                Storage.save();
                Library.render();
                UI.toast('Document restored.');
              }
            }
          });
        }
      });
    },

    restoreSamples() {
      const removed = State.data.removedDocs;
      if (!removed.length) {
        UI.toast('No removed sample documents need restoring.', { type: 'info' });
        return;
      }
      const count = removed.length;
      const snapshot = removed.slice();
      State.data.removedDocs = [];
      Storage.save();
      this.render();
      if (typeof Charts !== 'undefined') Charts.redrawAll();
      UI.toast(count + ' ' + Utils.plural(count, 'document') + ' restored to the library.', {
        type: 'success',
        action: {
          label: 'Undo',
          onClick: function () {
            State.data.removedDocs = snapshot;
            Storage.save();
            Library.render();
          }
        }
      });
    }
  };

  Views.library = function () { Library.render(); };

  /* ======================================================================
     11. ANNOTATIONS — highlights, notes and the notes view
     ====================================================================== */
  const Annotations = {
    bound: false,

    all() {
      return State.data.annotations;
    },

    forBlock(docId, blockId) {
      return this.all()
        .filter(function (item) { return item.docId === docId && item.blockId === blockId; })
        .sort(function (a, b) { return a.start - b.start; });
    },

    forDoc(docId) {
      return this.all().filter(function (item) { return item.docId === docId; });
    },

    find(id) {
      return this.all().find(function (item) { return item.id === id; }) || null;
    },

    /** Locate the plain-text block that an annotation refers to. */
    blockText(docId, blockId) {
      const doc = Content.document(docId);
      if (!doc) return null;
      const index = Number(String(blockId).replace(/^b/, ''));
      const block = doc.blocks[index];
      if (!block) return null;
      if (block.type !== 'p' && block.type !== 'quote') return null;
      return block.text || '';
    },

    init() {
      if (this.bound) return;
      this.bound = true;

      const form = $('#noteForm');
      if (form) {
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          Annotations.saveNote();
        });
      }

      const search = $('#notesSearch');
      if (search) {
        search.addEventListener('input', Utils.debounce(function () {
          Annotations.render();
        }, 160));
      }
      ['notesDocFilter', 'notesColorFilter'].forEach(function (id) {
        const element = document.getElementById(id);
        if (element) element.addEventListener('change', function () { Annotations.render(); });
      });

      const list = $('#annotationList');
      if (list) {
        list.addEventListener('click', function (event) {
          const open = event.target.closest('[data-ann-open]');
          if (open) {
            Annotations.openInDocument(open.dataset.annOpen);
            return;
          }
          const edit = event.target.closest('[data-ann-edit]');
          if (edit) {
            Annotations.openEditor(edit.dataset.annEdit);
            return;
          }
          const remove = event.target.closest('[data-ann-delete]');
          if (remove) {
            Annotations.remove(remove.dataset.annDelete);
          }
        });
      }
    },

    /** Create a highlight from a captured text selection. */
    create(selection, color, note, options) {
      if (!selection) return false;
      const source = this.blockText(selection.docId, selection.blockId);
      if (source == null) {
        UI.toast('Highlights can only be added to paragraphs and quotes.', { type: 'error' });
        return false;
      }

      let start = Math.max(0, Math.round(selection.start));
      let end = Math.min(source.length, Math.round(selection.end));
      if (end <= start) {
        UI.toast('Select at least a few characters before highlighting.', { type: 'error' });
        return false;
      }
      // Keep offsets honest if the text changed after the selection was made.
      if (source.slice(start, end) !== selection.text) {
        const found = source.indexOf(selection.text);
        if (found === -1) {
          UI.toast('The selected text could not be matched. Please select it again.', { type: 'error' });
          return false;
        }
        start = found;
        end = found + selection.text.length;
      }

      const overlaps = this.forBlock(selection.docId, selection.blockId).some(function (item) {
        return start < item.end && end > item.start;
      });
      if (overlaps) {
        UI.toast('That passage already has a highlight. Open the existing one to edit it.', { type: 'info' });
        return false;
      }

      const annotation = {
        id: Utils.uid('ann'),
        docId: selection.docId,
        blockId: selection.blockId,
        start: start,
        end: end,
        text: source.slice(start, end),
        color: HIGHLIGHT_COLORS.includes(color) ? color : 'yellow',
        note: String(note || '').slice(0, LIMITS.noteLength),
        createdAt: new Date().toISOString(),
        updatedAt: null
      };
      this.all().push(annotation);
      Storage.save();
      this.refreshReader();
      this.hideSelectionBar();
      if (!options || options.silent !== true) {
        UI.toast(annotation.note ? 'Highlight and note saved.' : 'Highlight saved.', { type: 'success' });
      }
      if (typeof Progress !== 'undefined') Progress.refreshStats();
      return true;
    },

    openNoteDialog(selection) {
      if (!selection) return;
      State.selection = selection;
      State.editingAnnotationId = null;
      $('#noteDialogTitle').textContent = 'Add annotation';
      $('#noteSaveBtn').textContent = 'Save annotation';
      $('#noteQuote').textContent = selection.text;
      $('#noteText').value = '';
      const radios = $$('#noteColors input[name="noteColor"]');
      radios.forEach(function (radio) { radio.checked = radio.value === 'yellow'; });
      $('#noteError').hidden = true;
      $('#noteError').textContent = '';
      UI.openDialog('noteDialog');
      window.setTimeout(function () { $('#noteText').focus(); }, 60);
    },

    openEditor(annotationId) {
      const annotation = this.find(annotationId);
      if (!annotation) return;
      State.editingAnnotationId = annotationId;
      State.selection = {
        docId: annotation.docId,
        blockId: annotation.blockId,
        start: annotation.start,
        end: annotation.end,
        text: annotation.text
      };
      $('#noteDialogTitle').textContent = 'Edit annotation';
      $('#noteSaveBtn').textContent = 'Update annotation';
      $('#noteQuote').textContent = annotation.text;
      $('#noteText').value = annotation.note || '';
      const radios = $$('#noteColors input[name="noteColor"]');
      radios.forEach(function (radio) { radio.checked = radio.value === annotation.color; });
      $('#noteError').hidden = true;
      UI.openDialog('noteDialog');
      window.setTimeout(function () { $('#noteText').focus(); }, 60);
    },

    saveNote() {
      const note = $('#noteText').value.trim();
      const selectedColor = $('#noteColors input[name="noteColor"]:checked');
      const color = selectedColor ? selectedColor.value : 'yellow';
      const error = $('#noteError');

      if (note.length > LIMITS.noteLength) {
        error.hidden = false;
        error.textContent = 'Notes are limited to ' + LIMITS.noteLength + ' characters.';
        return;
      }

      if (State.editingAnnotationId) {
        this.update(State.editingAnnotationId, { note: note, color: color });
        UI.closeDialog('noteDialog');
        State.editingAnnotationId = null;
        return;
      }

      if (!State.selection) {
        error.hidden = false;
        error.textContent = 'Select some text first, then add your note.';
        return;
      }

      const created = this.create(State.selection, color, note);
      if (created) {
        UI.closeDialog('noteDialog');
      } else {
        error.hidden = false;
        error.textContent = 'This highlight could not be saved. Please close the dialog and select the text again.';
      }
    },

    update(annotationId, changes) {
      const annotation = this.find(annotationId);
      if (!annotation) return;
      if (changes.note != null) annotation.note = String(changes.note).slice(0, LIMITS.noteLength);
      if (changes.color && HIGHLIGHT_COLORS.includes(changes.color)) annotation.color = changes.color;
      annotation.updatedAt = new Date().toISOString();
      Storage.save();
      this.refreshReader();
      this.render();
      UI.toast('Annotation updated.', { type: 'success' });
      if (typeof Progress !== 'undefined') Progress.refreshStats();
    },

    remove(annotationId) {
      const index = this.all().findIndex(function (item) { return item.id === annotationId; });
      if (index === -1) return;
      const snapshot = this.all()[index];
      this.all().splice(index, 1);
      Storage.save();
      this.refreshReader();
      this.render();
      if (typeof Progress !== 'undefined') Progress.refreshStats();
      UI.toast('Annotation deleted.', {
        type: 'success',
        action: {
          label: 'Undo',
          onClick: function () {
            Annotations.all().splice(index, 0, snapshot);
            Storage.save();
            Annotations.refreshReader();
            Annotations.render();
            if (typeof Progress !== 'undefined') Progress.refreshStats();
            UI.toast('Annotation restored.');
          }
        }
      });
    },

    refreshReader() {
      if (State.view !== 'reader' || !State.currentDocId) return;
      const doc = Content.document(State.currentDocId);
      if (doc) Reading.renderArticle(doc);
    },

    hideSelectionBar() {
      const bar = $('#selectionBar');
      if (bar) bar.hidden = true;
      const selection = window.getSelection();
      if (selection && selection.removeAllRanges) selection.removeAllRanges();
    },

    openInDocument(annotationId) {
      const annotation = this.find(annotationId);
      if (!annotation) return;
      const exists = Content.document(annotation.docId);
      if (!exists) {
        UI.toast('The document for this note is no longer available.', { type: 'error' });
        return;
      }
      Reading.open(annotation.docId);
      window.setTimeout(function () {
        const mark = document.querySelector('[data-ann="' + annotationId + '"]');
        if (mark) {
          mark.scrollIntoView({ block: 'center', behavior: Preferences.prefs().reducedMotion ? 'auto' : 'smooth' });
          mark.classList.add('ann-flash');
          window.setTimeout(function () { mark.classList.remove('ann-flash'); }, 800);
        }
      }, 260);
    },

    render() {
      const list = $('#annotationList');
      if (!list) return;

      const docSelect = $('#notesDocFilter');
      if (docSelect) {
        const current = docSelect.value || 'all';
        const docsWithNotes = {};
        this.all().forEach(function (item) { docsWithNotes[item.docId] = true; });
        const options = Content.allDocuments()
          .filter(function (doc) { return docsWithNotes[doc.id]; })
          .sort(function (a, b) { return a.title.localeCompare(b.title); });
        docSelect.innerHTML = '<option value="all">All documents</option>' + options.map(function (doc) {
          return '<option value="' + Utils.esc(doc.id) + '">' + Utils.esc(doc.title) + '</option>';
        }).join('');
        docSelect.value = options.some(function (doc) { return doc.id === current; }) ? current : 'all';
      }

      const query = ($('#notesSearch') ? $('#notesSearch').value : '').trim().toLowerCase();
      const docFilter = docSelect ? docSelect.value : 'all';
      const colorFilter = $('#notesColorFilter') ? $('#notesColorFilter').value : 'all';

      const items = this.all().filter(function (item) {
        if (docFilter !== 'all' && item.docId !== docFilter) return false;
        if (colorFilter !== 'all' && item.color !== colorFilter) return false;
        if (!query) return true;
        return (item.text + ' ' + item.note).toLowerCase().includes(query);
      }).sort(function (a, b) {
        return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt));
      });

      const total = this.all().length;
      const count = $('#notesCount');
      if (count) {
        count.textContent = total === 0
          ? 'Your annotations live beside the original text, never inside it.'
          : total + ' ' + Utils.plural(total, 'annotation') + ' saved in this browser.';
      }
      const resultNote = $('#notesResultNote');
      if (resultNote) {
        resultNote.textContent = 'Showing ' + items.length + ' of ' + total + ' annotations' +
          (query ? ' · search “' + query + '”' : '') + '.';
      }

      if (!items.length) {
        list.innerHTML = '';
        const empty = $('#notesEmpty');
        if (empty) {
          empty.hidden = false;
          const heading = empty.querySelector('h3');
          if (heading) {
            heading.textContent = total === 0 ? 'No annotations yet' : 'No annotations match';
          }
          const text = empty.querySelector('p');
          if (text) {
            text.textContent = total === 0
              ? 'Open a document, select a sentence, and choose a highlight colour. Your notes will appear here.'
              : 'Try a different search, document or colour filter.';
          }
        }
        return;
      }

      const empty = $('#notesEmpty');
      if (empty) empty.hidden = true;

      list.innerHTML = items.map(function (item) {
        const doc = Content.document(item.docId);
        const title = doc ? doc.title : 'Removed document';
        const colorLabel = item.color.charAt(0).toUpperCase() + item.color.slice(1);
        return '<article class="annotation-card">' +
          '<div class="annotation-quote annotation-quote--' + Utils.esc(item.color) + '">' +
            '<blockquote>' + Utils.esc(item.text) + '</blockquote>' +
            '<p class="annotation-meta">' +
              '<span class="chip chip--soft">' + Utils.esc(colorLabel) + '</span>' +
              '<span>' + Utils.esc(title) + '</span>' +
              '<span>·</span>' +
              '<span>' + Utils.formatRelative(item.createdAt) + '</span>' +
            '</p>' +
            '<div class="annotation-actions">' +
              '<button class="btn btn--quiet btn--xs" type="button" data-ann-open="' + Utils.esc(item.id) + '">Open in document</button>' +
              '<button class="btn btn--quiet btn--xs" type="button" data-ann-edit="' + Utils.esc(item.id) + '">Edit</button>' +
              '<button class="btn btn--quiet btn--xs" type="button" data-ann-delete="' + Utils.esc(item.id) + '">Delete</button>' +
            '</div>' +
          '</div>' +
          '<div class="annotation-note' + (item.note ? '' : ' annotation-note--empty') + '">' +
            '<strong>Note</strong>' +
            (item.note ? Utils.esc(item.note) : 'No written note. Only the passage is highlighted.') +
          '</div>' +
        '</article>';
      }).join('');
    }
  };

  Views.notes = function () { Annotations.render(); };

  /* ======================================================================
     12. GLOSSARY — lookup popover, search and saved vocabulary
     ====================================================================== */
  const Glossary = {
    bound: false,
    activeId: null,

    init() {
      if (this.bound) return;
      this.bound = true;

      const search = $('#glossarySearch');
      if (search) {
        search.addEventListener('input', Utils.debounce(function () { Glossary.render(); }, 160));
      }
      const category = $('#glossaryCategory');
      if (category) category.addEventListener('change', function () { Glossary.render(); });
      const reset = $('#glossaryResetBtn');
      if (reset) {
        reset.addEventListener('click', function () {
          if ($('#glossarySearch')) $('#glossarySearch').value = '';
          if (category) category.value = 'all';
          Glossary.render();
        });
      }

      const list = $('#glossaryList');
      if (list) {
        list.addEventListener('click', function (event) {
          const define = event.target.closest('[data-gloss-open]');
          if (define) {
            Glossary.open(define.dataset.glossOpen, define);
            return;
          }
          const toggle = event.target.closest('[data-gloss-save]');
          if (toggle) {
            if (Glossary.isSavedById(toggle.dataset.glossSave)) {
              Glossary.removeById(toggle.dataset.glossSave);
            } else {
              Glossary.saveById(toggle.dataset.glossSave);
            }
          }
        });
      }

      const vocab = $('#vocabList');
      if (vocab) {
        vocab.addEventListener('click', function (event) {
          const remove = event.target.closest('[data-vocab-remove]');
          if (remove) Glossary.removeVocab(remove.dataset.vocabRemove);
        });
      }
      const clear = $('#clearVocabBtn');
      if (clear) {
        clear.addEventListener('click', function () {
          if (!State.data.vocabulary.length) {
            UI.toast('Your vocabulary is already empty.', { type: 'info' });
            return;
          }
          UI.confirm({
            title: 'Clear saved vocabulary?',
            message: 'This removes ' + State.data.vocabulary.length + ' saved ' +
              Utils.plural(State.data.vocabulary.length, 'word') + '. Your highlights and notes are not affected.',
            confirmLabel: 'Clear vocabulary',
            onConfirm: function () {
              State.data.vocabulary = [];
              Storage.save();
              Glossary.render();
              Progress.refreshStats();
              UI.toast('Vocabulary cleared.');
            }
          });
        });
      }

      const close = $('#glossCloseBtn');
      if (close) close.addEventListener('click', function () { Glossary.close(); });
      const save = $('#glossSaveBtn');
      if (save) {
        save.addEventListener('click', function () {
          if (!Glossary.activeId) return;
          if (Glossary.isSavedById(Glossary.activeId)) {
            Glossary.removeById(Glossary.activeId);
          } else {
            Glossary.saveById(Glossary.activeId);
          }
        });
      }

      document.addEventListener('click', function (event) {
        const pop = $('#glossaryPopover');
        if (!pop || pop.hidden) return;
        if (pop.contains(event.target)) return;
        if (event.target.closest('.gloss-term, [data-gloss-open]')) return;
        Glossary.close();
      });
    },

    /** Entries that are safe to link inside reading text. */
    entriesForLinks() {
      return Content.allGlossary().filter(function (entry) {
        return entry.term && entry.term.length >= 4 && entry.term.indexOf(' ') === -1;
      });
    },

    open(id, anchor) {
      const entry = Content.glossaryEntry(id);
      if (!entry) return;
      this.activeId = id;
      const pop = $('#glossaryPopover');
      if (!pop) return;
      $('#glossPopCategory').textContent = entry.category || 'Glossary';
      $('#glossPopTitle').textContent = entry.term;
      $('#glossPopDef').textContent = entry.definition;
      $('#glossPopExample').textContent = entry.example ? 'Example: ' + entry.example : '';
      $('#glossPopExample').hidden = !entry.example;
      this.updateSaveButton(entry);
      pop.hidden = false;

      if (anchor && anchor.getBoundingClientRect) {
        const rect = anchor.getBoundingClientRect();
        const width = Math.min(360, window.innerWidth - 24);
        let left = rect.left + rect.width / 2 - width / 2;
        left = Math.max(12, Math.min(window.innerWidth - width - 12, left));
        let top = rect.bottom + 8;
        const estimated = pop.offsetHeight || 220;
        if (top + estimated > window.innerHeight - 12) {
          top = Math.max(12, rect.top - estimated - 8);
        }
        pop.style.left = left + 'px';
        pop.style.top = top + 'px';
      }
      $('#glossCloseBtn').focus({ preventScroll: true });
    },

    close() {
      const pop = $('#glossaryPopover');
      if (pop) pop.hidden = true;
      this.activeId = null;
    },

    updateSaveButton(entry) {
      const button = $('#glossSaveBtn');
      if (!button) return;
      const saved = this.isSaved(entry.term);
      button.textContent = saved ? 'Remove from vocabulary' : 'Save to vocabulary';
      button.className = 'btn ' + (saved ? 'btn--quiet' : 'btn--primary') + ' btn--sm';
    },

    isSaved(term) {
      const key = String(term || '').toLowerCase();
      return State.data.vocabulary.some(function (entry) { return entry.term.toLowerCase() === key; });
    },

    isSavedById(id) {
      const entry = Content.glossaryEntry(id);
      return entry ? this.isSaved(entry.term) : false;
    },

    saveById(id) {
      const entry = Content.glossaryEntry(id);
      if (!entry) return;
      if (this.isSaved(entry.term)) {
        UI.toast('That word is already in your vocabulary.', { type: 'info' });
        return;
      }
      State.data.vocabulary.push({
        id: Utils.uid('vocab'),
        term: entry.term,
        definition: entry.definition,
        category: entry.category,
        addedAt: new Date().toISOString()
      });
      Storage.save();
      this.updateSaveButton(entry);
      this.render();
      Progress.refreshStats();
      UI.toast('“' + entry.term + '” saved to your vocabulary.', { type: 'success' });
    },

    removeById(id) {
      const entry = Content.glossaryEntry(id);
      if (!entry) return;
      const key = entry.term.toLowerCase();
      const index = State.data.vocabulary.findIndex(function (item) { return item.term.toLowerCase() === key; });
      if (index === -1) return;
      State.data.vocabulary.splice(index, 1);
      Storage.save();
      this.updateSaveButton(entry);
      this.render();
      Progress.refreshStats();
      UI.toast('Removed from vocabulary.', { type: 'info' });
    },

    removeVocab(vocabId) {
      const index = State.data.vocabulary.findIndex(function (item) { return item.id === vocabId; });
      if (index === -1) return;
      const snapshot = State.data.vocabulary[index];
      State.data.vocabulary.splice(index, 1);
      Storage.save();
      this.render();
      Progress.refreshStats();
      UI.toast('Removed from vocabulary.', {
        type: 'info',
        action: {
          label: 'Undo',
          onClick: function () {
            State.data.vocabulary.splice(index, 0, snapshot);
            Storage.save();
            Glossary.render();
            Progress.refreshStats();
          }
        }
      });
    },

    render() {
      const list = $('#glossaryList');
      if (!list) return;

      const categorySelect = $('#glossaryCategory');
      if (categorySelect) {
        const current = categorySelect.value || 'all';
        const categories = Content.glossaryCategories();
        categorySelect.innerHTML = '<option value="all">All categories</option>' + categories.map(function (category) {
          return '<option value="' + Utils.esc(category) + '">' + Utils.esc(category) + '</option>';
        }).join('');
        categorySelect.value = categories.includes(current) ? current : 'all';
      }

      const query = ($('#glossarySearch') ? $('#glossarySearch').value : '').trim().toLowerCase();
      const category = categorySelect ? categorySelect.value : 'all';
      const all = Content.allGlossary();
      const items = all.filter(function (entry) {
        if (category !== 'all' && entry.category !== category) return false;
        if (!query) return true;
        return (entry.term + ' ' + entry.definition + ' ' + (entry.example || '')).toLowerCase().includes(query);
      });

      const count = $('#glossaryCount');
      if (count) {
        count.textContent = all.length + ' plain-language ' + Utils.plural(all.length, 'definition') +
          ' for words across the library.';
      }
      const resultNote = $('#glossaryResultNote');
      if (resultNote) {
        resultNote.textContent = 'Showing ' + items.length + ' of ' + all.length + ' terms' +
          (query ? ' · search “' + query + '”' : '') + '.';
      }

      if (!items.length) {
        list.innerHTML = '';
        $('#glossaryEmpty').hidden = false;
      } else {
        $('#glossaryEmpty').hidden = true;
        list.innerHTML = items.map(function (entry) {
          const saved = Glossary.isSaved(entry.term);
          return '<li class="glossary-item">' +
            '<div class="glossary-item__head">' +
              '<button class="glossary-term-btn" type="button" data-gloss-open="' + Utils.esc(entry.id) + '">' +
                Utils.esc(entry.term) + '</button>' +
              '<span class="chip chip--soft">' + Utils.esc(entry.category) + '</span>' +
            '</div>' +
            '<p class="glossary-def">' + Utils.esc(entry.definition) + '</p>' +
            (entry.example ? '<p class="glossary-example">Example: ' + Utils.esc(entry.example) + '</p>' : '') +
            '<div class="glossary-item__actions">' +
              '<button class="btn ' + (saved ? 'btn--quiet' : 'btn--primary') + ' btn--xs" type="button" ' +
                'data-gloss-save="' + Utils.esc(entry.id) + '">' +
                (saved ? 'Saved — remove' : 'Save to vocabulary') +
              '</button>' +
            '</div>' +
          '</li>';
        }).join('');
      }

      this.renderVocabulary();
    },

    renderVocabulary() {
      const list = $('#vocabList');
      if (!list) return;
      const vocabulary = State.data.vocabulary.slice().sort(function (a, b) {
        return String(b.addedAt).localeCompare(String(a.addedAt));
      });
      const chip = $('#vocabCountChip');
      if (chip) chip.textContent = String(vocabulary.length);
      const empty = $('#vocabEmpty');
      if (empty) empty.hidden = vocabulary.length > 0;
      const clear = $('#clearVocabBtn');
      if (clear) clear.disabled = vocabulary.length === 0;

      list.innerHTML = vocabulary.map(function (entry) {
        return '<li class="vocab-item">' +
          '<div class="vocab-item__body">' +
            '<p class="vocab-item__term">' + Utils.esc(entry.term) + '</p>' +
            '<p class="vocab-item__def">' + Utils.esc(entry.definition) + '</p>' +
          '</div>' +
          '<button class="icon-btn icon-btn--sm" type="button" data-vocab-remove="' + Utils.esc(entry.id) + '" ' +
            'aria-label="Remove ' + Utils.esc(entry.term) + ' from vocabulary" title="Remove">' +
            '<svg class="icon icon--sm" aria-hidden="true"><use href="#i-close"></use></svg>' +
          '</button>' +
        '</li>';
      }).join('');
    }
  };

  Views.glossary = function () { Glossary.render(); };

  /* ======================================================================
     13. PROGRESS — reading time, statistics and dashboard data
     ====================================================================== */
  const Progress = {
    timer: null,
    lastTick: 0,
    bound: false,

    init() {
      if (this.bound) return;
      this.bound = true;
      this.lastTick = Date.now();
      this.timer = window.setInterval(function () { Progress.tick(); }, 5000);
      document.addEventListener('visibilitychange', function () {
        Progress.lastTick = Date.now();
      });
    },

    tick() {
      const now = Date.now();
      const elapsed = Math.min(60, Math.round((now - this.lastTick) / 1000));
      this.lastTick = now;
      if (elapsed < 1) return;
      if (document.visibilityState !== 'visible') return;
      if (State.view !== 'reader' || !State.currentDocId) return;
      if (State.testRunning) return;
      const record = State.data.progress[State.currentDocId];
      if (!record) return;
      record.seconds = (record.seconds || 0) + elapsed;
      const key = Utils.todayKey();
      State.data.activity[key] = (State.data.activity[key] || 0) + elapsed;
      Storage.save();
    },

    /** Record that a document was opened (history + last opened). */
    touch(docId) {
      const doc = Content.document(docId);
      if (!doc) return;
      const now = new Date().toISOString();
      const record = State.data.progress[docId] || { percent: 0, seconds: 0, lastOpened: null, sections: {} };
      record.lastOpened = now;
      if (!record.sections) record.sections = {};
      State.data.progress[docId] = record;
      State.data.lastDocId = docId;
      State.data.history = State.data.history.filter(function (entry) { return entry.docId !== docId; });
      State.data.history.unshift({ docId: docId, at: now });
      State.data.history = State.data.history.slice(0, APP.maxHistory);
      this.lastTick = Date.now();
      Storage.save();
    },

    refreshStats() {
      if (State.view === 'dashboard') this.renderDashboard();
      if (State.view === 'progress') this.render();
      UI.syncStorageMeter();
    },

    stats() {
      const docs = Content.allDocuments();
      const progress = State.data.progress;
      const started = docs.filter(function (doc) {
        const record = progress[doc.id];
        return record && (record.percent > 0 || record.seconds > 0 || record.lastOpened);
      });
      const completed = docs.filter(function (doc) {
        const record = progress[doc.id];
        return record && record.percent >= 95;
      });
      const totalSeconds = Object.keys(progress).reduce(function (total, id) {
        return total + (Number(progress[id].seconds) || 0);
      }, 0);
      const average = started.length
        ? started.reduce(function (total, doc) { return total + (Number(progress[doc.id].percent) || 0); }, 0) / started.length
        : 0;
      return {
        documents: docs.length,
        started: started.length,
        completed: completed.length,
        bookmarks: State.data.bookmarks.length,
        totalSeconds: totalSeconds,
        average: average,
        streak: this.streak(),
        annotations: State.data.annotations.length,
        vocabulary: State.data.vocabulary.length,
        todaySeconds: State.data.activity[Utils.todayKey()] || 0
      };
    },

    weekData() {
      return Utils.lastNDays(7).map(function (day) {
        const seconds = Number(State.data.activity[day.key]) || 0;
        const documents = State.data.history.filter(function (entry) {
          return entry.at && Utils.dayKey(entry.at) === day.key;
        }).length;
        return {
          key: day.key,
          label: day.label,
          fullLabel: day.fullLabel,
          seconds: seconds,
          minutes: Math.round(seconds / 60 * 10) / 10,
          documents: documents
        };
      });
    },

    streak() {
      const activity = State.data.activity;
      let count = 0;
      const cursor = new Date();
      // If nothing has been read today yet, count from yesterday so the
      // streak is not erased before the day has had a chance to begin.
      if (!(activity[Utils.dayKey(cursor)] > 0)) {
        cursor.setDate(cursor.getDate() - 1);
      }
      for (let i = 0; i < 400; i += 1) {
        if (activity[Utils.dayKey(cursor)] > 0) {
          count += 1;
          cursor.setDate(cursor.getDate() - 1);
        } else {
          break;
        }
      }
      return count;
    },

    renderDashboard() {
      const stats = this.stats();
      const prefs = Preferences.prefs();

      const account = Auth.current();
      const dashName = $('#dashName');
      if (dashName) {
        dashName.textContent = account ? account.name.split(' ')[0] : 'reader';
      }

      $('#statDocs').textContent = String(stats.documents);
      $('#statDocsNote').textContent = stats.started + ' started · ' + stats.completed + ' complete';
      $('#statTime').textContent = Utils.formatDuration(stats.totalSeconds);
      $('#statCompleted').textContent = String(stats.completed);
      $('#statBookmarks').textContent = String(stats.bookmarks);

      const ringPercent = Math.round(stats.average);
      this.setRing('dashRingValue', ringPercent);
      $('#dashRingText').textContent = ringPercent + '%';
      $('#dashRingCaption').textContent = stats.started + ' of ' + stats.documents + ' documents started';
      const ring = $('#dashRing');
      if (ring) ring.setAttribute('aria-label', 'Overall reading progress: ' + ringPercent + ' percent');

      $('#streakChip').textContent = stats.streak + '-day streak';
      $('#goalText').textContent = prefs.goalMinutes + ' min / day';
      $('#todayText').textContent = Utils.formatDuration(stats.todaySeconds);
      $('#annotationStat').textContent = String(stats.annotations);
      $('#vocabStat').textContent = String(stats.vocabulary);

      const lastDoc = State.data.lastDocId ? Content.document(State.data.lastDocId) : null;
      const continueBtn = $('#continueBtn');
      const meta = $('#dashContinueMeta');
      const summary = $('#dashSummary');
      if (lastDoc) {
        const percent = Math.round(Reading.percent(lastDoc.id));
        if (continueBtn) continueBtn.firstChild.textContent = 'Continue reading ';
        if (meta) meta.textContent = 'Last opened “' + lastDoc.title + '” at ' + percent + '% — your position is saved.';
        if (summary) summary.textContent = 'Pick up “' + lastDoc.title + '”, or shape the page around the way you read.';
      } else {
        if (continueBtn) continueBtn.firstChild.textContent = 'Start reading ';
        if (meta) meta.textContent = 'No document opened yet. Your first reading starts in the library.';
        if (summary) summary.textContent = 'Choose a document and shape the page around the way you read.';
      }
      const continueGo = function () {
        if (State.data.lastDocId && Content.document(State.data.lastDocId)) {
          Reading.open(State.data.lastDocId);
        } else {
          Nav.go('library');
        }
      };
      if (continueBtn && !continueBtn.dataset.bound) {
        continueBtn.dataset.bound = 'true';
        continueBtn.addEventListener('click', continueGo);
      }

      this.renderRecent();
      this.renderBookmarks();
      Charts.drawActivity();
    },

    renderRecent() {
      const list = $('#recentList');
      if (!list) return;
      const seen = {};
      const ids = [];
      State.data.history.forEach(function (entry) {
        if (seen[entry.docId]) return;
        seen[entry.docId] = true;
        if (Content.document(entry.docId)) ids.push(entry.docId);
      });
      if (!ids.length && State.data.lastDocId && Content.document(State.data.lastDocId)) {
        ids.push(State.data.lastDocId);
      }
      const docs = ids.slice(0, 5).map(function (id) { return Content.document(id); }).filter(Boolean);
      if (!docs.length) {
        list.innerHTML = '<li class="mini-empty">No documents opened yet. <a href="#/library">Browse the library</a> to begin.</li>';
        return;
      }
      list.innerHTML = docs.map(function (doc) {
        const percent = Math.round(Reading.percent(doc.id));
        return '<li><a class="doc-mini" href="#/reader" data-open-doc="' + Utils.esc(doc.id) + '">' +
          '<span class="doc-mini__icon" aria-hidden="true"><svg class="icon icon--sm"><use href="#i-book"></use></svg></span>' +
          '<span class="doc-mini__text"><span class="doc-mini__title">' + Utils.esc(doc.title) + '</span>' +
          '<span class="doc-mini__meta">' + Utils.esc(doc.category) + ' · ' + doc.minutes + ' min</span></span>' +
          '<span class="doc-mini__progress">' + percent + '%</span>' +
        '</a></li>';
      }).join('');
      list.querySelectorAll('[data-open-doc]').forEach(function (link) {
        link.addEventListener('click', function (event) {
          event.preventDefault();
          Reading.open(link.dataset.openDoc);
        });
      });
    },

    renderBookmarks() {
      const list = $('#bookmarkList');
      if (!list) return;
      const docs = State.data.bookmarks.map(function (id) { return Content.document(id); }).filter(Boolean);
      const chip = $('#bookmarkCountChip');
      if (chip) chip.textContent = String(docs.length);
      if (!docs.length) {
        list.innerHTML = '<li class="mini-empty">No bookmarks yet. Use the bookmark button on any document card.</li>';
        return;
      }
      list.innerHTML = docs.slice(0, 6).map(function (doc) {
        return '<li><a class="doc-mini" href="#/reader" data-open-doc="' + Utils.esc(doc.id) + '">' +
          '<span class="doc-mini__icon" aria-hidden="true"><svg class="icon icon--sm"><use href="#i-bookmark"></use></svg></span>' +
          '<span class="doc-mini__text"><span class="doc-mini__title">' + Utils.esc(doc.title) + '</span>' +
          '<span class="doc-mini__meta">' + Utils.esc(doc.category) + '</span></span>' +
        '</a></li>';
      }).join('');
      list.querySelectorAll('[data-open-doc]').forEach(function (link) {
        link.addEventListener('click', function (event) {
          event.preventDefault();
          Reading.open(link.dataset.openDoc);
        });
      });
    },

    setRing(circleId, percent) {
      const circle = document.getElementById(circleId);
      if (!circle) return;
      const circumference = 2 * Math.PI * 50;
      const offset = circumference * (1 - Utils.clamp(percent, 0, 100) / 100);
      circle.style.strokeDashoffset = String(offset);
    },

    render() {
      const stats = this.stats();
      const ringPercent = Math.round(stats.average);
      this.setRing('overallRingValue', ringPercent);
      $('#overallRingText').textContent = ringPercent + '%';
      const ring = $('#overallRing');
      if (ring) ring.setAttribute('aria-label', 'Overall completion: ' + ringPercent + ' percent');
      $('#legendStarted').textContent = String(stats.started);
      $('#legendCompleted').textContent = String(stats.completed);
      $('#legendTotal').textContent = String(stats.documents);

      $('#totalReadingTime').textContent = Utils.formatDuration(stats.totalSeconds);
      const byDoc = Content.allDocuments()
        .map(function (doc) {
          const record = State.data.progress[doc.id];
          return { doc: doc, seconds: record ? Number(record.seconds) || 0 : 0 };
        })
        .filter(function (item) { return item.seconds > 0; })
        .sort(function (a, b) { return b.seconds - a.seconds; })
        .slice(0, 5);
      const bars = $('#timeBars');
      if (bars) {
        if (!byDoc.length) {
          bars.innerHTML = '<li class="mini-empty">No reading time recorded yet.</li>';
        } else {
          const max = byDoc[0].seconds || 1;
          bars.innerHTML = byDoc.map(function (item) {
            const width = Math.max(2, Math.round((item.seconds / max) * 100));
            return '<li><div><span class="time-bar__label">' + Utils.esc(item.doc.title) + '</span>' +
              '<div class="time-bar"><span data-time-width="' + width + '"></span></div></div>' +
              '<span class="time-bar__value">' + Utils.formatDuration(item.seconds) + '</span></li>';
          }).join('');
          bars.querySelectorAll('[data-time-width]').forEach(function (bar) {
            bar.style.width = bar.dataset.timeWidth + '%';
          });
        }
      }
      const timeNote = $('#timeBarsNote');
      if (timeNote) {
        timeNote.textContent = byDoc.length
          ? 'Top ' + byDoc.length + ' ' + Utils.plural(byDoc.length, 'document') + ' by time recorded.'
          : 'Open a document to start the timer.';
      }

      this.renderTable();
      this.renderHistory();
      Charts.drawWeekly();
    },

    renderTable() {
      const body = $('#progressTableBody');
      const empty = $('#progressEmpty');
      if (!body) return;
      const rows = Content.allDocuments()
        .map(function (doc) {
          return { doc: doc, record: State.data.progress[doc.id] };
        })
        .filter(function (item) { return item.record && (item.record.percent > 0 || item.record.seconds > 0 || item.record.lastOpened); })
        .sort(function (a, b) {
          return String(b.record.lastOpened || '').localeCompare(String(a.record.lastOpened || ''));
        });
      if (!rows.length) {
        body.innerHTML = '';
        if (empty) empty.hidden = false;
        return;
      }
      if (empty) empty.hidden = true;
      body.innerHTML = rows.map(function (item) {
        const percent = Math.round(item.record.percent || 0);
        const id = Utils.esc(item.doc.id);
        return '<tr>' +
          '<th scope="row"><a href="#/reader" data-progress-open="' + id + '">' + Utils.esc(item.doc.title) + '</a></th>' +
          '<td><div class="progress-table-progress"><div class="progressbar"><span data-progress-width="' + percent + '"></span></div>' +
            '<span>' + percent + '%</span></div></td>' +
          '<td>' + Utils.formatDuration(item.record.seconds) + '</td>' +
          '<td>' + (item.record.lastOpened ? Utils.formatRelative(item.record.lastOpened) : '—') + '</td>' +
          '<td><div class="table-actions">' +
            '<button class="btn btn--quiet btn--xs" type="button" data-progress-open="' + id + '">' +
              (percent >= 95 ? 'Reopen' : 'Continue') + '</button>' +
            '<button class="btn btn--quiet btn--xs" type="button" data-progress-reset="' + id + '">Reset</button>' +
          '</div></td>' +
        '</tr>';
      }).join('');
      body.querySelectorAll('[data-progress-width]').forEach(function (bar) {
        bar.style.width = bar.dataset.progressWidth + '%';
      });
      body.querySelectorAll('[data-progress-open]').forEach(function (element) {
        element.addEventListener('click', function (event) {
          event.preventDefault();
          Reading.open(element.dataset.progressOpen);
        });
      });
      body.querySelectorAll('[data-progress-reset]').forEach(function (element) {
        element.addEventListener('click', function () {
          const doc = Content.document(element.dataset.progressReset);
          if (!doc) return;
          UI.confirm({
            title: 'Reset this reading position?',
            message: 'The saved position for “' + doc.title + '” returns to the start. Your notes, highlights and recorded time are kept.',
            confirmLabel: 'Reset position',
            onConfirm: function () {
              Reading.resetProgress(doc.id, false);
              Progress.render();
              UI.toast('Reading position reset.');
            }
          });
        });
      });
    },

    renderHistory() {
      const list = $('#historyList');
      if (!list) return;
      const entries = State.data.history
        .map(function (entry) { return { entry: entry, doc: Content.document(entry.docId) }; })
        .filter(function (item) { return item.doc; })
        .slice(0, 20);
      if (!entries.length) {
        list.innerHTML = '<li class="mini-empty">No reading history yet.</li>';
        return;
      }
      list.innerHTML = entries.map(function (item, index) {
        return '<li><span class="history-index" aria-hidden="true">' + (index + 1) + '</span>' +
          '<a href="#/reader" data-history-open="' + Utils.esc(item.doc.id) + '">' + Utils.esc(item.doc.title) + '</a>' +
          '<time datetime="' + Utils.esc(item.entry.at) + '">' + Utils.formatRelative(item.entry.at) + '</time></li>';
      }).join('');
      list.querySelectorAll('[data-history-open]').forEach(function (link) {
        link.addEventListener('click', function (event) {
          event.preventDefault();
          Reading.open(link.dataset.historyOpen);
        });
      });
    }
  };

  Views.dashboard = function () { Progress.renderDashboard(); };
  Views.progress = function () { Progress.render(); };

  /* ======================================================================
     14. CHARTS — canvas drawing with text and table alternatives
     ====================================================================== */
  const Charts = {
    bound: false,

    init() {
      if (this.bound) return;
      this.bound = true;
      const redraw = Utils.debounce(function () { Charts.redrawAll(); }, 180);
      window.addEventListener('resize', redraw);
      const activityBtn = $('#activityTableBtn');
      if (activityBtn) {
        activityBtn.addEventListener('click', function () {
          const wrap = $('#activityTableWrap');
          const open = wrap.hidden;
          wrap.hidden = !open;
          activityBtn.setAttribute('aria-expanded', String(open));
          activityBtn.textContent = open ? 'Hide data table' : 'Show data table';
        });
      }
      const progressBtn = $('#progressTableBtn');
      if (progressBtn) {
        progressBtn.addEventListener('click', function () {
          const wrap = $('#weeklyTableWrap');
          const open = wrap.hidden;
          wrap.hidden = !open;
          progressBtn.setAttribute('aria-expanded', String(open));
          progressBtn.textContent = open ? 'Hide chart data' : 'Show chart data';
        });
      }
    },

    cssVar(name, fallback) {
      const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return value || fallback;
    },

    prepare(canvas) {
      if (!canvas || !canvas.parentElement) return null;
      const width = canvas.parentElement.clientWidth;
      const height = canvas.parentElement.clientHeight;
      if (!width || !height) return null;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const context = canvas.getContext('2d');
      if (!context) return null;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      return { context: context, width: width, height: height };
    },

    drawBars(canvas, data, options) {
      const prepared = this.prepare(canvas);
      if (!prepared) return;
      const context = prepared.context;
      const width = prepared.width;
      const height = prepared.height;
      const settings = Object.assign({ minMax: 30 }, options);
      const accent = this.cssVar('--accent', '#0e5c4e');
      const muted = this.cssVar('--muted', '#686257');
      const line = this.cssVar('--line', '#e2dbcd');
      const ink = this.cssVar('--ink', '#191814');

      const padTop = 22;
      const padBottom = 30;
      const padLeft = 34;
      const padRight = 10;
      const plotWidth = Math.max(10, width - padLeft - padRight);
      const plotHeight = Math.max(10, height - padTop - padBottom);
      const values = data.map(function (item) { return Math.max(0, Number(item.value) || 0); });
      const maxValue = Math.max.apply(null, values.concat([settings.minMax]));

      context.font = '11px "Segoe UI", Arial, sans-serif';
      context.textBaseline = 'middle';

      // Horizontal grid and y-axis labels
      for (let i = 0; i <= 3; i += 1) {
        const y = padTop + (plotHeight / 3) * i;
        const value = maxValue - (maxValue / 3) * i;
        context.strokeStyle = line;
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(padLeft, y);
        context.lineTo(width - padRight, y);
        context.stroke();
        context.fillStyle = muted;
        context.textAlign = 'right';
        context.fillText(String(Math.round(value)), padLeft - 8, y);
      }

      const slot = plotWidth / data.length;
      const barWidth = Math.min(46, Math.max(12, slot * 0.5));
      data.forEach(function (item, index) {
        const value = Math.max(0, Number(item.value) || 0);
        const barHeight = value > 0 ? Math.max(3, (value / maxValue) * plotHeight) : 0;
        const x = padLeft + slot * index + (slot - barWidth) / 2;
        const y = padTop + plotHeight - barHeight;
        if (barHeight > 0) {
          context.fillStyle = accent;
          context.beginPath();
          this.roundRect(context, x, y, barWidth, barHeight, 5);
          context.fill();
        }
        context.fillStyle = muted;
        context.textAlign = 'center';
        context.fillText(item.label, padLeft + slot * index + slot / 2, height - 12);
        if (value > 0) {
          context.fillStyle = ink;
          context.font = '600 11px "Segoe UI", Arial, sans-serif';
          context.fillText(String(Math.round(value * 10) / 10), padLeft + slot * index + slot / 2, y - 10);
          context.font = '11px "Segoe UI", Arial, sans-serif';
        }
      }, this);
    },

    roundRect(context, x, y, width, height, radius) {
      const r = Math.min(radius, width / 2, height / 2);
      context.moveTo(x + r, y);
      context.lineTo(x + width - r, y);
      context.quadraticCurveTo(x + width, y, x + width, y + r);
      context.lineTo(x + width, y + height - r);
      context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
      context.lineTo(x + r, y + height);
      context.quadraticCurveTo(x, y + height, x, y + height - r);
      context.lineTo(x, y + r);
      context.quadraticCurveTo(x, y, x + r, y);
      context.closePath();
    },

    drawActivity() {
      const week = Progress.weekData();
      this.drawBars($('#activityChart'), week.map(function (day) {
        return { label: day.label, value: Math.round(day.minutes) };
      }), { minMax: 10 });
      const body = $('#activityTableBody');
      if (body) {
        body.innerHTML = week.map(function (day) {
          return '<tr><th scope="row">' + Utils.esc(day.fullLabel) + '</th><td>' + day.minutes + '</td></tr>';
        }).join('');
      }
      const summary = $('#activitySummary');
      if (summary) {
        const total = week.reduce(function (sum, day) { return sum + day.seconds; }, 0);
        if (total === 0) {
          summary.textContent = 'No reading recorded yet. Open a document to begin.';
        } else {
          const best = week.slice().sort(function (a, b) { return b.seconds - a.seconds; })[0];
          summary.textContent = Utils.formatDuration(total) + ' recorded across the last seven days. Best day: ' +
            best.fullLabel + ' (' + best.minutes + ' min).';
        }
      }
    },

    drawWeekly() {
      const week = Progress.weekData();
      this.drawBars($('#weeklyChart'), week.map(function (day) {
        return { label: day.label, value: Math.round(day.minutes) };
      }), { minMax: 20 });
      const body = $('#weeklyTableBody');
      if (body) {
        body.innerHTML = week.map(function (day) {
          return '<tr><th scope="row">' + Utils.esc(day.fullLabel) + '</th><td>' + day.minutes + '</td><td>' + day.documents + '</td></tr>';
        }).join('');
      }
      const summary = $('#weeklySummary');
      if (summary) {
        const total = week.reduce(function (sum, day) { return sum + day.seconds; }, 0);
        summary.textContent = total === 0
          ? 'No reading time recorded in this period.'
          : Utils.formatDuration(total) + ' recorded over the last seven days. The table below has the exact values.';
      }
    },

    redrawAll() {
      if (!$('#view-dashboard').hidden) this.drawActivity();
      if (!$('#view-progress').hidden) this.drawWeekly();
    }
  };

  /* ======================================================================
     15. QUIZ — question flow, scoring and saved results
     ====================================================================== */
  const Quiz = {
    bound: false,

    init() {
      if (this.bound) return;
      this.bound = true;

      const select = $('#quizDocSelect');
      if (select) select.addEventListener('change', function () { Quiz.updateIntro(); });
      const start = $('#quizStartBtn');
      if (start) start.addEventListener('click', function () { Quiz.start(); });
      const form = $('#quizForm');
      if (form) {
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          Quiz.submit();
        });
      }
      const next = $('#quizNextBtn');
      if (next) next.addEventListener('click', function () { Quiz.next(); });
      const retry = $('#quizRetryBtn');
      if (retry) retry.addEventListener('click', function () { Quiz.start(); });
      const options = $('#quizOptions');
      if (options) {
        options.addEventListener('change', function () {
          const error = $('#quizError');
          if (error) error.hidden = true;
        });
      }
    },

    /** Count correct answers. Kept pure so the test lab can verify scoring. */
    score(questions, answers) {
      const chosen = {};
      (answers || []).forEach(function (answer) {
        if (answer && answer.id != null) chosen[answer.id] = answer.selected;
      });
      return (questions || []).reduce(function (total, question) {
        return total + (chosen[question.id] === question.answer ? 1 : 0);
      }, 0);
    },

    render() {
      const select = $('#quizDocSelect');
      if (!select) return;
      const previous = select.value;
      const docs = Content.allDocuments()
        .filter(function (doc) { return Content.questionCount(doc.id) > 0; })
        .sort(function (a, b) { return a.title.localeCompare(b.title); });
      const originals = docs.filter(function (doc) { return doc.source !== 'synthetic'; });
      const practice = docs.filter(function (doc) { return doc.source === 'synthetic'; });

      const optionHtml = function (doc) {
        return '<option value="' + Utils.esc(doc.id) + '">' + Utils.esc(doc.title) + '</option>';
      };
      select.innerHTML = '<option value="">Select a document...</option>' +
        (originals.length ? '<optgroup label="Original readings">' + originals.map(optionHtml).join('') + '</optgroup>' : '') +
        (practice.length ? '<optgroup label="Practice excerpts">' + practice.map(optionHtml).join('') + '</optgroup>' : '');

      const preferred = previous && docs.some(function (doc) { return doc.id === previous; })
        ? previous
        : (State.currentDocId && docs.some(function (doc) { return doc.id === State.currentDocId; })
          ? State.currentDocId
          : '');
      select.value = preferred;
      this.updateIntro();
      this.renderHistory();
    },

    updateIntro() {
      const select = $('#quizDocSelect');
      const intro = $('#quizIntro');
      const start = $('#quizStartBtn');
      if (!select || !intro || !start) return;
      const docId = select.value;
      const doc = docId ? Content.document(docId) : null;
      if (!doc) {
        intro.innerHTML = '<p>Pick a document to see how many questions it has.</p>';
        start.disabled = true;
        return;
      }
      const count = Content.questionCount(doc.id);
      if (!count) {
        intro.innerHTML = '<p><strong>' + Utils.esc(doc.title) + '</strong> does not have any questions yet.</p>';
        start.disabled = true;
        return;
      }
      const results = State.data.quizResults.filter(function (result) { return result.docId === doc.id; });
      const best = results.length
        ? Math.max.apply(null, results.map(function (result) { return Math.round((result.score / result.total) * 100); }))
        : null;
      intro.innerHTML = '<p><strong>' + Utils.esc(doc.title) + '</strong></p>' +
        '<p>' + count + ' ' + Utils.plural(count, 'question') + ' · about ' + doc.minutes + ' min reading time.</p>' +
        (best === null
          ? '<p>No attempts recorded yet.</p>'
          : '<p>Best score so far: <strong>' + best + '%</strong> across ' + results.length + ' ' +
            Utils.plural(results.length, 'attempt') + '.</p>');
      start.disabled = false;
    },

    start() {
      const select = $('#quizDocSelect');
      if (!select || !select.value) {
        UI.toast('Choose a document before starting the knowledge check.', { type: 'info' });
        return;
      }
      const doc = Content.document(select.value);
      if (!doc) {
        UI.toast('That document is no longer available.', { type: 'error' });
        return;
      }
      const questions = Content.questions(doc.id);
      if (!questions.length) {
        UI.toast('This document does not have any questions yet.', { type: 'info' });
        return;
      }
      State.quiz = {
        docId: doc.id,
        questions: questions,
        index: 0,
        score: 0,
        answers: [],
        answered: false,
        selected: null
      };
      $('#quizEmpty').hidden = true;
      $('#quizResultsPanel').hidden = true;
      $('#quizQuestionPanel').hidden = false;
      this.renderQuestion();
    },

    renderQuestion() {
      const quiz = State.quiz;
      if (!quiz) return;
      const question = quiz.questions[quiz.index];
      if (!question) return;

      $('#quizProgressText').textContent = 'Question ' + (quiz.index + 1) + ' of ' + quiz.questions.length;
      $('#quizScoreChip').textContent = quiz.score + ' correct';
      $('#quizProgressFill').style.width = Math.round((quiz.index / quiz.questions.length) * 100) + '%';
      $('#quizQuestionText').textContent = question.q;
      $('#quizError').hidden = true;
      $('#quizFeedback').hidden = true;
      $('#quizSubmitBtn').hidden = false;
      $('#quizSubmitBtn').disabled = false;
      $('#quizNextBtn').hidden = true;
      $('#quizNextBtn').textContent = quiz.index === quiz.questions.length - 1 ? 'See results' : 'Next question';

      const options = $('#quizOptions');
      const letters = ['A', 'B', 'C', 'D'];
      options.innerHTML = question.options.map(function (option, index) {
        return '<label class="quiz-option" data-option="' + index + '">' +
          '<input type="radio" name="quizOption" value="' + index + '">' +
          '<span class="quiz-option__key" aria-hidden="true">' + letters[index] + '</span>' +
          '<span>' + Utils.esc(option) + '</span>' +
        '</label>';
      }).join('');

      quiz.answered = false;
      quiz.selected = null;
      const heading = $('#quizQuestionText');
      heading.setAttribute('tabindex', '-1');
      window.setTimeout(function () { heading.focus({ preventScroll: true }); }, 40);
    },

    submit() {
      const quiz = State.quiz;
      if (!quiz || quiz.answered) return;
      const checked = $('#quizOptions input[name="quizOption"]:checked');
      const error = $('#quizError');
      if (!checked) {
        error.hidden = false;
        error.textContent = 'Choose an answer before submitting.';
        const first = $('#quizOptions input[name="quizOption"]');
        if (first) first.focus();
        return;
      }
      error.hidden = true;
      quiz.answered = true;
      quiz.selected = Number(checked.value);
      const question = quiz.questions[quiz.index];
      const correct = quiz.selected === question.answer;

      const labels = $$('#quizOptions .quiz-option');
      labels.forEach(function (label) {
        const input = label.querySelector('input');
        if (input) input.disabled = true;
        const index = Number(label.dataset.option);
        if (index === question.answer) label.classList.add('quiz-option--correct');
        if (index === quiz.selected && !correct) label.classList.add('quiz-option--wrong');
      });

      if (correct) quiz.score += 1;
      quiz.answers.push({ id: question.id, selected: quiz.selected, correct: correct });
      $('#quizScoreChip').textContent = quiz.score + ' correct';

      const feedback = $('#quizFeedback');
      const title = $('#quizFeedbackTitle');
      title.textContent = correct ? 'Correct' : 'Not quite';
      title.className = correct ? '' : 'is-wrong';
      $('#quizFeedbackText').textContent = question.explain ||
        (correct ? 'That answer matches the reading.' : 'Compare your choice with the explanation in the document.');
      $('#quizCorrectAnswer').textContent = 'Correct answer: ' + ['A', 'B', 'C', 'D'][question.answer] + '. ' +
        question.options[question.answer];
      feedback.hidden = false;
      $('#quizSubmitBtn').hidden = true;
      $('#quizNextBtn').hidden = false;
      feedback.focus();

      const live = $('#liveRegion');
      if (live) {
        live.textContent = '';
        window.setTimeout(function () {
          live.textContent = (correct ? 'Correct. ' : 'Not quite. ') + question.explain;
        }, 40);
      }
    },

    next() {
      const quiz = State.quiz;
      if (!quiz) return;
      if (quiz.index < quiz.questions.length - 1) {
        quiz.index += 1;
        this.renderQuestion();
        return;
      }
      this.finish();
    },

    finish() {
      const quiz = State.quiz;
      if (!quiz) return;
      const total = quiz.questions.length;
      const score = this.score(quiz.questions, quiz.answers);
      quiz.score = score;
      const percent = Math.round((score / total) * 100);
      const doc = Content.document(quiz.docId);

      State.data.quizResults.push({
        id: Utils.uid('res'),
        docId: quiz.docId,
        score: score,
        total: total,
        date: new Date().toISOString()
      });
      if (State.data.quizResults.length > 100) {
        State.data.quizResults = State.data.quizResults.slice(-100);
      }
      Storage.save();

      $('#quizQuestionPanel').hidden = true;
      $('#quizEmpty').hidden = true;
      const panel = $('#quizResultsPanel');
      panel.hidden = false;

      Progress.setRing('quizScoreRingValue', percent);
      $('#quizScoreRingText').textContent = percent + '%';
      const ring = $('#quizScoreRing');
      if (ring) ring.setAttribute('aria-label', 'Quiz score: ' + percent + ' percent, ' + score + ' of ' + total + ' correct');

      const title = percent >= 80 ? 'Strong understanding'
        : (percent >= 50 ? 'Getting there' : 'Worth another look');
      $('#quizResultTitle').textContent = title;
      $('#quizResultSummary').textContent = score + ' of ' + total + ' correct (' + percent + '%)' +
        (doc ? ' on “' + doc.title + '”.' : '.');
      $('#quizSavedNote').textContent = 'Result saved automatically in this browser.';

      $('#quizReviewList').innerHTML = quiz.questions.map(function (question, index) {
        const answer = quiz.answers[index];
        const correct = answer && answer.correct;
        const selectedIndex = answer ? answer.selected : -1;
        return '<li><span class="review-status ' + (correct ? 'is-correct' : 'is-wrong') + '">' +
            (correct ? 'Correct' : 'Review') + '</span>' +
          '<span class="review-q">' + (index + 1) + '. ' + Utils.esc(question.q) + '</span>' +
          '<span class="review-a">Your answer: ' +
            (selectedIndex >= 0 ? Utils.esc(question.options[selectedIndex]) : 'No answer') +
            ' · Correct: ' + Utils.esc(question.options[question.answer]) + '</span></li>';
      }).join('');

      panel.setAttribute('tabindex', '-1');
      panel.focus();
      this.renderHistory();
      this.updateIntro();
      UI.toast('Knowledge check complete: ' + score + ' of ' + total + ' correct.', { type: 'success' });
    },

    renderHistory() {
      const list = $('#quizHistory');
      const empty = $('#quizHistoryEmpty');
      if (!list) return;
      const results = State.data.quizResults.slice().sort(function (a, b) {
        return String(b.date).localeCompare(String(a.date));
      }).slice(0, 8);
      if (!results.length) {
        list.innerHTML = '';
        if (empty) empty.hidden = false;
        return;
      }
      if (empty) empty.hidden = true;
      list.innerHTML = results.map(function (result) {
        const doc = Content.document(result.docId);
        const percent = Math.round((result.score / result.total) * 100);
        return '<li><span>' + Utils.esc(doc ? doc.title : 'Removed document') + '</span>' +
          '<span class="score">' + percent + '%</span></li>';
      }).join('');
    }
  };

  Views.quiz = function () { Quiz.render(); };

  /* ======================================================================
     16. SPEECH — Web Speech API read-aloud
     ====================================================================== */
  const Speech = {
    bound: false,
    voices: [],
    keepAlive: null,

    init() {
      if (this.bound) return;
      this.bound = true;
      const supported = State.speech.supported;

      if (!supported) {
        const note = $('#speechNote');
        if (note) {
          note.textContent = 'This browser does not support speech synthesis. Try a current version of Chrome, Edge or Firefox.';
        }
        ['#speechPlay', '#speechPause', '#speechResume', '#speechStop'].forEach(function (selector) {
          const button = $(selector);
          if (button) button.disabled = true;
        });
        return;
      }

      this.loadVoices();
      if (window.speechSynthesis.addEventListener) {
        window.speechSynthesis.addEventListener('voiceschanged', function () { Speech.loadVoices(); });
      } else {
        window.speechSynthesis.onvoiceschanged = function () { Speech.loadVoices(); };
      }

      const play = $('#speechPlay');
      if (play) play.addEventListener('click', function () { Speech.play(); });
      const pause = $('#speechPause');
      if (pause) pause.addEventListener('click', function () { Speech.pause(); });
      const resume = $('#speechResume');
      if (resume) resume.addEventListener('click', function () { Speech.resume(); });
      const stop = $('#speechStop');
      if (stop) stop.addEventListener('click', function () { Speech.stop(); });

      const trigger = $('#speechBtn');
      if (trigger) {
        trigger.addEventListener('click', function () {
          const panel = $('#speechPanel');
          const open = panel.hidden;
          panel.hidden = !open;
          trigger.setAttribute('aria-expanded', String(open));
          if (!open) return;
          // On narrow layouts the settings rail is an off-canvas drawer, so the
          // panel (and its Play button) would stay off-screen. Reveal the rail
          // first so read aloud is reachable on phones and small tablets.
          const rail = $('#settingsRail');
          if (rail && window.matchMedia('(max-width: 1160px)').matches && !rail.classList.contains('is-open')) {
            rail.classList.add('is-open');
            const scrim = $('#railScrim');
            if (scrim) scrim.hidden = false;
            const railBtn = $('#railBtn');
            if (railBtn) railBtn.setAttribute('aria-expanded', 'true');
          }
          const first = $('#speechPlay');
          if (first) {
            if (first.scrollIntoView) {
              first.scrollIntoView({ block: 'center', behavior: Preferences.prefs().reducedMotion ? 'auto' : 'smooth' });
            }
            first.focus();
          }
        });
      }

      const rate = $('#speechRate');
      if (rate) {
        rate.value = String(Preferences.prefs().speech.rate);
        $('#speechRateValue').textContent = this.rateLabel(Preferences.prefs().speech.rate);
        rate.addEventListener('input', function () {
          State.data.prefs.speech.rate = Utils.clamp(Number(rate.value), 0.5, 2);
          $('#speechRateValue').textContent = Speech.rateLabel(State.data.prefs.speech.rate);
          Preferences.save();
        });
      }

      const voice = $('#speechVoice');
      if (voice) {
        voice.addEventListener('change', function () {
          State.data.prefs.speech.voice = voice.value;
          Preferences.save();
        });
      }
      this.updateButtons();
    },

    rateLabel(rate) {
      return Number(rate).toFixed(1).replace('.0', '') + '×';
    },

    loadVoices() {
      if (!State.speech.supported) return;
      try {
        this.voices = window.speechSynthesis.getVoices() || [];
      } catch (error) {
        this.voices = [];
      }
      const select = $('#speechVoice');
      if (!select) return;
      const saved = Preferences.prefs().speech.voice;
      select.innerHTML = '<option value="">Default voice</option>' + this.voices.map(function (voice) {
        return '<option value="' + Utils.esc(voice.name) + '">' + Utils.esc(voice.name) + ' (' + Utils.esc(voice.lang) + ')</option>';
      }).join('');
      if (saved && this.voices.some(function (voice) { return voice.name === saved; })) {
        select.value = saved;
      }
    },

    chunkElements() {
      const article = $('#docArticle');
      if (!article) return [];
      const nodes = article.querySelectorAll('h2, h3, p, blockquote, li');
      const chunks = [];
      nodes.forEach(function (node) {
        const text = Utils.normalizeSpace(node.textContent);
        if (text.length < 2) return;
        chunks.push({ text: text.slice(0, 900), element: node });
      });
      return chunks;
    },

    play() {
      if (!State.speech.supported) {
        UI.toast('Speech synthesis is not available in this browser.', { type: 'error' });
        return;
      }
      if (State.view !== 'reader' || !State.currentDocId) {
        UI.toast('Open a document to use read aloud.', { type: 'info' });
        return;
      }
      if (State.speech.speaking && !State.speech.paused) {
        UI.toast('Read aloud is already playing.', { type: 'info' });
        return;
      }
      if (State.speech.paused) {
        this.resume();
        return;
      }

      const chunks = this.chunkElements();
      if (!chunks.length) {
        UI.toast('There is no readable text in this document.', { type: 'info' });
        return;
      }

      const reader = $('#readerScroll');
      let startIndex = 0;
      if (reader) {
        const top = reader.getBoundingClientRect().top;
        const visibleIndex = chunks.findIndex(function (chunk) {
          const rect = chunk.element.getBoundingClientRect();
          return rect.bottom > top + 10;
        });
        startIndex = visibleIndex > 0 ? visibleIndex : 0;
      }

      State.speech.chunks = chunks;
      State.speech.index = startIndex;
      State.speech.speaking = true;
      State.speech.paused = false;
      $('#speechStatus').textContent = 'Reading';
      this.updateButtons();
      this.startKeepAlive();
      this.speakNext();
    },

    speakNext() {
      const speech = State.speech;
      if (!speech.speaking) return;
      if (speech.index >= speech.chunks.length) {
        this.finish();
        return;
      }
      const chunk = speech.chunks[speech.index];
      this.clearHighlight();
      if (chunk.element) {
        chunk.element.classList.add('doc-block--speaking');
        const reader = $('#readerScroll');
        if (reader) {
          const nodeRect = chunk.element.getBoundingClientRect();
          const readerRect = reader.getBoundingClientRect();
          if (nodeRect.top < readerRect.top + 20 || nodeRect.bottom > readerRect.bottom - 20) {
            chunk.element.scrollIntoView({ block: 'center', behavior: Preferences.prefs().reducedMotion ? 'auto' : 'smooth' });
          }
        }
      }

      const utterance = new SpeechSynthesisUtterance(chunk.text);
      utterance.rate = State.data.prefs.speech.rate || 1;
      utterance.pitch = 1;
      const savedVoice = State.data.prefs.speech.voice;
      let chosenVoice = null;
      if (savedVoice) {
        chosenVoice = this.voices.find(function (item) { return item.name === savedVoice; });
        if (chosenVoice) utterance.voice = chosenVoice;
      }
      // Mobile engines (notably Android) often stay silent when the utterance
      // has no language set, so fall back sensibly rather than leaving it blank.
      utterance.lang = (chosenVoice && chosenVoice.lang) || navigator.language || 'en-US';
      utterance.onend = function () {
        if (!State.speech.speaking) return;
        State.speech.index += 1;
        State.speech.utterance = null;
        Speech.speakNext();
      };
      utterance.onerror = function (event) {
        if (event && (event.error === 'interrupted' || event.error === 'canceled')) return;
        State.speech.speaking = false;
        State.speech.paused = false;
        State.speech.utterance = null;
        Speech.clearHighlight();
        const status = $('#speechStatus');
        if (status) status.textContent = 'Stopped';
        Speech.updateButtons();
        UI.toast('Read aloud stopped because the speech engine reported a problem.', { type: 'error' });
      };
      speech.utterance = utterance;
      $('#speechProgress').textContent = 'Reading ' + (speech.index + 1) + ' of ' + speech.chunks.length + ' passages';
      try {
        // A stuck paused engine is a common reason speech never starts on
        // mobile, so clear it before queueing the utterance.
        if (window.speechSynthesis.paused) window.speechSynthesis.resume();
        window.speechSynthesis.speak(utterance);
      } catch (error) {
        speech.speaking = false;
        speech.paused = false;
        this.stopKeepAlive();
        this.clearHighlight();
        UI.toast('Speech could not start in this browser.', { type: 'error' });
        this.updateButtons();
      }
    },

    startKeepAlive() {
      const self = this;
      this.stopKeepAlive();
      // iOS Safari and some Android builds quietly stall long speech; a gentle
      // nudge keeps the engine alive without fighting a deliberate pause.
      this.keepAlive = window.setInterval(function () {
        const speech = State.speech;
        if (!speech.speaking) { self.stopKeepAlive(); return; }
        if (speech.paused) return;
        const synth = window.speechSynthesis;
        try {
          if (synth.paused) {
            synth.resume();
          } else if (!synth.speaking && !synth.pending) {
            // The engine went quiet without firing onend; move to the next chunk.
            speech.index += 1;
            synth.cancel();
            self.speakNext();
          }
        } catch (error) { /* ignore */ }
      }, 8000);
    },

    stopKeepAlive() {
      if (this.keepAlive) {
        window.clearInterval(this.keepAlive);
        this.keepAlive = null;
      }
    },

    pause() {
      if (!State.speech.supported || !State.speech.speaking || State.speech.paused) return;
      try { window.speechSynthesis.pause(); } catch (error) { /* ignore */ }
      State.speech.paused = true;
      $('#speechStatus').textContent = 'Paused';
      this.updateButtons();
      UI.announce('Read aloud paused');
    },

    resume() {
      if (!State.speech.supported || !State.speech.speaking) return;
      try { window.speechSynthesis.resume(); } catch (error) { /* ignore */ }
      State.speech.paused = false;
      $('#speechStatus').textContent = 'Reading';
      this.updateButtons();
      UI.announce('Read aloud resumed');
    },

    stop() {
      if (!State.speech.supported) return;
      State.speech.speaking = false;
      State.speech.paused = false;
      State.speech.utterance = null;
      State.speech.index = 0;
      this.stopKeepAlive();
      try { window.speechSynthesis.cancel(); } catch (error) { /* ignore */ }
      this.clearHighlight();
      const status = $('#speechStatus');
      if (status) status.textContent = 'Ready';
      const progress = $('#speechProgress');
      if (progress) progress.textContent = '';
      this.updateButtons();
    },

    finish() {
      State.speech.speaking = false;
      State.speech.paused = false;
      State.speech.utterance = null;
      State.speech.index = 0;
      this.stopKeepAlive();
      this.clearHighlight();
      const status = $('#speechStatus');
      if (status) status.textContent = 'Finished';
      const progress = $('#speechProgress');
      if (progress) progress.textContent = 'All passages have been read.';
      this.updateButtons();
      UI.announce('Read aloud finished');
    },

    clearHighlight() {
      $$('#docArticle .doc-block--speaking').forEach(function (element) {
        element.classList.remove('doc-block--speaking');
      });
    },

    updateButtons() {
      const speech = State.speech;
      const play = $('#speechPlay');
      const pause = $('#speechPause');
      const resume = $('#speechResume');
      const stop = $('#speechStop');
      if (play) play.disabled = !State.speech.supported || (speech.speaking && !speech.paused);
      if (pause) pause.disabled = !State.speech.supported || !speech.speaking || speech.paused;
      if (resume) resume.disabled = !State.speech.supported || !speech.paused;
      if (stop) stop.disabled = !State.speech.supported || (!speech.speaking && !speech.paused);
      const trigger = $('#speechBtn');
      if (trigger) trigger.setAttribute('aria-expanded', String(!$('#speechPanel').hidden));
    }
  };

  /* ======================================================================
     17. EXPORT — Blob downloads, backup and restore
     ====================================================================== */
  const Export = {
    bound: false,

    init() {
      if (this.bound) return;
      this.bound = true;

      $$('[data-export]').forEach(function (button) {
        button.addEventListener('click', function () {
          Export.download(button.dataset.export);
        });
      });

      const backup = $('#backupBtn');
      if (backup) backup.addEventListener('click', function () { Export.download('backup'); });
      const restore = $('#restoreDataBtn');
      if (restore) restore.addEventListener('click', function () { Export.pickRestore(); });
      const input = $('#restoreFileInput');
      if (input) {
        input.addEventListener('change', function () {
          const file = input.files && input.files[0];
          if (file) Export.restoreFile(file);
          input.value = '';
        });
      }
      const print = $('#printDocsBtn');
      if (print) {
        print.addEventListener('click', function () {
          UI.toast('Opening the print dialog. Choose “Save as PDF” to keep a copy.', { type: 'info' });
          window.setTimeout(function () { window.print(); }, 300);
        });
      }
    },

    notes() {
      return State.data.annotations.filter(function (item) {
        return Utils.normalizeSpace(item.note).length > 0;
      });
    },

    buildNotes() {
      const notes = this.notes().slice().sort(function (a, b) {
        return String(a.docId).localeCompare(String(b.docId)) || a.start - b.start;
      });
      const vocabulary = State.data.vocabulary.slice().sort(function (a, b) {
        return String(a.term).localeCompare(String(b.term));
      });
      const lines = ['ReadEase — written notes', 'Exported: ' + new Date().toLocaleString(), ''];
      if (!notes.length) {
        lines.push('No written notes have been saved yet.');
      } else {
        let currentDoc = null;
        notes.forEach(function (note) {
          if (note.docId !== currentDoc) {
            currentDoc = note.docId;
            const doc = Content.document(note.docId);
            lines.push('========================================');
            lines.push(doc ? doc.title : 'Removed document');
            lines.push('========================================');
          }
          lines.push('');
          lines.push('“' + note.text + '”');
          lines.push('Note: ' + note.note);
          lines.push('Colour: ' + note.color + ' · Saved: ' + Utils.formatDate(note.createdAt));
        });
      }

      if (vocabulary.length) {
        lines.push('');
        lines.push('========================================');
        lines.push('Saved vocabulary (' + vocabulary.length + ')');
        lines.push('========================================');
        vocabulary.forEach(function (entry) {
          lines.push('- ' + entry.term + ' — ' + entry.definition);
        });
      }

      return lines.join('\n');
    },

    buildHighlights() {
      const annotations = State.data.annotations.slice().sort(function (a, b) {
        return String(a.docId).localeCompare(String(b.docId)) || a.start - b.start;
      });
      const lines = ['ReadEase — highlights', 'Exported: ' + new Date().toLocaleString(), ''];
      if (!annotations.length) {
        lines.push('No highlights have been saved yet.');
        return lines.join('\n');
      }
      let currentDoc = null;
      annotations.forEach(function (item) {
        if (item.docId !== currentDoc) {
          currentDoc = item.docId;
          const doc = Content.document(item.docId);
          lines.push('');
          lines.push('### ' + (doc ? doc.title : 'Removed document'));
        }
        lines.push('- [' + item.color + '] ' + item.text + (item.note ? '  (note: ' + item.note + ')' : ''));
      });
      return lines.join('\n');
    },

    buildAnnotationsJson() {
      return JSON.stringify({
        app: APP.name,
        version: APP.version,
        exportedAt: new Date().toISOString(),
        count: State.data.annotations.length,
        annotations: State.data.annotations
      }, null, 2);
    },

    buildProgressJson() {
      return JSON.stringify({
        app: APP.name,
        version: APP.version,
        exportedAt: new Date().toISOString(),
        preferences: State.data.prefs,
        progress: State.data.progress,
        activity: State.data.activity,
        quizResults: State.data.quizResults,
        history: State.data.history
      }, null, 2);
    },

    buildBackup() {
      return JSON.stringify({
        app: APP.name,
        version: APP.version,
        dataVersion: APP.dataVersion,
        exportedAt: new Date().toISOString(),
        data: State.data
      }, null, 2);
    },

    download(type) {
      const stamp = Utils.dayKey(new Date());
      const status = $('#exportStatus');
      let content = '';
      let filename = 'readease-' + stamp + '.txt';
      try {
        if (type === 'notes') {
          content = this.buildNotes();
          filename = 'readease-notes-' + stamp + '.txt';
          if (!this.notes().length) UI.toast('No written notes yet — the file explains this.', { type: 'info' });
        } else if (type === 'highlights') {
          content = this.buildHighlights();
          filename = 'readease-highlights-' + stamp + '.txt';
          if (!State.data.annotations.length) UI.toast('No highlights yet — the file explains this.', { type: 'info' });
        } else if (type === 'annotations') {
          content = this.buildAnnotationsJson();
          filename = 'readease-annotations-' + stamp + '.json';
        } else if (type === 'progress') {
          content = this.buildProgressJson();
          filename = 'readease-progress-' + stamp + '.json';
        } else if (type === 'backup') {
          content = this.buildBackup();
          filename = 'readease-backup-' + stamp + '.json';
        } else {
          return;
        }
        Utils.download(filename, content, filename.endsWith('.json') ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8');
        if (status) status.textContent = 'Download started: ' + filename + ' (' + Utils.bytesLabel(content.length * 2) + ').';
        UI.toast('Export started.', { type: 'success' });
      } catch (error) {
        if (status) status.textContent = 'The download could not start. Your data is still safe in this browser.';
        UI.toast('The download was blocked by the browser. Use the backup option or copy the JSON from the console.', { type: 'error' });
      }
    },

    pickRestore() {
      const input = $('#restoreFileInput');
      if (input) input.click();
    },

    restoreFile(file) {
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        UI.toast('That file is too large to be a ReadEase backup.', { type: 'error' });
        return;
      }
      const reader = new FileReader();
      reader.onload = function () {
        const parsed = Utils.safeJsonParse(String(reader.result || ''));
        if (!parsed.ok) {
          UI.toast('That file is not valid JSON. Nothing was changed.', { type: 'error' });
          return;
        }
        let raw = parsed.value;
        if (raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object') {
          raw = raw.data;
        }
        const result = Validation.sanitize(raw);
        if (result.incompatible) {
          UI.toast('That backup comes from a newer version of ReadEase and cannot be loaded safely.', { type: 'error' });
          return;
        }
        const counts = {
          docs: Content.allDocuments().length,
          annotations: Array.isArray(result.data.annotations) ? result.data.annotations.length : 0
        };
        UI.confirm({
          title: 'Replace all application data?',
          message: 'The backup contains ' + counts.annotations + ' annotations and saved preferences. Your current data will be replaced. A browser backup of the current state is kept first.',
          confirmLabel: 'Restore backup',
          danger: false,
          onConfirm: function () {
            App.applyData(result.data);
            UI.toast('Backup restored. ' + counts.annotations + ' annotations loaded.', { type: 'success' });
          }
        });
      };
      reader.onerror = function () {
        UI.toast('The file could not be read. Nothing was changed.', { type: 'error' });
      };
      reader.readAsText(file);
    },

    render() {
      const notes = this.notes().length;
      const highlights = State.data.annotations.length;
      const progressDocs = Object.keys(State.data.progress).length;
      const set = function (id, text) {
        const element = document.getElementById(id);
        if (element) element.textContent = text;
      };
      set('exportNotesSize', notes + ' ' + Utils.plural(notes, 'note'));
      set('exportHighlightsSize', highlights + ' ' + Utils.plural(highlights, 'highlight'));
      set('exportAnnotationsSize', highlights + ' ' + Utils.plural(highlights, 'record'));
      set('exportProgressSize', progressDocs + ' ' + Utils.plural(progressDocs, 'document'));
      const status = $('#exportStatus');
      if (status) status.textContent = '';
    }
  };

  Views.export = function () { Export.render(); };

  /* ======================================================================
     18. SETTINGS — preferences and data management
     ====================================================================== */
  const Settings = {
    bound: false,

    init() {
      if (this.bound) return;
      this.bound = true;

      $$('input[name="appTheme"]').forEach(function (radio) {
        radio.addEventListener('change', function () {
          if (radio.checked) Preferences.setTheme(radio.value);
        });
      });

      const motion = $('#reducedMotionToggle');
      if (motion) {
        motion.addEventListener('change', function () {
          Preferences.setReducedMotion(motion.checked);
        });
      }

      const defaultPreset = $('#defaultPresetSelect');
      if (defaultPreset) {
        defaultPreset.addEventListener('change', function () {
          Preferences.setDefaultPreset(defaultPreset.value);
        });
      }

      const resetPrefs = $('#resetPrefsBtn');
      if (resetPrefs) {
        resetPrefs.addEventListener('click', function () {
          UI.confirm({
            title: 'Reset preferences?',
            message: 'Theme, motion, reading presets, speech settings and the default preset return to their original values. Documents, notes and progress are kept.',
            confirmLabel: 'Reset preferences',
            danger: false,
            onConfirm: function () {
              const defaults = createDefaults();
              State.data.prefs = defaults.prefs;
              State.data.presetOverrides = {};
              State.data.docEdits = {};
              Storage.save();
              Preferences.applyInterface();
              Preferences.apply();
              Nav.build();
              Nav.chrome();
              Settings.render();
              UI.toast('Preferences reset. Your documents and notes are unchanged.', { type: 'success' });
            }
          });
        });
      }

      const clear = $('#clearDataBtn');
      if (clear) {
        clear.addEventListener('click', function () {
          if (!Auth.require('resetWorkspace', 'Only an admin can clear all workspace data.')) return;
          UI.confirm({
            title: 'Clear all application data?',
            message: 'Every document edit, highlight, note, quiz result, bookmark and preference will be removed. A copy of the current data is saved as a browser backup first, but this cannot be undone from inside the app.',
            confirmLabel: 'Clear everything',
            danger: true,
            onConfirm: function () {
              const cleared = Storage.clearAll();
              if (!cleared) {
                UI.toast('The data could not be cleared. Storage may be blocked.', { type: 'error' });
                return;
              }
              State.data = Storage.data;
              App.applyData(State.data, { skipSave: true });
              UI.toast('All application data cleared. A browser backup was kept.', { type: 'success' });
            }
          });
        });
      }

      const inspect = $('#inspectOpenReader');
      if (inspect) {
        inspect.addEventListener('click', function () {
          if (State.data.lastDocId && Content.document(State.data.lastDocId)) {
            Reading.open(State.data.lastDocId);
          } else {
            Nav.go('library');
          }
        });
      }
    },

    render() {
      const prefs = State.data.prefs;
      $$('input[name="appTheme"]').forEach(function (radio) {
        radio.checked = radio.value === prefs.theme;
      });
      const motion = $('#reducedMotionToggle');
      if (motion) motion.checked = prefs.reducedMotion;
      const defaultPreset = $('#defaultPresetSelect');
      if (defaultPreset) defaultPreset.value = prefs.defaultPreset;

      const storage = $('#settingsStorage');
      if (storage) {
        storage.textContent = Storage.available
          ? 'Available — ' + Utils.bytesLabel(Storage.sizeBytes()) + ' in use'
          : 'Unavailable or full';
      }
      const version = $('#settingsVersion');
      if (version) version.textContent = 'v' + APP.dataVersion + ' · ' + APP.name + ' ' + APP.version;
      const docCount = $('#settingsDocCount');
      if (docCount) docCount.textContent = String(Content.allDocuments().length);
      const annotationCount = $('#settingsAnnotationCount');
      if (annotationCount) annotationCount.textContent = String(State.data.annotations.length);
      const aboutVersion = $('#aboutVersion');
      if (aboutVersion) aboutVersion.textContent = APP.version;

      const clearData = $('#clearDataBtn');
      if (clearData) clearData.hidden = !Auth.can('resetWorkspace');

      UI.syncStorageMeter();
    }
  };

  Views.settings = function () { Settings.render(); };

  /* ======================================================================
     19. ACCESSIBILITY REVIEWER
     ====================================================================== */
  const A11Y_CHECKS = [
    { key: 'skip', label: 'The skip link is the first focusable element and jumps to the main content.' },
    { key: 'focus', label: 'Every interactive control shows a visible 3 px focus ring when tabbed to.' },
    { key: 'alt', label: 'All informational images have meaningful alternative text.' },
    { key: 'colour', label: 'Status, errors and charts are not communicated by colour alone.' },
    { key: 'charts', label: 'Every chart has a text summary and an optional data table.' },
    { key: 'text', label: 'The reader supports at least 40 px text and a 90-character measure.' },
    { key: 'motion', label: 'Animation is reduced when the system or in-app preference asks for it.' },
    { key: 'dialogs', label: 'Dialogs close with Escape and return focus to a sensible control.' }
  ];

  const Reviewer = {
    bound: false,

    init() {
      if (this.bound) return;
      this.bound = true;

      ['contrastText', 'contrastBg'].forEach(function (id) {
        const input = document.getElementById(id);
        if (input) input.addEventListener('input', function () { Reviewer.updateContrast(); });
      });

      const checklist = $('#a11yChecklist');
      if (checklist) {
        checklist.addEventListener('change', function (event) {
          const input = event.target.closest('[data-check]');
          if (!input) return;
          const key = input.dataset.check;
          if (input.checked) {
            State.data.reviewChecks[key] = { checked: true, at: new Date().toISOString() };
          } else {
            delete State.data.reviewChecks[key];
          }
          Storage.save();
          Reviewer.updateChecklistProgress();
          UI.announce(key + ' check ' + (input.checked ? 'recorded' : 'cleared'));
        });
      }

      const reset = $('#resetChecklistBtn');
      if (reset) {
        reset.addEventListener('click', function () {
          State.data.reviewChecks = {};
          Storage.save();
          Reviewer.render();
          UI.toast('Accessibility checklist reset.', { type: 'info' });
        });
      }
    },

    presetRatio(typography) {
      const text = typography.bgColor === 'dark'
        ? (EFFECTIVE_TEXT_ON_DARK[typography.textColor] || '#f2ede2')
        : (TEXT_HEX[typography.textColor] || TEXT_HEX.ink);
      const bg = BG_HEX[typography.bgColor] || '#ffffff';
      return Utils.contrastRatio(text, bg);
    },

    updateContrast() {
      const textInput = $('#contrastText');
      const bgInput = $('#contrastBg');
      if (!textInput || !bgInput) return;
      const text = Utils.isHex(textInput.value) ? textInput.value : '#1b1a17';
      const bg = Utils.isHex(bgInput.value) ? bgInput.value : '#ffffff';
      const ratio = Utils.contrastRatio(text, bg);

      const preview = $('#contrastPreview');
      if (preview) {
        preview.style.color = text;
        preview.style.backgroundColor = bg;
      }
      $('#contrastRatio').textContent = ratio.toFixed(1) + ':1';

      const setBadge = function (id, pass) {
        const badge = document.getElementById(id);
        if (!badge) return;
        badge.className = 'status-badge ' + (pass ? 'is-pass' : 'is-fail');
      };
      setBadge('contrastAA', ratio >= 4.5);
      setBadge('contrastAAA', ratio >= 7);
      setBadge('contrastLarge', ratio >= 3);

      const live = $('#liveRegion');
      if (live) live.textContent = 'Contrast ratio ' + ratio.toFixed(1) + ' to 1.';
    },

    renderPresetCompare() {
      const body = $('#presetCompareBody');
      if (!body) return;
      const names = ['standard', 'dyslexia', 'lowvision'];
      const families = {
        serif: 'Book serif', sans: 'Clean sans', humanist: 'Humanist sans',
        legible: 'High-legibility sans', mono: 'Monospace'
      };
      const values = names.map(function (name) {
        return Preferences.baseFor(name);
      });
      const rows = [
        ['Font size', function (t) { return t.fontSize + ' px'; }],
        ['Font family', function (t) { return families[t.fontFamily] || t.fontFamily; }],
        ['Line height', function (t) { return Number(t.lineHeight).toFixed(2); }],
        ['Letter spacing', function (t) { return Number(t.letterSpacing).toFixed(2) + ' em'; }],
        ['Word spacing', function (t) { return Number(t.wordSpacing).toFixed(2) + ' em'; }],
        ['Measure', function (t) { return t.measure + ' ch'; }],
        ['Text on background', function (t) { return t.textColor + ' on ' + t.bgColor; }],
        ['Contrast ratio', function (t) { return Reviewer.presetRatio(t).toFixed(1) + ':1'; }]
      ];
      body.innerHTML = rows.map(function (row) {
        return '<tr><th scope="row">' + Utils.esc(row[0]) + '</th>' +
          values.map(function (value) { return '<td>' + Utils.esc(row[1](value)) + '</td>'; }).join('') + '</tr>';
      }).join('');
    },

    renderInspect() {
      const body = $('#inspectSettingsBody');
      if (!body) return;
      const t = Preferences.typography();
      const families = {
        serif: 'Book serif', sans: 'Clean sans', humanist: 'Humanist sans',
        legible: 'High-legibility sans', mono: 'Monospace'
      };
      const contrast = Preferences.contrast();
      const rows = [
        ['Font size', t.fontSize + ' px'],
        ['Font family', families[t.fontFamily] || t.fontFamily],
        ['Line height', Number(t.lineHeight).toFixed(2)],
        ['Letter spacing', Number(t.letterSpacing).toFixed(2) + ' em'],
        ['Word spacing', Number(t.wordSpacing).toFixed(2) + ' em'],
        ['Measure', t.measure + ' characters'],
        ['Text colour', t.textColor],
        ['Background', t.bgColor],
        ['Contrast', contrast.ratio.toFixed(1) + ':1' + (contrast.passAA ? ' (AA pass)' : ' (fails AA)')]
      ];
      body.innerHTML = rows.map(function (row) {
        return '<tr><th scope="row">' + Utils.esc(row[0]) + '</th><td>' + Utils.esc(row[1]) + '</td></tr>';
      }).join('');
    },

    renderChecklist() {
      const list = $('#a11yChecklist');
      if (!list) return;
      list.innerHTML = A11Y_CHECKS.map(function (check, index) {
        const saved = State.data.reviewChecks[check.key];
        const id = 'a11y-check-' + check.key;
        return '<li><input type="checkbox" id="' + id + '" data-check="' + check.key + '"' +
          (saved && saved.checked ? ' checked' : '') + '>' +
          '<label for="' + id + '">' + Utils.esc(check.label) +
          (saved && saved.at ? ' <span class="field-hint">Recorded ' + Utils.esc(Utils.formatRelative(saved.at)) + '</span>' : '') +
          '</label></li>';
      }).join('');
      this.updateChecklistProgress();
    },

    updateChecklistProgress() {
      const progress = $('#checklistProgress');
      if (!progress) return;
      const count = A11Y_CHECKS.filter(function (check) {
        return State.data.reviewChecks[check.key] && State.data.reviewChecks[check.key].checked;
      }).length;
      progress.textContent = count + ' of ' + A11Y_CHECKS.length + ' checks recorded';
    },

    render() {
      this.updateContrast();
      this.renderPresetCompare();
      this.renderInspect();
      this.renderChecklist();
    }
  };

  Views.accessibility = function () { Reviewer.render(); };

  /* ======================================================================
     20. CONTENT STUDIO — admin document and glossary management
     ====================================================================== */
  const Studio = {
    bound: false,
    tab: 'content',
    editOriginalBody: null,

    init() {
      if (this.bound) return;
      this.bound = true;

      $$('[data-studio-tab]').forEach(function (tab) {
        tab.addEventListener('click', function () { Studio.selectTab(tab.dataset.studioTab); });
        tab.addEventListener('keydown', function (event) {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
          event.preventDefault();
          const tabs = $$('[data-studio-tab]');
          const index = tabs.indexOf(tab);
          const next = event.key === 'ArrowRight'
            ? tabs[(index + 1) % tabs.length]
            : tabs[(index - 1 + tabs.length) % tabs.length];
          Studio.selectTab(next.dataset.studioTab);
          next.focus();
        });
      });

      const docForm = $('#docForm');
      if (docForm) {
        docForm.addEventListener('submit', function (event) {
          event.preventDefault();
          Studio.saveDocument();
        });
      }
      const docCancel = $('#docFormCancel');
      if (docCancel) docCancel.addEventListener('click', function () { Studio.clearDocumentForm(); });

      const docList = $('#studioDocList');
      if (docList) {
        docList.addEventListener('click', function (event) {
          const edit = event.target.closest('[data-doc-edit]');
          if (edit) { Studio.editDocument(edit.dataset.docEdit); return; }
          const remove = event.target.closest('[data-doc-remove]');
          if (remove) Studio.deleteDocument(remove.dataset.docRemove);
        });
      }

      const glossaryForm = $('#glossaryForm');
      if (glossaryForm) {
        glossaryForm.addEventListener('submit', function (event) {
          event.preventDefault();
          Studio.saveGlossary();
        });
      }
      const glossaryCancel = $('#glossaryFormCancel');
      if (glossaryCancel) glossaryCancel.addEventListener('click', function () { Studio.clearGlossaryForm(); });
      const glossaryList = $('#studioGlossaryList');
      if (glossaryList) {
        glossaryList.addEventListener('click', function (event) {
          const edit = event.target.closest('[data-gloss-edit]');
          if (edit) { Studio.editGlossary(edit.dataset.glossEdit); return; }
          const remove = event.target.closest('[data-gloss-remove]');
          if (remove) Studio.deleteGlossary(remove.dataset.glossRemove);
        });
      }

      const questionForm = $('#questionForm');
      if (questionForm) {
        questionForm.addEventListener('submit', function (event) {
          event.preventDefault();
          Studio.saveQuestion();
        });
      }
      const questionReset = $('#questionFormReset');
      if (questionReset) questionReset.addEventListener('click', function () { Studio.clearQuestionForm(); });
      const questionDoc = $('#questionDoc');
      if (questionDoc) questionDoc.addEventListener('change', function () { Studio.renderQuestions(); });
      const questionFilter = $('#studioQuestionDoc');
      if (questionFilter) questionFilter.addEventListener('change', function () { Studio.renderQuestions(); });
      const questionList = $('#studioQuestionList');
      if (questionList) {
        questionList.addEventListener('click', function (event) {
          const remove = event.target.closest('[data-question-remove]');
          if (remove) Studio.deleteQuestion(remove.dataset.questionRemove, remove.dataset.questionDoc);
        });
      }
    },

    selectTab(name) {
      this.tab = name;
      $$('[data-studio-tab]').forEach(function (tab) {
        const selected = tab.dataset.studioTab === name;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
      });
      const panels = { content: 'studioContent', glossary: 'studioGlossary', quiz: 'studioQuiz' };
      Object.keys(panels).forEach(function (key) {
        const panel = document.getElementById(panels[key]);
        if (panel) panel.hidden = key !== name;
      });
    },

    render() {
      this.selectTab(this.tab);
      this.renderDocuments();
      this.renderGlossary();
      this.populateSelects();
      this.renderQuestions();
      const docs = Content.allDocuments();
      const totalQuestions = docs.reduce(function (total, doc) {
        return total + Content.questionCount(doc.id);
      }, 0);
      const set = function (id, text) {
        const element = document.getElementById(id);
        if (element) element.textContent = text;
      };
      set('studioDocCount', docs.length + ' ' + Utils.plural(docs.length, 'document'));
      set('studioGlossaryCount', Content.allGlossary().length + ' ' + Utils.plural(Content.allGlossary().length, 'entry', 'entries'));
      set('studioQuestionCount', totalQuestions + ' ' + Utils.plural(totalQuestions, 'question'));
    },

    blocksToText(blocks) {
      return blocks.map(function (block) {
        if (block.type === 'h2') return '## ' + (block.text || '');
        if (block.type === 'h3') return '### ' + (block.text || '');
        if (block.type === 'p') return block.text || '';
        if (block.type === 'quote') return '> ' + (block.text || '');
        if (block.type === 'list') return (block.items || []).map(function (item) { return '- ' + item; }).join('\n');
        if (block.type === 'table') {
          const rows = (block.rows || []).map(function (row) { return row.join(' · '); }).join('\n\n');
          return '## ' + (block.caption || 'Table') + '\n\n' + rows;
        }
        return '';
      }).filter(Boolean).join('\n\n');
    },

    clearDocumentForm() {
      const form = $('#docForm');
      if (form) form.reset();
      $('#docEditId').value = '';
      const submit = $('#docFormSubmit');
      if (submit) submit.textContent = 'Add document';
      const error = $('#docFormError');
      if (error) { error.hidden = true; error.textContent = ''; }
      this.editOriginalBody = null;
    },

    editDocument(id) {
      const doc = Content.document(id);
      if (!doc) return;
      $('#docEditId').value = doc.id;
      $('#docTitle').value = doc.title;
      $('#docCategory').value = doc.category;
      $('#docDescription').value = doc.description;
      const body = this.blocksToText(doc.blocks);
      $('#docBody').value = body;
      this.editOriginalBody = body;
      const submit = $('#docFormSubmit');
      if (submit) submit.textContent = 'Save changes';
      this.selectTab('content');
      const form = $('#docForm');
      if (form) form.scrollIntoView({ behavior: Preferences.prefs().reducedMotion ? 'auto' : 'smooth', block: 'start' });
      window.setTimeout(function () { $('#docTitle').focus(); }, 220);
    },

    saveDocument() {
      const id = $('#docEditId').value;
      const title = $('#docTitle').value.trim();
      const category = $('#docCategory').value.trim() || 'General';
      const description = $('#docDescription').value.trim();
      const body = $('#docBody').value;
      const error = $('#docFormError');

      if (!title) {
        error.hidden = false;
        error.textContent = 'Give the document a title before saving.';
        $('#docTitle').focus();
        return;
      }
      if (!description) {
        error.hidden = false;
        error.textContent = 'Add a short description so readers can judge the document.';
        $('#docDescription').focus();
        return;
      }
      const parsed = Validation.parseDocumentBody(body);
      if (!parsed.ok) {
        error.hidden = false;
        error.textContent = parsed.message;
        $('#docBody').focus();
        return;
      }
      error.hidden = true;

      if (id) {
        const existing = Content.document(id);
        if (!existing) {
          error.hidden = false;
          error.textContent = 'This document no longer exists. Clear the form and start again.';
          return;
        }
        const keepBlocks = this.editOriginalBody !== null && body === this.editOriginalBody;
        const blocks = keepBlocks ? existing.blocks : parsed.blocks;
        if (existing.source === 'custom') {
          const custom = State.data.customDocs.find(function (doc) { return doc.id === id; });
          if (custom) {
            custom.title = title;
            custom.category = category;
            custom.description = description;
            custom.blocks = blocks;
            custom.minutes = Math.max(1, Math.round(Content.wordCount(custom) / 180));
          }
        } else {
          State.data.docEdits[id] = {
            title: title,
            category: category,
            description: description,
            blocks: blocks
          };
        }
        Storage.save();
        this.clearDocumentForm();
        this.render();
        UI.toast('Document updated.', { type: 'success' });
        return;
      }

      const doc = {
        id: Utils.uid('doc'),
        title: title,
        category: category,
        description: description,
        source: 'custom',
        minutes: 1,
        blocks: parsed.blocks,
        quiz: []
      };
      doc.minutes = Math.max(1, Math.round(Content.wordCount(doc) / 180));
      State.data.customDocs.push(doc);
      Storage.save();
      this.clearDocumentForm();
      this.render();
      const datalist = $('#categoryOptions');
      if (datalist) {
        const categories = Content.categories();
        datalist.innerHTML = categories.map(function (name) {
          return '<option value="' + Utils.esc(name) + '"></option>';
        }).join('');
      }
      UI.toast('Document added to the library.', {
        type: 'success',
        action: { label: 'Open', onClick: function () { Reading.open(doc.id); } }
      });
    },

    renderDocuments() {
      const body = $('#studioDocList');
      if (!body) return;
      const docs = Content.allDocuments().sort(function (a, b) {
        if (a.source !== b.source) return a.source === 'custom' ? -1 : 1;
        return a.title.localeCompare(b.title);
      });
      body.innerHTML = docs.map(function (doc) {
        return '<tr>' +
          '<th scope="row">' + Utils.esc(doc.title) + '</th>' +
          '<td>' + Utils.esc(doc.category) + '</td>' +
          '<td>' + Utils.esc(Reading.sourceLabel(doc)) + '</td>' +
          '<td>' + Content.wordCount(doc) + '</td>' +
          '<td><div class="table-actions">' +
            '<button class="icon-btn icon-btn--sm" type="button" data-doc-edit="' + Utils.esc(doc.id) + '" aria-label="Edit ' + Utils.esc(doc.title) + '" title="Edit"><svg class="icon icon--sm" aria-hidden="true"><use href="#i-edit"></use></svg></button>' +
            '<button class="icon-btn icon-btn--sm" type="button" data-doc-remove="' + Utils.esc(doc.id) + '" aria-label="Remove ' + Utils.esc(doc.title) + '" title="Remove"><svg class="icon icon--sm" aria-hidden="true"><use href="#i-trash"></use></svg></button>' +
          '</div></td>' +
        '</tr>';
      }).join('');
    },

    deleteDocument(id) {
      const doc = Content.document(id);
      if (!doc) return;
      UI.confirm({
        title: 'Remove this document?',
        message: '“' + doc.title + '” will be hidden from the library. Notes, highlights and progress are kept and return if the removal is undone.',
        confirmLabel: 'Remove document',
        onConfirm: function () {
          if (!State.data.removedDocs.includes(id)) State.data.removedDocs.push(id);
          if (State.data.lastDocId === id) State.data.lastDocId = null;
          Storage.save();
          Studio.render();
          if (typeof Charts !== 'undefined') Charts.redrawAll();
          UI.toast('Document removed.', {
            type: 'success',
            action: {
              label: 'Undo',
              onClick: function () {
                State.data.removedDocs = State.data.removedDocs.filter(function (item) { return item !== id; });
                Storage.save();
                Studio.render();
              }
            }
          });
        }
      });
    },

    clearGlossaryForm() {
      const form = $('#glossaryForm');
      if (form) form.reset();
      $('#glossaryEditId').value = '';
      $('#glossaryFormSubmit').textContent = 'Add entry';
      const error = $('#glossaryFormError');
      if (error) { error.hidden = true; error.textContent = ''; }
    },

    editGlossary(id) {
      const entry = Content.glossaryEntry(id);
      if (!entry) return;
      $('#glossaryEditId').value = entry.id;
      $('#glossaryTerm').value = entry.term;
      $('#glossaryCatInput').value = entry.category;
      $('#glossaryDefinition').value = entry.definition;
      $('#glossaryExample').value = entry.example || '';
      $('#glossaryFormSubmit').textContent = 'Save changes';
      this.selectTab('glossary');
      const form = $('#glossaryForm');
      if (form) form.scrollIntoView({ behavior: Preferences.prefs().reducedMotion ? 'auto' : 'smooth', block: 'start' });
      window.setTimeout(function () { $('#glossaryTerm').focus(); }, 220);
    },

    saveGlossary() {
      const id = $('#glossaryEditId').value;
      const term = $('#glossaryTerm').value.trim();
      const category = $('#glossaryCatInput').value.trim() || 'General';
      const definition = $('#glossaryDefinition').value.trim();
      const example = $('#glossaryExample').value.trim();
      const error = $('#glossaryFormError');

      if (!term) {
        error.hidden = false;
        error.textContent = 'Enter the word or phrase.';
        $('#glossaryTerm').focus();
        return;
      }
      if (definition.length < 10) {
        error.hidden = false;
        error.textContent = 'Write a definition of at least 10 characters.';
        $('#glossaryDefinition').focus();
        return;
      }
      const duplicate = Content.allGlossary().some(function (entry) {
        return entry.id !== id && entry.term.toLowerCase() === term.toLowerCase();
      });
      if (duplicate) {
        error.hidden = false;
        error.textContent = 'That term already exists in the glossary. Edit the existing entry instead.';
        return;
      }
      error.hidden = true;
      const payload = {
        term: term.slice(0, 60),
        category: category.slice(0, 40),
        definition: definition.slice(0, 420),
        example: example.slice(0, 220)
      };

      if (id) {
        const custom = State.data.customGlossary.find(function (entry) { return entry.id === id; });
        if (custom) {
          Object.assign(custom, payload);
        } else {
          State.data.glossaryEdits[id] = payload;
        }
        Storage.save();
        this.clearGlossaryForm();
        this.render();
        UI.toast('Glossary entry updated.', { type: 'success' });
        return;
      }

      State.data.customGlossary.push(Object.assign({ id: Utils.uid('g') }, payload));
      Storage.save();
      this.clearGlossaryForm();
      this.render();
      UI.toast('Glossary entry added.', { type: 'success' });
    },

    renderGlossary() {
      const body = $('#studioGlossaryList');
      if (!body) return;
      const entries = Content.allGlossary();
      body.innerHTML = entries.map(function (entry) {
        const custom = State.data.customGlossary.some(function (item) { return item.id === entry.id; });
        return '<tr>' +
          '<th scope="row">' + Utils.esc(entry.term) + '</th>' +
          '<td>' + Utils.esc(entry.category) + '</td>' +
          '<td>' + (custom ? 'Your entry' : 'Sample') + '</td>' +
          '<td><div class="table-actions">' +
            '<button class="icon-btn icon-btn--sm" type="button" data-gloss-edit="' + Utils.esc(entry.id) + '" aria-label="Edit ' + Utils.esc(entry.term) + '" title="Edit"><svg class="icon icon--sm" aria-hidden="true"><use href="#i-edit"></use></svg></button>' +
            '<button class="icon-btn icon-btn--sm" type="button" data-gloss-remove="' + Utils.esc(entry.id) + '" aria-label="Remove ' + Utils.esc(entry.term) + '" title="Remove"><svg class="icon icon--sm" aria-hidden="true"><use href="#i-trash"></use></svg></button>' +
          '</div></td>' +
        '</tr>';
      }).join('');
      const datalist = $('#glossaryCategoryOptions');
      if (datalist) {
        datalist.innerHTML = Content.glossaryCategories().map(function (category) {
          return '<option value="' + Utils.esc(category) + '"></option>';
        }).join('');
      }
    },

    deleteGlossary(id) {
      const entry = Content.glossaryEntry(id);
      if (!entry) return;
      UI.confirm({
        title: 'Remove this glossary entry?',
        message: '“' + entry.term + '” will no longer appear in the glossary or as a linked word. Saved vocabulary copies are not affected.',
        confirmLabel: 'Remove entry',
        onConfirm: function () {
          const customIndex = State.data.customGlossary.findIndex(function (item) { return item.id === id; });
          if (customIndex !== -1) {
            State.data.customGlossary.splice(customIndex, 1);
          } else if (!State.data.removedGlossary.includes(id)) {
            State.data.removedGlossary.push(id);
          }
          Storage.save();
          Studio.render();
          UI.toast('Glossary entry removed.', {
            type: 'success',
            action: {
              label: 'Undo',
              onClick: function () {
                State.data.removedGlossary = State.data.removedGlossary.filter(function (item) { return item !== id; });
                Storage.save();
                Studio.render();
              }
            }
          });
        }
      });
    },

    populateSelects() {
      const docs = Content.allDocuments().sort(function (a, b) { return a.title.localeCompare(b.title); });
      const questionDoc = $('#questionDoc');
      if (questionDoc) {
        const current = questionDoc.value;
        questionDoc.innerHTML = docs.map(function (doc) {
          return '<option value="' + Utils.esc(doc.id) + '">' + Utils.esc(doc.title) + '</option>';
        }).join('');
        if (current && docs.some(function (doc) { return doc.id === current; })) {
          questionDoc.value = current;
        } else if (docs.some(function (doc) { return doc.id === 'doc_comprehension'; })) {
          questionDoc.value = 'doc_comprehension';
        }
      }
      const filter = $('#studioQuestionDoc');
      if (filter) {
        const current = filter.value;
        filter.innerHTML = '<option value="all">All documents</option>' + docs.map(function (doc) {
          return '<option value="' + Utils.esc(doc.id) + '">' + Utils.esc(doc.title) + '</option>';
        }).join('');
        if (current && (current === 'all' || docs.some(function (doc) { return doc.id === current; }))) {
          filter.value = current;
        } else if (docs.some(function (doc) { return doc.id === 'doc_comprehension'; })) {
          filter.value = 'doc_comprehension';
        } else {
          filter.value = 'all';
        }
      }
    },

    clearQuestionForm() {
      const form = $('#questionForm');
      if (form) form.reset();
      const error = $('#questionFormError');
      if (error) { error.hidden = true; error.textContent = ''; }
    },

    saveQuestion() {
      const docId = $('#questionDoc').value;
      const text = $('#questionText').value.trim();
      const options = ['A', 'B', 'C', 'D'].map(function (letter) {
        return $('#questionOption' + letter).value.trim();
      });
      const answer = Number($('#questionAnswer').value);
      const explanation = $('#questionExplanation').value.trim();
      const error = $('#questionFormError');

      if (!docId) {
        error.hidden = false;
        error.textContent = 'Choose a document for this question.';
        return;
      }
      if (!text) {
        error.hidden = false;
        error.textContent = 'Write the question text.';
        $('#questionText').focus();
        return;
      }
      if (options.some(function (option) { return !option; })) {
        error.hidden = false;
        error.textContent = 'All four answer options are required.';
        return;
      }
      if (Number.isNaN(answer) || answer < 0 || answer > 3) {
        error.hidden = false;
        error.textContent = 'Choose which option is correct.';
        return;
      }
      error.hidden = true;

      if (!State.data.customQuestions[docId]) State.data.customQuestions[docId] = [];
      State.data.customQuestions[docId].push({
        id: Utils.uid('q'),
        q: text.slice(0, 240),
        options: options.map(function (option) { return option.slice(0, 160); }),
        answer: answer,
        explain: explanation.slice(0, 280)
      });
      Storage.save();
      this.clearQuestionForm();
      this.render();
      UI.toast('Quiz question added to “' + (Content.document(docId) ? Content.document(docId).title : 'document') + '”.', { type: 'success' });
    },

    renderQuestions() {
      const body = $('#studioQuestionList');
      if (!body) return;
      const filter = $('#studioQuestionDoc') ? $('#studioQuestionDoc').value : 'all';
      const docs = Content.allDocuments().filter(function (doc) {
        return filter === 'all' || doc.id === filter;
      });
      const rows = [];
      docs.forEach(function (doc) {
        Content.questions(doc.id).forEach(function (question) {
          rows.push({ doc: doc, question: question });
        });
      });
      if (!rows.length) {
        body.innerHTML = '<tr><td colspan="3" class="muted">No questions for this selection yet.</td></tr>';
        return;
      }
      body.innerHTML = rows.map(function (row) {
        return '<tr>' +
          '<th scope="row"><span class="test-detail">' + Utils.esc(row.doc.title) + '</span>' + Utils.esc(row.question.q) + '</th>' +
          '<td>' + Utils.esc(row.question.options[row.question.answer]) + '</td>' +
          '<td><button class="icon-btn icon-btn--sm" type="button" data-question-remove="' + Utils.esc(row.question.id) + '" data-question-doc="' + Utils.esc(row.doc.id) + '" aria-label="Delete question" title="Delete"><svg class="icon icon--sm" aria-hidden="true"><use href="#i-trash"></use></svg></button></td>' +
        '</tr>';
      }).join('');
    },

    deleteQuestion(questionId, docId) {
      const customList = State.data.customQuestions[docId] || [];
      const customIndex = customList.findIndex(function (question) { return question.id === questionId; });
      if (customIndex !== -1) {
        const snapshot = customList[customIndex];
        customList.splice(customIndex, 1);
        Storage.save();
        this.renderQuestions();
        UI.toast('Question deleted.', {
          type: 'success',
          action: {
            label: 'Undo',
            onClick: function () {
              State.data.customQuestions[docId].splice(customIndex, 0, snapshot);
              Storage.save();
              Studio.renderQuestions();
            }
          }
        });
        return;
      }
      const doc = Content.document(docId);
      const question = doc && doc.quiz ? doc.quiz.find(function (item) { return item.id === questionId; }) : null;
      if (!question) return;
      UI.confirm({
        title: 'Remove this sample question?',
        message: 'The question will be hidden from knowledge checks. You can undo the removal afterwards.',
        confirmLabel: 'Remove question',
        onConfirm: function () {
          if (!State.data.removedQuestions.includes(questionId)) {
            State.data.removedQuestions.push(questionId);
          }
          Storage.save();
          Studio.render();
          UI.toast('Sample question removed.', {
            type: 'success',
            action: {
              label: 'Undo',
              onClick: function () {
                State.data.removedQuestions = State.data.removedQuestions.filter(function (item) {
                  return item !== questionId;
                });
                Storage.save();
                Studio.render();
              }
            }
          });
        }
      });
    }
  };

  Views.studio = function () { Studio.render(); };

  /* ======================================================================
     20b. ADMIN — overview and account management (admin only)
     ====================================================================== */
  const Admin = {
    bound: false,

    init() {
      if (this.bound) return;
      this.bound = true;

      const form = $('#addUserForm');
      if (form) {
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          Admin.addUser();
        });
      }

      const body = $('#usersTableBody');
      if (body) {
        body.addEventListener('click', function (event) {
          const password = event.target.closest('[data-user-password]');
          if (password) {
            Admin.openPasswordDialog(password.dataset.userPassword);
            return;
          }
          const toggle = event.target.closest('[data-user-toggle]');
          if (toggle) {
            Admin.toggleActive(toggle.dataset.userToggle);
            return;
          }
          const remove = event.target.closest('[data-user-delete]');
          if (remove) Admin.confirmDelete(remove.dataset.userDelete);
        });
        body.addEventListener('change', function (event) {
          const select = event.target.closest('[data-user-role]');
          if (select) Admin.changeRole(select.dataset.userRole, select.value);
        });
      }

      const passwordForm = $('#passwordForm');
      if (passwordForm) {
        passwordForm.addEventListener('submit', function (event) {
          event.preventDefault();
          Admin.resetPassword();
        });
      }

      const clearAudit = $('#clearAuditBtn');
      if (clearAudit) {
        clearAudit.addEventListener('click', function () {
          if (!Auth.require('viewAudit', 'Only an admin can clear the audit log.')) return;
          State.data.auditLog = [];
          Auth.log('Cleared audit log', '');
          Storage.save();
          Admin.renderUsers();
          Admin.renderOverview();
          UI.toast('Audit log cleared.', { type: 'success' });
        });
      }
    },

    setText(id, value) {
      const element = document.getElementById(id);
      if (element) element.textContent = String(value);
    },

    renderOverview() {
      const users = Auth.users();
      const active = users.filter(function (user) { return user.active; });
      const docs = Content.allDocuments();
      const annotations = State.data.annotations || [];
      const quizResults = State.data.quizResults || [];

      this.setText('adminUsersValue', active.length + ' / ' + users.length);
      this.setText('adminUsersNote', active.length + ' active of ' + users.length + ' accounts');
      this.setText('adminDocsValue', docs.length);
      const custom = docs.filter(function (doc) { return doc.source === 'custom'; }).length;
      this.setText('adminDocsNote', custom + ' custom, ' + (docs.length - custom) + ' sample');
      this.setText('adminAnnotationsValue', annotations.length);
      this.setText('adminAnnotationsNote', annotations.filter(function (item) { return item.note; }).length + ' with a written note');
      this.setText('adminQuizValue', quizResults.length);
      this.setText('adminQuizNote', quizResults.length
        ? 'Latest attempt ' + Utils.formatRelative(quizResults[quizResults.length - 1].date)
        : 'No attempts recorded yet');

      const list = $('#adminRoleList');
      if (list) {
        list.innerHTML = Object.keys(ROLES).map(function (role) {
          const count = users.filter(function (user) { return user.role === role; }).length;
          const activeCount = users.filter(function (user) { return user.role === role && user.active; }).length;
          return '<li>' +
            '<span class="role-dot" data-role="' + role + '" aria-hidden="true"></span>' +
            '<span class="role-dist__label">' + Utils.esc(ROLES[role].label) + '</span>' +
            '<span class="role-dist__count">' + activeCount + ' active<span class="muted"> · ' + count + ' total</span></span>' +
          '</li>';
        }).join('');
      }

      const user = Auth.current();
      this.setText('adminSessionValue', user
        ? user.name + ' · ' + (ROLES[user.role] || ROLES.user).label
        : 'Not signed in');
      this.setText('adminStorageValue', Storage.available
        ? Utils.bytesLabel(Storage.sizeBytes()) + ' in this browser'
        : 'Unavailable');

      this.renderAudit($('#adminAuditList'), 6);
    },

    renderUsers() {
      this.renderUserTable();
      this.renderAudit($('#auditList'), 50);
    },

    renderUserTable() {
      const body = $('#usersTableBody');
      if (!body) return;
      const users = Auth.users();
      const me = Auth.current();
      const active = users.filter(function (user) { return user.active; }).length;
      const summary = $('#usersSummary');
      if (summary) {
        summary.textContent = users.length + ' ' + Utils.plural(users.length, 'account') + ' · ' +
          active + ' active · ' + (users.length - active) + ' deactivated';
      }

      body.innerHTML = users.map(function (user) {
        const info = ROLES[user.role] || ROLES.user;
        const self = Boolean(me && me.id === user.id);
        const options = Object.keys(ROLES).map(function (role) {
          return '<option value="' + role + '"' + (role === user.role ? ' selected' : '') + '>' +
            Utils.esc(ROLES[role].label) + '</option>';
        }).join('');
        return '<tr>' +
          '<th scope="row">' + Utils.esc(user.name) +
            (self ? ' <span class="chip chip--soft">You</span>' : '') + '</th>' +
          '<td>' + Utils.esc(user.username || '—') + '</td>' +
          '<td><div class="select-wrap select-wrap--compact">' +
            '<select class="select select--sm" data-user-role="' + Utils.esc(user.id) + '" aria-label="Role for ' +
              Utils.esc(user.name) + '"' + (self ? ' disabled title="You cannot change your own role"' : '') + '>' +
              options + '</select>' +
            '<svg class="icon icon--sm" aria-hidden="true"><use href="#i-chevron"></use></svg>' +
          '</div></td>' +
          '<td><span class="status-chip status-chip--' + (user.active ? 'active' : 'inactive') + '">' +
            (user.active ? 'Active' : 'Deactivated') + '</span></td>' +
          '<td>' + (user.lastLogin ? Utils.formatRelative(user.lastLogin) : 'Never') + '</td>' +
          '<td><div class="table-actions">' +
            '<button class="btn btn--quiet btn--xs" type="button" data-user-password="' + Utils.esc(user.id) + '">Password</button>' +
            '<button class="btn btn--quiet btn--xs" type="button" data-user-toggle="' + Utils.esc(user.id) + '"' +
              (self ? ' disabled title="You cannot deactivate your own account"' : '') + '>' +
              (user.active ? 'Deactivate' : 'Activate') + '</button>' +
            '<button class="icon-btn icon-btn--sm" type="button" data-user-delete="' + Utils.esc(user.id) +
              '" aria-label="Delete ' + Utils.esc(user.name) + '" title="Delete account"' +
              (self ? ' disabled' : '') + '>' +
              '<svg class="icon icon--sm" aria-hidden="true"><use href="#i-trash"></use></svg></button>' +
          '</div></td>' +
        '</tr>';
      }).join('');
    },

    addUser() {
      if (!Auth.require('manageUsers', 'Only an admin can add accounts.')) return;
      const nameField = $('#newUserName');
      const usernameField = $('#newUserUsername');
      const passwordField = $('#newUserPassword');
      const roleField = $('#newUserRole');
      const error = $('#addUserError');
      const name = Utils.normalizeSpace(nameField ? nameField.value : '');
      const username = Utils.normalizeSpace(usernameField ? usernameField.value : '')
        .replace(/\s+/g, '').toLowerCase();
      const password = passwordField ? passwordField.value : '';
      const role = roleField ? roleField.value : 'user';

      const fail = function (message) {
        if (error) {
          error.textContent = message;
          error.hidden = false;
        }
        UI.toast(message, { type: 'error' });
      };

      if (name.length < 2) return fail('Enter a name with at least two characters.');
      if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
        return fail('Username must be 3–30 characters: letters, numbers, dot, dash or underscore.');
      }
      if (!ROLES[role]) return fail('Choose a valid role.');
      const duplicate = Auth.users().some(function (user) {
        return String(user.username || '').toLowerCase() === username;
      });
      if (duplicate) return fail('That username is already in use.');
      if (password.length < 4) return fail('Choose a password of at least four characters.');

      Auth.users().push({
        id: Utils.uid('user'),
        name: name.slice(0, 80),
        username: username,
        password: password,
        role: role,
        active: true,
        createdAt: new Date().toISOString(),
        lastLogin: null
      });
      Auth.log('Added account', name + ' (' + ROLES[role].label + ')');
      Storage.save();
      if (error) error.hidden = true;
      if (nameField) nameField.value = '';
      if (usernameField) usernameField.value = '';
      if (passwordField) passwordField.value = '';
      if (roleField) roleField.value = 'user';
      this.renderUserTable();
      this.renderOverview();
      this.renderAudit($('#auditList'), 50);
      UI.toast('Account added.', { type: 'success' });
    },

    openPasswordDialog(userId) {
      if (!Auth.require('manageUsers', 'Only an admin can reset passwords.')) return;
      const user = Auth.find(userId);
      if (!user) return;
      const idField = $('#passwordUserId');
      const input = $('#passwordInput');
      const sub = $('#passwordSub');
      const error = $('#passwordError');
      if (idField) idField.value = user.id;
      if (input) input.value = '';
      if (sub) sub.textContent = 'Set a new password for ' + user.name + ' (' + user.username + ').';
      if (error) {
        error.hidden = true;
        error.textContent = '';
      }
      UI.openDialog('passwordDialog');
      if (input) {
        try { input.focus({ preventScroll: true }); } catch (focusError) { input.focus(); }
      }
    },

    resetPassword() {
      if (!Auth.require('manageUsers', 'Only an admin can reset passwords.')) return;
      const idField = $('#passwordUserId');
      const input = $('#passwordInput');
      const error = $('#passwordError');
      const result = Auth.setPassword(idField ? idField.value : '', input ? input.value : '');
      if (!result.ok) {
        if (error) {
          error.textContent = result.message;
          error.hidden = false;
        }
        UI.toast(result.message, { type: 'error' });
        return;
      }
      UI.closeDialog('passwordDialog');
      this.renderUserTable();
      this.renderOverview();
      this.renderAudit($('#auditList'), 50);
      UI.toast('Password updated for ' + result.user.name + '.', { type: 'success' });
    },

    changeRole(userId, role) {
      if (!Auth.require('manageUsers', 'Only an admin can change roles.')) return;
      const user = Auth.find(userId);
      const me = Auth.current();
      if (!user || !ROLES[role]) return;
      if (me && me.id === user.id) {
        UI.toast('You cannot change your own role. Sign in as another admin instead.', { type: 'error' });
        this.renderUserTable();
        return;
      }
      if (user.role === 'admin' && role !== 'admin' && this.activeAdminCount() <= 1) {
        UI.toast('Keep at least one active admin.', { type: 'error' });
        this.renderUserTable();
        return;
      }
      const previous = user.role;
      user.role = role;
      Auth.log('Changed role', user.name + ': ' + ROLES[previous].label + ' → ' + ROLES[role].label);
      Storage.save();
      this.renderUserTable();
      this.renderOverview();
      this.renderAudit($('#auditList'), 50);
      UI.toast(user.name + ' is now ' + ROLES[role].label + '.', { type: 'success' });
    },

    toggleActive(userId) {
      if (!Auth.require('manageUsers', 'Only an admin can change account status.')) return;
      const user = Auth.find(userId);
      const me = Auth.current();
      if (!user) return;
      if (me && me.id === user.id) {
        UI.toast('You cannot deactivate your own account.', { type: 'error' });
        return;
      }
      if (user.active && user.role === 'admin' && this.activeAdminCount() <= 1) {
        UI.toast('Keep at least one active admin.', { type: 'error' });
        return;
      }
      user.active = !user.active;
      Auth.log(user.active ? 'Activated account' : 'Deactivated account', user.name);
      Storage.save();
      this.renderUserTable();
      this.renderOverview();
      this.renderAudit($('#auditList'), 50);
      UI.toast(user.name + (user.active ? ' can sign in again.' : ' can no longer sign in.'), { type: 'success' });
    },

    confirmDelete(userId) {
      if (!Auth.require('manageUsers', 'Only an admin can delete accounts.')) return;
      const user = Auth.find(userId);
      const me = Auth.current();
      if (!user) return;
      if (me && me.id === user.id) {
        UI.toast('You cannot delete the account you are using.', { type: 'error' });
        return;
      }
      if (user.role === 'admin' && this.activeAdminCount() <= 1) {
        UI.toast('Keep at least one active admin.', { type: 'error' });
        return;
      }
      UI.confirm({
        title: 'Delete this account?',
        message: '“' + user.name + '” will be removed from this browser. Reading data is shared across the workspace, so notes and progress are not deleted with the account.',
        confirmLabel: 'Delete account',
        danger: true,
        onConfirm: function () {
          State.data.users = Auth.users().filter(function (item) { return item.id !== userId; });
          Auth.log('Deleted account', user.name);
          Storage.save();
          Admin.renderUserTable();
          Admin.renderOverview();
          Admin.renderAudit($('#auditList'), 50);
          UI.toast('Account deleted.', { type: 'success' });
        }
      });
    },

    activeAdminCount() {
      return Auth.users().filter(function (user) {
        return user.role === 'admin' && user.active;
      }).length;
    },

    renderAudit(list, limit) {
      if (!list) return;
      const entries = (State.data.auditLog || []).slice(0, limit || 20);
      if (!entries.length) {
        list.innerHTML = '<li class="audit-empty">No admin activity recorded yet. Signing in or changing an account adds an entry.</li>';
        return;
      }
      list.innerHTML = entries.map(function (entry) {
        return '<li class="audit-item">' +
          '<span class="audit-dot" aria-hidden="true"></span>' +
          '<span class="audit-body">' +
            '<span class="audit-action">' + Utils.esc(entry.action) + '</span>' +
            (entry.target ? ' <span class="audit-target">' + Utils.esc(entry.target) + '</span>' : '') +
            '<span class="audit-meta">' + Utils.esc(entry.actorName) + ' · ' + Utils.formatRelative(entry.at) + '</span>' +
          '</span>' +
        '</li>';
      }).join('');
    }
  };

  Views.admin = function () { Admin.renderOverview(); };
  Views.users = function () { Admin.renderUsers(); };

  /* ======================================================================
     21. AUTOMATED TESTS — run against a temporary data snapshot
     ====================================================================== */
  const TestAssert = {
    ok(value, message) {
      if (!value) throw new Error(message || 'Expected a truthy value.');
    },

    equal(actual, expected, message) {
      if (actual !== expected) {
        throw new Error((message || 'Values differ') + ': expected ' +
          JSON.stringify(expected) + ', received ' + JSON.stringify(actual) + '.');
      }
    },

    close(actual, expected, tolerance, message) {
      if (Math.abs(Number(actual) - Number(expected)) > tolerance) {
        throw new Error((message || 'Numbers differ') + ': expected ' + expected +
          ' ± ' + tolerance + ', received ' + actual + '.');
      }
    },

    includes(haystack, needle, message) {
      if (String(haystack).indexOf(needle) === -1) {
        throw new Error((message || 'Text was not found') + ': "' + needle + '".');
      }
    }
  };

  const Tests = {
    bound: false,
    running: false,
    lastResults: [],
    lastDuration: 0,

    init() {
      if (this.bound) return;
      this.bound = true;
      const button = $('#runTestsBtn');
      if (button) button.addEventListener('click', function () { Tests.run(); });
    },

    cases: [
      {
        group: 'Utilities',
        name: 'Clamp keeps numbers inside a limit and handles bad input',
        run: function () {
          TestAssert.equal(Utils.clamp(-8, 0, 10), 0, 'Low value clamped');
          TestAssert.equal(Utils.clamp(42, 0, 10), 10, 'High value clamped');
          TestAssert.equal(Utils.clamp(4, 0, 10), 4, 'Middle value kept');
          TestAssert.equal(Utils.clamp('not a number', 2, 8), 2, 'Invalid input falls back to the minimum');
          return 'Four boundary cases checked.';
        }
      },
      {
        group: 'Utilities',
        name: 'Rounding and formatting follow the documented steps',
        run: function () {
          TestAssert.equal(Utils.roundTo(1.2345, 0.01), 1.23, 'Two decimal places');
          TestAssert.equal(Utils.roundTo(17.6, 2), 18, 'Whole-number step');
          TestAssert.equal(Utils.formatDuration(0), '0m', 'Zero seconds');
          TestAssert.equal(Utils.formatDuration(45), '<1m', 'Under one minute');
          TestAssert.equal(Utils.formatDuration(60), '1m', 'One minute');
          TestAssert.equal(Utils.formatDuration(3725), '1h 2m', 'Hours and minutes');
          return 'Rounding and duration labels match the interface.';
        }
      },
      {
        group: 'Utilities',
        name: 'Safe JSON parsing reports success and failure',
        run: function () {
          const good = Utils.safeJsonParse('{"answer":42}');
          TestAssert.ok(good.ok, 'Valid JSON should parse');
          TestAssert.equal(good.value.answer, 42, 'Parsed value is available');
          const bad = Utils.safeJsonParse('{not json}');
          TestAssert.equal(bad.ok, false, 'Broken JSON should be rejected');
          TestAssert.ok(bad.error, 'An error object is returned');
          return 'Valid and broken JSON were handled without throwing.';
        }
      },
      {
        group: 'Accessibility',
        name: 'WCAG contrast ratio maths matches black on white',
        run: function () {
          TestAssert.close(Utils.contrastRatio('#000000', '#ffffff'), 21, 0.01, 'Black on white');
          TestAssert.close(Utils.contrastRatio('#ffffff', '#000000'), 21, 0.01, 'Order should not matter');
          TestAssert.ok(Utils.contrastRatio('#eeeeee', '#ffffff') < 1.3, 'Pale grey on white is low contrast');
          TestAssert.equal(Utils.isHex('#123456'), true, 'Six-digit hex accepted');
          TestAssert.equal(Utils.isHex('#12345'), false, 'Short hex rejected');
          return 'Contrast values are symmetric and correctly labelled.';
        }
      },
      {
        group: 'Validation',
        name: 'Typography values are clamped and unknown choices rejected',
        run: function () {
          const result = Validation.typography({
            fontSize: 999,
            lineHeight: 0,
            letterSpacing: 9,
            wordSpacing: -2,
            measure: 999,
            fontFamily: 'comic-sans',
            textColor: 'lime',
            bgColor: 'neon'
          }, PRESETS.standard.typography);
          TestAssert.equal(result.fontSize, LIMITS.fontSize.max, 'Font size clamped');
          TestAssert.equal(result.lineHeight, LIMITS.lineHeight.min, 'Line height clamped');
          TestAssert.equal(result.letterSpacing, LIMITS.letterSpacing.max, 'Letter spacing clamped');
          TestAssert.equal(result.wordSpacing, LIMITS.wordSpacing.min, 'Word spacing clamped');
          TestAssert.equal(result.measure, LIMITS.measure.max, 'Measure clamped');
          TestAssert.equal(result.fontFamily, 'serif', 'Unknown font falls back');
          TestAssert.equal(result.textColor, 'ink', 'Unknown text colour falls back');
          TestAssert.equal(result.bgColor, 'white', 'Unknown background falls back');
          return 'All eight typography fields were validated.';
        }
      },
      {
        group: 'Validation',
        name: 'Saved data is repaired and future versions are refused',
        run: function () {
          const valid = {
            id: 'ann_valid', docId: 'doc_comprehension', blockId: 'b0',
            start: 0, end: 5, text: 'Hello', color: 'yellow', note: ''
          };
          const broken = { docId: 'doc_comprehension', text: '', start: 'x' };
          const result = Validation.sanitize({
            version: APP.dataVersion,
            prefs: { theme: 'neon', role: 'wizard', typography: { fontSize: 999 } },
            annotations: [valid, broken]
          });
          TestAssert.equal(result.incompatible, undefined, 'Current version is compatible');
          TestAssert.equal(result.data.prefs.theme, 'light', 'Theme repaired');
          TestAssert.equal(result.data.prefs.role, 'user', 'Role repaired');
          TestAssert.ok(result.data.prefs.typography.fontSize <= LIMITS.fontSize.max, 'Font size repaired');
          TestAssert.equal(result.data.annotations.length, 1, 'Malformed annotation was dropped');
          const future = Validation.sanitize({ version: APP.dataVersion + 1 });
          TestAssert.equal(future.incompatible, true, 'Newer data must not be overwritten');
          return 'Repair rules and the version guard both behaved correctly.';
        }
      },
      {
        group: 'Content',
        name: 'The library contains one hundred synthetic and six original texts',
        run: function () {
          TestAssert.equal(Content.synthetic.length, 100, 'Synthetic record count');
          TestAssert.equal(Content.curated.length, 6, 'Curated reading count');
          const seen = {};
          Content.allDocuments().forEach(function (doc) {
            TestAssert.ok(doc.id && doc.title && doc.category, 'Document metadata is complete');
            TestAssert.ok(!seen[doc.id], 'Duplicate document id: ' + doc.id);
            seen[doc.id] = true;
            TestAssert.ok(Number(doc.minutes) >= 1, 'Reading time is at least one minute');
          });
          return 'One hundred and six sample records plus any custom documents are unique.';
        }
      },
      {
        group: 'Content',
        name: 'Structured documents have headings, paragraphs, alt text and table captions',
        run: function () {
          const docs = Content.curated.concat(Content.synthetic);
          docs.forEach(function (doc) {
            const types = doc.blocks.map(function (block) { return block.type; });
            TestAssert.ok(types.indexOf('h2') !== -1, 'Missing h2 in ' + doc.id);
            TestAssert.ok(types.indexOf('p') !== -1, 'Missing paragraph in ' + doc.id);
            doc.blocks.forEach(function (block) {
              if (block.type === 'img') {
                TestAssert.ok(typeof block.alt === 'string' && block.alt.length > 20,
                  'Image alt text is too short in ' + doc.id);
              }
              if (block.type === 'table') {
                TestAssert.ok(Array.isArray(block.headers) && block.headers.length > 0, 'Table headers in ' + doc.id);
                TestAssert.ok(typeof block.caption === 'string' && block.caption.length > 3, 'Table caption in ' + doc.id);
                (block.rows || []).forEach(function (row) {
                  TestAssert.equal(row.length, block.headers.length, 'Table row width in ' + doc.id);
                });
              }
              if (block.type === 'list') {
                TestAssert.ok(Array.isArray(block.items) && block.items.length > 0, 'Empty list in ' + doc.id);
              }
              if (block.type === 'p' || block.type === 'quote') {
                TestAssert.ok(Utils.normalizeSpace(block.text).length > 0, 'Empty text block in ' + doc.id);
              }
            });
          });
          return 'All ' + docs.length + ' source documents passed the structure checks.';
        }
      },
      {
        group: 'Content',
        name: 'Glossary has at least fifty unique terms with definitions',
        run: function () {
          const entries = Content.allGlossary();
          TestAssert.ok(entries.length >= 50, 'Glossary should hold at least 50 entries');
          const seen = {};
          entries.forEach(function (entry) {
            const key = entry.term.toLowerCase();
            TestAssert.ok(!seen[key], 'Duplicate glossary term: ' + entry.term);
            seen[key] = true;
            TestAssert.ok(entry.definition.length >= 10, 'Definition is too short: ' + entry.term);
            TestAssert.ok(entry.category.length > 0, 'Category is missing: ' + entry.term);
          });
          return entries.length + ' glossary entries are unique and defined.';
        }
      },
      {
        group: 'Content',
        name: 'Every knowledge-check question has four valid options',
        run: function () {
          let total = 0;
          Content.curated.concat(Content.synthetic).forEach(function (doc) {
            const questions = Content.questions(doc.id);
            TestAssert.ok(questions.length >= 3, 'Too few questions in ' + doc.id);
            const seen = {};
            questions.forEach(function (question) {
              total += 1;
              TestAssert.ok(!seen[question.id], 'Duplicate question id in ' + doc.id);
              seen[question.id] = true;
              TestAssert.equal(question.options.length, 4, 'Option count in ' + question.id);
              TestAssert.ok(Number.isInteger(question.answer) && question.answer >= 0 && question.answer < 4,
                'Invalid answer index in ' + question.id);
              TestAssert.ok(Utils.normalizeSpace(question.q).length > 10, 'Question text too short: ' + question.id);
            });
          });
          return total + ' questions passed the option and answer checks.';
        }
      },
      {
        group: 'Preferences',
        name: 'All three presets apply their documented typography',
        run: function () {
          State.data.presetOverrides = {};
          ['standard', 'dyslexia', 'lowvision'].forEach(function (name) {
            Preferences.selectPreset(name, { silent: true });
            const applied = State.data.prefs.typography;
            const base = PRESETS[name].typography;
            Object.keys(base).forEach(function (key) {
              TestAssert.equal(applied[key], base[key], name + ' preset: ' + key);
            });
            TestAssert.equal(Preferences.isModified(), false, name + ' should start unmodified');
            TestAssert.equal($('#readerScroll').getAttribute('data-font'), base.fontFamily,
              name + ' font family reached the reader');
          });
          return 'Standard, dyslexia-friendly and low-vision presets all match their base values.';
        }
      },
      {
        group: 'Preferences',
        name: 'Custom changes clamp, mark the preset modified and can be restored',
        run: function () {
          State.data.presetOverrides = {};
          Preferences.selectPreset('standard', { silent: true });
          Preferences.set('fontSize', 999, { announce: false });
          TestAssert.equal(State.data.prefs.typography.fontSize, LIMITS.fontSize.max, 'Live font size clamped');
          TestAssert.equal(Preferences.isModified(), true, 'Change should mark the preset as modified');
          State.data.presetOverrides.standard = Utils.deepClone(State.data.prefs.typography);
          TestAssert.equal(Preferences.baseFor('standard').fontSize, LIMITS.fontSize.max,
            'Saved override should become the preset base');
          delete State.data.presetOverrides.standard;
          State.data.prefs.typography = Object.assign({}, PRESETS.standard.typography);
          TestAssert.equal(Preferences.baseFor('standard').fontSize, PRESETS.standard.typography.fontSize,
            'Removing the override restores the factory value');
          TestAssert.equal(Preferences.isModified(), false, 'Factory values are unmodified');
          return 'Clamping, modified state, overrides and restoration all behaved correctly.';
        }
      },
      {
        group: 'Progress',
        name: 'Opening a document updates last-opened, history and reading percent',
        run: function () {
          State.data.history = [];
          State.data.progress = {};
          State.data.lastDocId = null;
          Progress.touch('syn_001');
          TestAssert.ok(State.data.progress.syn_001, 'Progress record created');
          TestAssert.ok(State.data.progress.syn_001.lastOpened, 'Last-opened timestamp saved');
          TestAssert.equal(State.data.history[0].docId, 'syn_001', 'History starts with the opened document');
          TestAssert.equal(State.data.lastDocId, 'syn_001', 'Last document remembered');
          State.data.progress.syn_001.percent = 42;
          TestAssert.equal(Reading.percent('syn_001'), 42, 'Reading percent is exposed');
          for (let i = 0; i < APP.maxHistory + 8; i += 1) {
            State.data.history.push({
              docId: 'syn_' + String((i % 100) + 1).padStart(3, '0'),
              at: new Date().toISOString()
            });
          }
          Progress.touch('syn_100');
          TestAssert.equal(State.data.history.length, APP.maxHistory, 'History is capped');
          TestAssert.equal(State.data.history[0].docId, 'syn_100', 'Newest history entry is first');
          TestAssert.equal(State.data.history.filter(function (entry) {
            return entry.docId === 'syn_100';
          }).length, 1, 'A document appears only once in history');
          return 'History cap, timestamps and the saved percentage were verified.';
        }
      },
      {
        group: 'Annotations',
        name: 'A highlight stores exact offsets and overlapping highlights are refused',
        run: function () {
          State.data.annotations = [];
          const doc = Content.document('doc_comprehension');
          TestAssert.ok(doc, 'Sample document is available');
          const index = doc.blocks.findIndex(function (block) { return block.type === 'p'; });
          TestAssert.ok(index >= 0, 'The document has a paragraph');
          const source = doc.blocks[index].text;
          const quote = source.split(' ').slice(0, 5).join(' ');
          const start = source.indexOf(quote);
          TestAssert.ok(start >= 0, 'The sample quote exists in the paragraph');
          const selection = {
            docId: doc.id,
            blockId: 'b' + index,
            start: start,
            end: start + quote.length,
            text: quote
          };
          const created = Annotations.create(selection, 'green', 'A test note', { silent: true });
          TestAssert.equal(created, true, 'Highlight should be created');
          TestAssert.equal(State.data.annotations.length, 1, 'One annotation saved');
          const saved = State.data.annotations[0];
          TestAssert.equal(saved.text, source.slice(start, start + quote.length), 'Stored text matches the offsets');
          TestAssert.equal(saved.color, 'green', 'Colour saved');
          TestAssert.equal(saved.note, 'A test note', 'Note saved');
          const duplicate = Annotations.create(selection, 'yellow', '', { silent: true });
          TestAssert.equal(duplicate, false, 'Overlapping highlight rejected');
          TestAssert.equal(State.data.annotations.length, 1, 'No duplicate annotation added');
          return 'Offsets, note text and the overlap guard all worked.';
        }
      },
      {
        group: 'Quiz',
        name: 'Scoring counts only answers that match the answer key',
        run: function () {
          const questions = [
            { id: 'q1', answer: 1 },
            { id: 'q2', answer: 2 },
            { id: 'q3', answer: 0 }
          ];
          const answers = [
            { id: 'q1', selected: 1 },
            { id: 'q2', selected: 3 },
            { id: 'q3', selected: 0 }
          ];
          TestAssert.equal(Quiz.score(questions, answers), 2, 'Two of three correct');
          TestAssert.equal(Quiz.score(questions, []), 0, 'No answers means zero');
          TestAssert.equal(Quiz.score(questions, answers.slice(0, 1)), 1, 'Partial answers are counted');
          return 'Correct, wrong and missing answers were scored as expected.';
        }
      },
      {
        group: 'Export',
        name: 'Export builders include saved notes, highlights and progress',
        run: function () {
          const doc = Content.document('doc_dyslexia');
          TestAssert.ok(doc, 'Export sample document is available');
          const index = doc.blocks.findIndex(function (block) { return block.type === 'p'; });
          const text = doc.blocks[index].text.slice(0, 30);
          State.data.annotations = [{
            id: 'ann_export', docId: doc.id, blockId: 'b' + index,
            start: 0, end: text.length, text: text, color: 'yellow',
            note: 'Export note', createdAt: new Date().toISOString(), updatedAt: null
          }];
          State.data.progress = {};
          State.data.progress[doc.id] = {
            percent: 50, seconds: 600, lastOpened: new Date().toISOString(), sections: {}
          };
          const notes = Export.buildNotes();
          TestAssert.includes(notes, 'Export note', 'Written note exported');
          TestAssert.includes(notes, doc.title, 'Document title exported');
          const highlights = Export.buildHighlights();
          TestAssert.includes(highlights, text, 'Highlight text exported');
          TestAssert.includes(highlights, '[yellow]', 'Highlight colour exported');
          const progress = JSON.parse(Export.buildProgressJson());
          TestAssert.equal(progress.progress[doc.id].percent, 50, 'Progress percentage exported');
          const backup = JSON.parse(Export.buildBackup());
          TestAssert.equal(backup.dataVersion, APP.dataVersion, 'Backup records the data version');
          TestAssert.equal(backup.data.annotations.length, 1, 'Backup includes annotations');
          return 'Notes, highlights, progress and backup payloads were inspected.';
        }
      },
      {
        group: 'Storage',
        name: 'A JSON round-trip preserves preferences, annotations and progress',
        run: function () {
          State.data.prefs.theme = 'dim';
          State.data.prefs.role = 'user';
          State.data.prefs.typography.fontSize = 22;
          State.data.bookmarks = ['doc_memory'];
          State.data.annotations = [{
            id: 'ann_round', docId: 'doc_memory', blockId: 'b0',
            start: 0, end: 6, text: 'Memory', color: 'blue', note: 'Round trip',
            createdAt: new Date().toISOString(), updatedAt: null
          }];
          State.data.progress = {
            doc_memory: {
              percent: 33, seconds: 120, lastOpened: new Date().toISOString(),
              sections: { b1: true }
            }
          };
          const parsed = Utils.safeJsonParse(JSON.stringify(State.data));
          TestAssert.equal(parsed.ok, true, 'Saved data must serialise');
          const result = Validation.sanitize(parsed.value);
          TestAssert.equal(result.incompatible, undefined, 'Round-trip stays compatible');
          TestAssert.equal(result.data.prefs.theme, 'dim', 'Theme survives');
          TestAssert.equal(result.data.prefs.role, 'user', 'Role survives');
          TestAssert.equal(result.data.prefs.typography.fontSize, 22, 'Font size survives');
          TestAssert.equal(result.data.annotations.length, 1, 'Annotation survives');
          TestAssert.equal(result.data.annotations[0].note, 'Round trip', 'Note text survives');
          TestAssert.equal(result.data.bookmarks[0], 'doc_memory', 'Bookmark survives');
          TestAssert.equal(result.data.progress.doc_memory.percent, 33, 'Progress survives');
          TestAssert.equal(result.data.progress.doc_memory.sections.b1, true, 'Section flags survive');
          return 'Preferences, bookmarks, annotations and progress all survived serialisation.';
        }
      },
      {
        group: 'Content',
        name: 'Curated articles carry a local cover image with descriptive alt text',
        run: function () {
          Content.curated.forEach(function (doc) {
            TestAssert.ok(typeof doc.cover === 'string' && doc.cover.indexOf('images/') === 0,
              'Cover path missing in ' + doc.id);
            TestAssert.ok(typeof doc.coverAlt === 'string' && doc.coverAlt.length > 20,
              'Cover alt text too short in ' + doc.id);
          });
          return 'All ' + Content.curated.length + ' curated articles carry a cover image and alt text.';
        }
      },
      {
        group: 'Auth',
        name: 'The capability matrix separates users from admins',
        run: function () {
          State.data.users = seedUsers();
          const normal = State.data.users.find(function (user) { return user.role === 'user'; });
          const admin = State.data.users.find(function (user) { return user.role === 'admin'; });
          State.data.session = { userId: normal.id, since: new Date().toISOString() };
          State.data.prefs.role = normal.role;
          TestAssert.equal(Auth.can('read'), true, 'Users can read');
          TestAssert.equal(Auth.can('manageUsers'), false, 'Users cannot manage users');
          TestAssert.equal(Auth.can('manageContent'), false, 'Users cannot manage content');
          State.data.session = { userId: admin.id, since: new Date().toISOString() };
          State.data.prefs.role = admin.role;
          TestAssert.equal(Auth.can('manageUsers'), true, 'Admins can manage users');
          TestAssert.equal(Auth.can('reviewAccessibility'), true, 'Admins also review accessibility');
          TestAssert.equal(Auth.role(), 'admin', 'The session role is the authority');
          return 'User and admin capabilities matched the matrix.';
        }
      },
      {
        group: 'Auth',
        name: 'Passwords are checked and a session survives validation',
        run: function () {
          State.data.users = seedUsers();
          State.data.session = null;
          TestAssert.equal(Auth.signIn('user', 'wrong').ok, false, 'Wrong password refused');
          TestAssert.equal(State.data.session, null, 'No session after a wrong password');
          TestAssert.equal(Auth.signIn('user', 'user123').ok, true, 'Seeded user can sign in');
          TestAssert.equal(Auth.role(), 'user', 'User role comes from the session');
          TestAssert.equal(Auth.signIn('admin', 'admin123').ok, true, 'Seeded admin can sign in');
          TestAssert.equal(Auth.role(), 'admin', 'Admin role comes from the session');

          const kept = Validation.sanitize(JSON.parse(JSON.stringify(State.data)));
          TestAssert.equal(kept.data.session.userId, 'user-admin', 'Session user kept');
          TestAssert.equal(kept.data.users.length, 2, 'Both seeded accounts kept');
          TestAssert.equal(kept.data.users[0].password, 'admin123', 'Password survives validation');

          State.data.users.forEach(function (user) { user.active = false; });
          State.data.session = { userId: 'user-reader', since: new Date().toISOString() };
          const inactive = Validation.sanitize(JSON.parse(JSON.stringify(State.data)));
          TestAssert.equal(inactive.data.session, null, 'A session for an inactive account is cleared');
          TestAssert.ok(inactive.data.users.some(function (user) {
            return user.role === 'admin' && user.active;
          }), 'An active recovery admin is available');
          return 'Passwords, session persistence, inactive clearing and admin recovery were verified.';
        }
      },
      {
        group: 'Auth',
        name: 'Route visibility follows the signed-in role',
        run: function () {
          State.data.users = seedUsers();
          const normal = State.data.users.find(function (user) { return user.role === 'user'; });
          State.data.session = { userId: normal.id, since: new Date().toISOString() };
          State.data.prefs.role = normal.role;
          TestAssert.equal(Auth.role(), 'user', 'Signed in as a user');
          TestAssert.equal(Nav.canView('admin'), false, 'Admin overview hidden');
          TestAssert.equal(Nav.canView('users'), false, 'User management hidden');
          TestAssert.equal(Nav.canView('studio'), false, 'Content studio hidden');
          TestAssert.equal(Nav.canView('accessibility'), false, 'Accessibility review hidden');
          TestAssert.equal(Nav.canView('library'), true, 'Library still available');
          State.data.session = { userId: 'user-admin', since: new Date().toISOString() };
          TestAssert.equal(Nav.canView('admin'), true, 'The admin sees the overview');
          return 'The navigation guard hid every admin view from a normal user.';
        }
      },
      {
        group: 'Auth',
        name: 'Admins can add an account with a password and duplicates are refused',
        run: function () {
          State.data.users = seedUsers();
          const admin = State.data.users[0];
          State.data.session = { userId: admin.id, since: new Date().toISOString() };
          State.data.prefs.role = admin.role;
          State.data.auditLog = [];
          $('#newUserName').value = 'Test Reader';
          $('#newUserUsername').value = 'test.reader';
          $('#newUserPassword').value = 'reader123';
          $('#newUserRole').value = 'user';
          Admin.addUser();
          const created = Auth.users().find(function (user) { return user.username === 'test.reader'; });
          TestAssert.ok(created, 'Account created');
          TestAssert.equal(created.role, 'user', 'Role saved');
          TestAssert.equal(created.password, 'reader123', 'Password saved');
          TestAssert.equal(State.data.auditLog[0].action, 'Added account', 'Creation audited');

          $('#newUserName').value = 'Test Reader Two';
          $('#newUserUsername').value = 'test.reader';
          $('#newUserPassword').value = 'another1';
          Admin.addUser();
          TestAssert.equal(Auth.users().filter(function (user) {
            return user.username === 'test.reader';
          }).length, 1, 'Duplicate username refused');

          const reset = Auth.setPassword(created.id, 'newpass1');
          TestAssert.equal(reset.ok, true, 'Password reset accepted');
          TestAssert.equal(Auth.find(created.id).password, 'newpass1', 'Password changed');
          TestAssert.equal(Auth.setPassword(created.id, 'abc').ok, false, 'Short password refused');
          return 'Creation, password storage, duplicate refusal, reset and auditing were checked.';
        }
      },
      {
        group: 'Auth',
        name: 'Deactivated accounts cannot sign in and self-management is guarded',
        run: function () {
          State.data.users = seedUsers();
          State.data.session = { userId: 'user-admin', since: new Date().toISOString() };
          State.data.prefs.role = 'admin';
          State.data.auditLog = [];

          Admin.toggleActive('user-reader');
          TestAssert.equal(Auth.find('user-reader').active, false, 'Account deactivated');
          State.data.session = null;
          TestAssert.equal(Auth.signIn('user', 'user123').ok, false, 'Inactive account refused at sign-in');
          TestAssert.equal(State.data.session, null, 'No session was created');

          State.data.session = { userId: 'user-admin', since: new Date().toISOString() };
          Admin.toggleActive('user-admin');
          TestAssert.equal(Auth.find('user-admin').active, true, 'Self deactivation refused');
          Admin.changeRole('user-admin', 'user');
          TestAssert.equal(Auth.find('user-admin').role, 'admin', 'Self role change refused');
          return 'Inactive sign-in and the self-management guards were enforced.';
        }
      },
      {
        group: 'Auth',
        name: 'Account deletion is confirmed, audited and cannot remove the last admin',
        run: function () {
          State.data.users = seedUsers();
          State.data.session = { userId: 'user-admin', since: new Date().toISOString() };
          State.data.prefs.role = 'admin';
          State.data.auditLog = [];

          State.pendingConfirm = null;
          Admin.confirmDelete('user-admin');
          TestAssert.equal(State.pendingConfirm, null, 'Deleting yourself was refused');
          TestAssert.equal(Auth.users().length, 2, 'No account removed by the refusal');

          // With a single active admin and no session, deleting that admin is blocked.
          State.data.users = [seedUsers()[0]];
          State.data.session = null;
          State.pendingConfirm = null;
          Admin.confirmDelete('user-admin');
          TestAssert.equal(State.pendingConfirm, null, 'The last active admin cannot be deleted');

          State.data.users = seedUsers();
          State.data.session = { userId: 'user-admin', since: new Date().toISOString() };
          const target = Auth.users().find(function (user) { return user.id === 'user-reader'; });
          Admin.confirmDelete(target.id);
          TestAssert.ok(State.pendingConfirm, 'A confirmation was opened');
          UI.runConfirm();
          TestAssert.ok(!Auth.find(target.id), 'Account deleted after confirmation');
          TestAssert.equal(State.data.auditLog[0].action, 'Deleted account', 'Deletion audited');
          return 'Delete confirmation, last-admin protection and self-deletion refusal were verified.';
        }
      }
    ],

    run() {
      if (this.running) return;
      this.running = true;
      const button = $('#runTestsBtn');
      if (button) button.disabled = true;
      const list = $('#testList');
      if (list) {
        list.innerHTML = '<li class="test-placeholder">Running the suite against a temporary snapshot…</li>';
      }
      ['testPassed', 'testFailed', 'testTotal'].forEach(function (id) {
        const element = document.getElementById(id);
        if (element) element.textContent = '—';
      });
      const self = this;
      window.setTimeout(function () {
        try {
          self.execute();
        } catch (error) {
          self.fail(error);
        }
      }, 60);
    },

    execute() {
      const originalData = State.data;
      const baseline = Utils.deepClone(State.data);
      const started = (window.performance && window.performance.now)
        ? window.performance.now() : Date.now();
      const results = [];
      const previousTestMode = Storage.testMode;

      Storage.testMode = true;
      State.testRunning = true;

      try {
        this.cases.forEach(function (test) {
          // Every test starts from the same snapshot so one failure cannot
          // leak into the next, and the real data is never touched.
          State.data = Utils.deepClone(baseline);
          Storage.data = State.data;
          try {
            const detail = test.run();
            results.push({
              group: test.group,
              name: test.name,
              passed: true,
              detail: detail || 'Passed.'
            });
          } catch (error) {
            results.push({
              group: test.group,
              name: test.name,
              passed: false,
              detail: error && error.message ? error.message : String(error)
            });
          }
        });
      } finally {
        State.data = originalData;
        Storage.data = originalData;
        Storage.testMode = previousTestMode;
        State.testRunning = false;
        this.running = false;
        try {
          Preferences.applyInterface();
          Preferences.apply();
        } catch (error) {
          console.error('Could not redraw after tests', error);
        }
        UI.syncStorageMeter();
      }

      const finished = (window.performance && window.performance.now)
        ? window.performance.now() : Date.now();
      this.lastResults = results;
      this.lastDuration = Math.max(1, Math.round(finished - started));
      this.render(results, this.lastDuration);
    },

    render(results, durationMs) {
      const passed = results.filter(function (result) { return result.passed; }).length;
      const failed = results.length - passed;
      const set = function (id, value) {
        const element = document.getElementById(id);
        if (element) element.textContent = String(value);
      };
      set('testPassed', passed);
      set('testFailed', failed);
      set('testTotal', results.length);

      const list = $('#testList');
      if (list) {
        list.innerHTML = results.map(function (result) {
          return '<li>' +
            '<span class="test-status test-status--' + (result.passed ? 'pass' : 'fail') + '">' +
              (result.passed ? 'Pass' : 'Fail') + '</span>' +
            '<div>' +
              '<span class="test-name">' + Utils.esc(result.group) + ' · ' + Utils.esc(result.name) + '</span>' +
              '<span class="test-detail">' + Utils.esc(result.detail) + '</span>' +
            '</div>' +
          '</li>';
        }).join('');
      }

      const button = $('#runTestsBtn');
      if (button) button.disabled = false;

      UI.announce('Automated tests finished: ' + passed + ' passed, ' + failed +
        ' failed, out of ' + results.length + '.');

      if (failed > 0) {
        UI.toast(failed + ' of ' + results.length + ' automated tests failed. The list explains why.',
          { type: 'error', duration: 9000 });
      } else {
        UI.toast('All ' + results.length + ' automated tests passed in ' + durationMs + ' ms.',
          { type: 'success' });
      }
    },

    showLast() {
      if (this.lastResults.length) return;
      const list = $('#testList');
      if (list) {
        list.innerHTML = '<li class="test-placeholder">No tests have run yet. Select “Run all tests” to execute the suite.</li>';
      }
    },

    fail(error) {
      this.running = false;
      State.testRunning = false;
      Storage.testMode = false;
      const button = $('#runTestsBtn');
      if (button) button.disabled = false;
      const list = $('#testList');
      if (list) {
        list.innerHTML = '<li class="test-placeholder">The suite could not start: ' +
          Utils.esc(error && error.message ? error.message : 'unknown error') + '</li>';
      }
      UI.toast('The automated test suite could not start.', { type: 'error' });
    }
  };

  Views.tests = function () { Tests.showLast(); };

  /* ======================================================================
     22. APP BOOTSTRAP
     ====================================================================== */
  const App = {
    initialized: false,

    init() {
      if (this.initialized) return;
      this.initialized = true;

      State.data = Storage.load();
      Storage.data = State.data;

      Preferences.applyInterface();
      Preferences.apply();

      Auth.init();
      Nav.init();
      Reading.init();
      Library.init();
      Annotations.init();
      Glossary.init();
      Progress.init();
      Charts.init();
      Quiz.init();
      Speech.init();
      Export.init();
      Settings.init();
      Reviewer.init();
      Studio.init();
      Admin.init();
      Tests.init();

      this.bindGlobal();
      this.bindStorageEvents();

      let view = window.location.hash.indexOf('#/') === 0
        ? window.location.hash.slice(2).split('?')[0]
        : 'dashboard';
      if (!NAV_MAP[view]) view = 'dashboard';

      // After a reload the reader needs an open document. Restore the last one
      // from storage so a bookmarked #/reader URL still works.
      if (view === 'reader' && !State.currentDocId &&
        State.data.lastDocId && Content.document(State.data.lastDocId)) {
        State.currentDocId = State.data.lastDocId;
      }
      if (view === 'reader' && !State.currentDocId) view = 'library';

      if (window.location.hash !== '#/' + view) {
        try {
          window.history.replaceState(null, '', '#/' + view);
        } catch (error) {
          window.location.hash = '#/' + view;
        }
      }

      Nav.show(view, { fromHash: false });
      if (State.view !== view && window.location.hash !== '#/' + State.view) {
        try {
          window.history.replaceState(null, '', '#/' + State.view);
        } catch (error) { /* the route still works without history API */ }
      }

      UI.syncStorageMeter();

      if (Storage.loadNotice) {
        UI.showStorageBanner(Storage.loadNotice);
      } else if (Storage.repairedMessages.length) {
        UI.toast(Storage.repairedMessages[0], { type: 'info', duration: 9000 });
      }
      if (!Storage.available) {
        UI.showStorageBanner('Local storage is unavailable. Changes will not survive a reload.');
      }
    },

    bindStorageEvents() {
      Storage.onSave = function () {
        UI.syncStorageMeter();
      };
      Storage.onError = function () {
        UI.showStorageBanner('The browser could not save your latest change. Storage may be full or blocked.');
        UI.toast('Your latest change could not be saved to this browser.', { type: 'error' });
      };
    },

    bindGlobal() {
      const confirmAction = $('#confirmAction');
      if (confirmAction) {
        confirmAction.addEventListener('click', function () { UI.runConfirm(); });
      }
      const confirmForm = $('#confirmDialog form');
      if (confirmForm) {
        confirmForm.addEventListener('submit', function (event) {
          event.preventDefault();
          UI.runConfirm();
        });
      }

      $$('[data-close-dialog]').forEach(function (button) {
        button.addEventListener('click', function () {
          UI.closeDialog(button.dataset.closeDialog);
        });
      });

      document.addEventListener('keydown', function (event) {
        App.handleShortcut(event);
      });
    },

    handleShortcut(event) {
      const target = event.target;
      const typing = target && target.nodeType === 1 &&
        target.closest('input, textarea, select, [contenteditable="true"]');

      if (event.key === 'Escape') {
        if (document.body.classList.contains('focus-mode')) {
          Reading.toggleFocus(false);
          return;
        }
        const bar = $('#selectionBar');
        if (bar && !bar.hidden) {
          bar.hidden = true;
          State.selection = null;
          return;
        }
        const popover = $('#glossaryPopover');
        if (popover && !popover.hidden) Glossary.close();
        return;
      }

      if (typing) return;

      if (event.key === '?' && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        UI.openDialog('helpDialog');
        return;
      }

      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const key = String(event.key || '').toLowerCase();

      if (/^[1-9]$/.test(key)) {
        const links = $$('#primaryNav .nav-item');
        const link = links[Number(key) - 1];
        if (link) {
          event.preventDefault();
          Nav.go(link.dataset.nav);
        }
        return;
      }

      if (key === 'l') {
        event.preventDefault();
        Nav.go('library');
        return;
      }

      if (key === 'f') {
        event.preventDefault();
        if (State.view !== 'reader') {
          UI.toast('Focus mode is available inside the reader.', { type: 'info' });
          return;
        }
        Reading.toggleFocus();
        return;
      }

      if (key === 'a') {
        event.preventDefault();
        if (State.view !== 'reader' || !State.selection) {
          UI.toast('Select some text in the reader first, then press Alt+A.', { type: 'info' });
          return;
        }
        Annotations.openNoteDialog(State.selection);
        return;
      }

      if (key === 'r') {
        event.preventDefault();
        if (State.view !== 'reader') {
          UI.toast('Open a document to use read aloud.', { type: 'info' });
          return;
        }
        if (!State.speech.supported) {
          UI.toast('Speech synthesis is not available in this browser.', { type: 'error' });
          return;
        }
        if (State.speech.speaking && !State.speech.paused) Speech.pause();
        else if (State.speech.paused) Speech.resume();
        else Speech.play();
      }
    },

    /** Replace the live data set after a restore or a full reset. */
    applyData(data, options) {
      if (!data) return;
      const settings = options || {};
      State.data = data;
      Storage.data = data;
      if (!settings.skipSave) Storage.save();

      State.currentDocId = null;
      State.selection = null;
      State.editingAnnotationId = null;
      State.quiz = null;
      this.resetTransientPanels();

      Library.filters = { query: '', category: 'all', status: 'all', sort: 'recent' };
      if ($('#librarySearch')) $('#librarySearch').value = '';
      if ($('#libraryCategory')) $('#libraryCategory').value = 'all';
      if ($('#libraryStatus')) $('#libraryStatus').value = 'all';
      if ($('#librarySort')) $('#librarySort').value = 'recent';

      Preferences.applyInterface();
      Preferences.apply();
      Nav.build();
      Nav.chrome();

      const target = State.view !== 'reader' && Nav.canView(State.view) ? State.view : 'dashboard';
      if (window.location.hash !== '#/' + target) {
        try {
          window.history.replaceState(null, '', '#/' + target);
        } catch (error) {
          window.location.hash = '#/' + target;
        }
      }
      Nav.show(target, { fromHash: false });
      if (State.view !== target && window.location.hash !== '#/' + State.view) {
        try {
          window.history.replaceState(null, '', '#/' + State.view);
        } catch (error) { /* ignore */ }
      }
      UI.syncStorageMeter();
      UI.announce('Application data updated');
    },

    resetTransientPanels() {
      Speech.stopKeepAlive();
      if (State.speech.supported) {
        try { window.speechSynthesis.cancel(); } catch (error) { /* ignore */ }
      }
      State.speech.speaking = false;
      State.speech.paused = false;
      State.speech.chunks = [];
      State.speech.index = 0;
      State.speech.utterance = null;

      const speechStatus = $('#speechStatus');
      if (speechStatus) speechStatus.textContent = 'Ready';
      const speechProgress = $('#speechProgress');
      if (speechProgress) speechProgress.textContent = '';
      const speechPanel = $('#speechPanel');
      if (speechPanel) speechPanel.hidden = true;
      const speechBtn = $('#speechBtn');
      if (speechBtn) speechBtn.setAttribute('aria-expanded', 'false');

      const bar = $('#selectionBar');
      if (bar) bar.hidden = true;
      const popover = $('#glossaryPopover');
      if (popover) popover.hidden = true;

      document.body.classList.remove('focus-mode');
      const focusBtn = $('#focusBtn');
      if (focusBtn) {
        focusBtn.setAttribute('aria-pressed', 'false');
        focusBtn.setAttribute('aria-label', 'Enter focus mode');
        focusBtn.title = 'Focus mode (Alt+F)';
      }

      ['noteDialog', 'confirmDialog', 'helpDialog', 'docDetailsDialog'].forEach(function (id) {
        UI.closeDialog(id);
      });

      const quizPanel = $('#quizQuestionPanel');
      if (quizPanel) quizPanel.hidden = true;
      const quizResults = $('#quizResultsPanel');
      if (quizResults) quizResults.hidden = true;
      const quizEmpty = $('#quizEmpty');
      if (quizEmpty) quizEmpty.hidden = false;
    }
  };

  document.addEventListener('DOMContentLoaded', function () {
    App.init();
  });

  // Exposed for the viva and for the in-app test runner.
  window.ReadEase = window.ReadEase || {};
  window.ReadEase.Utils = Utils;
  window.ReadEase.Validation = Validation;
  window.ReadEase.Storage = Storage;
  window.ReadEase.State = State;
  window.ReadEase.APP = APP;
  window.ReadEase.PRESETS = PRESETS;
  window.ReadEase.Content = Content;
  window.ReadEase.Preferences = Preferences;
  window.ReadEase.Auth = Auth;
  window.ReadEase.Nav = Nav;
  window.ReadEase.Reading = Reading;
  window.ReadEase.Library = Library;
  window.ReadEase.Annotations = Annotations;
  window.ReadEase.Glossary = Glossary;
  window.ReadEase.Progress = Progress;
  window.ReadEase.Charts = Charts;
  window.ReadEase.Quiz = Quiz;
  window.ReadEase.Speech = Speech;
  window.ReadEase.Export = Export;
  window.ReadEase.Settings = Settings;
  window.ReadEase.Reviewer = Reviewer;
  window.ReadEase.Studio = Studio;
  window.ReadEase.Admin = Admin;
  window.ReadEase.Tests = Tests;
  window.ReadEase.Views = Views;
  window.ReadEase.App = App;
})();