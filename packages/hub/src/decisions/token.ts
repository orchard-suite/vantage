/** A citation token in prose: a qualified or local number, or a machine id. */
export const CITATION_TOKEN = /(?<![A-Za-z0-9-])(adr:[0-9A-Za-z]{26}|[A-Z][A-Z0-9]{1,11}-\d{4})(?![0-9A-Za-z])/g;
