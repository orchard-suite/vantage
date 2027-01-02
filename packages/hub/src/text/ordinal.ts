/** A place in a row, in digits: 1st, 2nd, 3rd, 11th, 31st, 1,002nd. */
export function ordinal(n: number): string {
  const tens = n % 100;
  const end = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n.toLocaleString('en-US')}${end}`;
}
