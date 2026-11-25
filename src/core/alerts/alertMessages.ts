// SPDX-License-Identifier: GPL-3.0-or-later
import type { TamperEvent } from '../data/tamperLog';

/**
 * Guardian notification texts in the **channel's** language (Android: AlertMessages, built with a
 * configuration context for that locale). The browser's i18n API only returns the UI language, so
 * these texts live here instead of src/locales – taken from the Android `alert_*` strings and
 * reworded for the browser. Keep the three languages in sync.
 */
export const ALERT_LANGUAGES = ['en', 'de', 'fr'] as const;
export type AlertLanguage = (typeof ALERT_LANGUAGES)[number];

/** Plural forms by Intl.PluralRules category ("other" required). */
type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

interface Texts {
  eventTitle: string; // $1 = event
  eventsTitle: Plural; // $1 = count
  footer: string; // $1 = browser / system
  permission: string;
  permissionIncognito: string;
  permissionHost: string;
  stopped: Plural; // $1 = minutes
  turnedOff: Plural; // $1 = minutes
  sessionsWithout: string;
  clock: string;
  clockForward: Plural;
  clockBack: Plural;
  timezone: string; // $1 = from, $2 = to
  wrongCode: Plural;
  recovery: string;
  testTitle: string;
  testBody: string; // $1 = browser / system
}

const TEXTS: Record<AlertLanguage, Texts> = {
  en: {
    eventTitle: 'Lares: $1',
    eventsTitle: { one: 'Lares: $1 protection event', other: 'Lares: $1 protection events' },
    footer: 'Browser: $1',
    permission: 'A permission of Lares was removed',
    permissionIncognito: 'Lares is no longer allowed in private windows',
    permissionHost: 'Lares lost its access to websites (countdown, split view, picture-in-picture)',
    turnedOff: { one: 'Lares was turned off for $1 minute', other: 'Lares was turned off for $1 minutes' },
    stopped: {
      one: 'Lares was not running for $1 minute while the browser was in use',
      other: 'Lares was not running for $1 minutes while the browser was in use',
    },
    sessionsWithout: 'The browser was used without Lares running',
    clock: 'The clock was changed',
    clockForward: { one: 'The clock was set forward by $1 minute', other: 'The clock was set forward by $1 minutes' },
    clockBack: { one: 'The clock was set back by $1 minute', other: 'The clock was set back by $1 minutes' },
    timezone: 'The time zone was changed from $1 to $2',
    wrongCode: { one: 'The guardian code was entered wrong $1 time in a row', other: 'The guardian code was entered wrong $1 times in a row' },
    recovery: 'The recovery code was used',
    testTitle: 'Lares: test message',
    testBody: 'Notifications from Lares on “$1” work. You will be informed here about tampering.',
  },
  de: {
    eventTitle: 'Lares: $1',
    eventsTitle: { one: 'Lares: $1 Schutz-Ereignis', other: 'Lares: $1 Schutz-Ereignisse' },
    footer: 'Browser: $1',
    permission: 'Eine Berechtigung von Lares wurde entzogen',
    permissionIncognito: 'Lares ist in privaten Fenstern nicht mehr erlaubt',
    permissionHost: 'Lares hat den Zugriff auf Websites verloren (Countdown, geteilte Ansicht, Bild-im-Bild)',
    turnedOff: { one: 'Lares war $1 Minute ausgeschaltet', other: 'Lares war $1 Minuten ausgeschaltet' },
    stopped: {
      one: 'Lares lief $1 Minute nicht, während der Browser benutzt wurde',
      other: 'Lares lief $1 Minuten nicht, während der Browser benutzt wurde',
    },
    sessionsWithout: 'Der Browser wurde benutzt, ohne dass Lares lief',
    clock: 'Die Uhrzeit wurde verstellt',
    clockForward: { one: 'Die Uhr wurde $1 Minute vorgestellt', other: 'Die Uhr wurde $1 Minuten vorgestellt' },
    clockBack: { one: 'Die Uhr wurde $1 Minute zurückgestellt', other: 'Die Uhr wurde $1 Minuten zurückgestellt' },
    timezone: 'Die Zeitzone wurde von $1 auf $2 geändert',
    wrongCode: { one: 'Der Guardian-Code wurde $1-mal in Folge falsch eingegeben', other: 'Der Guardian-Code wurde $1-mal in Folge falsch eingegeben' },
    recovery: 'Der Wiederherstellungscode wurde benutzt',
    testTitle: 'Lares: Testnachricht',
    testBody: 'Benachrichtigungen von Lares auf „$1“ funktionieren. Hier wirst du über Manipulationen informiert.',
  },
  fr: {
    eventTitle: 'Lares : $1',
    eventsTitle: { one: 'Lares : $1 événement de protection', other: 'Lares : $1 événements de protection' },
    footer: 'Navigateur : $1',
    permission: 'Une autorisation de Lares a été retirée',
    permissionIncognito: 'Lares n’est plus autorisé dans les fenêtres privées',
    permissionHost: 'Lares a perdu l’accès aux sites (compte à rebours, vue partagée, image dans l’image)',
    turnedOff: { one: 'Lares a été désactivé pendant $1 minute', other: 'Lares a été désactivé pendant $1 minutes' },
    stopped: {
      one: 'Lares n’a pas fonctionné pendant $1 minute alors que le navigateur était utilisé',
      other: 'Lares n’a pas fonctionné pendant $1 minutes alors que le navigateur était utilisé',
    },
    sessionsWithout: 'Le navigateur a été utilisé sans que Lares fonctionne',
    clock: 'L’heure a été modifiée',
    clockForward: { one: 'L’horloge a été avancée de $1 minute', other: 'L’horloge a été avancée de $1 minutes' },
    clockBack: { one: 'L’horloge a été reculée de $1 minute', other: 'L’horloge a été reculée de $1 minutes' },
    timezone: 'Le fuseau horaire est passé de $1 à $2',
    wrongCode: { one: 'Le code du gardien a été saisi incorrectement $1 fois de suite', other: 'Le code du gardien a été saisi incorrectement $1 fois de suite' },
    recovery: 'Le code de récupération a été utilisé',
    testTitle: 'Lares : message de test',
    testBody: 'Les notifications de Lares sur « $1 » fonctionnent. Tu seras informé ici des tentatives de contournement.',
  },
};

