/**
 * The editor bundle (editor.js): CodeMirror and the YAML editor, kept out
 * of the viewer so readers never load it. The viewer loads it when an
 * author opens Edit YAML; the app loads it for the New page and mounts the
 * page's client through it.
 */
import { createCodeEditor } from './code.ts';
import { mountNewPage } from './new-page.ts';
import './kit.ts';

window.VantageEditor = { create: createCodeEditor, mountNew: mountNewPage };
