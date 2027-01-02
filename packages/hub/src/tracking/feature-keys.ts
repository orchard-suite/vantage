/** The features a `labels` column names, as the list its index holds (migration 0422): the label joins several with commas. */
export const featuresIn = (labels: string): string => `string_to_array(replace(${labels} ->> 'feature', ' ', ''), ',')`;