function languageOf(tag: string): AlertLanguage {
  const base = tag.toLowerCase().split(/[-_]/)[0] as AlertLanguage;
  return ALERT_LANGUAGES.includes(base) ? base : 'en';
}

const fill = (text: string, ...args: (string | number)[]) => text.replace(/\$(\d)/g, (m, i: string) => String(args[Number(i) - 1] ?? m));

function plural(lang: AlertLanguage, forms: Plural, n: number): string {
  const category = new Intl.PluralRules(lang).select(n);
  return fill(forms[category] ?? forms.other, n);
}

/** `key=value;key=value` details of a tamper event. */
function details(event: TamperEvent): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (event.details ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out.set(part.slice(0, i), part.slice(i + 1));
  }
  return out;
}

function describe(lang: AlertLanguage, event: TamperEvent): string {
  const t = TEXTS[lang];
  const d = details(event);
  const num = (key: string) => {
    const v = d.get(key);
    return v !== undefined && /^-?\d+$/.test(v) ? Number(v) : null;
  };
  switch (event.type) {
    case 'PERMISSION_REVOKED':
      return d.get('permission') === 'INCOGNITO_ACCESS' ? t.permissionIncognito : d.get('permission') === 'HOST_ACCESS' ? t.permissionHost : t.permission;
    case 'PROTECTION_GAP': {
      const minutes = num('minutes');
      if (minutes === null) return t.sessionsWithout;
      return plural(lang, d.get('reason') === 'extension' ? t.turnedOff : t.stopped, minutes);
    }
    case 'CLOCK_CHANGED': {
      const minutes = num('minutes');
      if (minutes === null) return t.clock;
      return minutes >= 0 ? plural(lang, t.clockForward, minutes) : plural(lang, t.clockBack, -minutes);
    }
    case 'TIMEZONE_CHANGED':
      return fill(t.timezone, d.get('from') ?? '', d.get('to') ?? '');
    case 'REPEATED_WRONG_CODE':
      return plural(lang, t.wrongCode, num('failures') ?? 3);
    case 'RECOVERY_CODE_USED':
      return t.recovery;
  }
}

export interface AlertMessage {
  readonly title: string;
  readonly text: string;
}

export const AlertMessages = {
  /**
   * @param device what the guardian should recognize the browser by, e.g. "Firefox on Linux".
   * @param timeZone for the event times (default: the system's).
   */
  test(language: string, device: string): AlertMessage {
    const t = TEXTS[languageOf(language)];
    return { title: t.testTitle, text: fill(t.testBody, device) };
  },

  /** One message for [events] (oldest first): a single event as title, several as a list. */
  events(language: string, device: string, events: readonly TamperEvent[], timeZone?: string): AlertMessage {
    const lang = languageOf(language);
    const t = TEXTS[lang];
    const time = new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short', timeZone });
    const lines = events.map((e) => `${describe(lang, e)} (${time.format(new Date(e.timestampMillis))})`);
    const title = events.length === 1 ? fill(t.eventTitle, describe(lang, events[0]!)) : plural(lang, t.eventsTitle, events.length);
    const body = events.length === 1 ? lines : lines.map((l) => `• ${l}`);
    return { title, text: `${body.join('\n')}\n\n${fill(t.footer, device)}` };
  },
};
