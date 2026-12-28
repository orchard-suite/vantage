/**
 * Whether a file draws a screen a person sees (VAN-3135), told by its name
 * alone: a component, a style sheet, a page template, or a native view.
 * Tests, stories, and fixtures draw nothing anyone sees. A file named
 * wrongly costs its builder one note, so the list stays short and plain.
 */
const DRAWS = /\.(?:tsx|jsx|vue|svelte|astro|css|scss|sass|less|html?|hbs|ejs|razor|cshtml|xaml|axaml)$|(?:View|Screen|Page)s?\.(?:swift|kt|dart)$/;
const UNSEEN = /(?:^|\/)(?:tests?|specs?|__tests__|__mocks__|fixtures|stories|node_modules|dist|e2e|coverage)\/|\.(?:test|spec|stories|story|fixture)\.[a-z]+$/i;

export const drawsScreen = (path: string): boolean => DRAWS.test(path) && !UNSEEN.test(path);
