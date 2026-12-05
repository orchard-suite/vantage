/**
 * A person's deputy (VAN-2016), named in their Preferences
 * (settings-prefs.ts): someone who rules in their place, wherever they rule
 * a decision record, until a day they pick. Named through the API with the
 * session; an agent never names one.
 */

export interface MyDeputy {
  readonly deputy: string;
  readonly until: string;
}
