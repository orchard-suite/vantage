// upstream: t3code apps/web/src/components/chat/ComposerCodeBlockLanguagePicker.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/** The language of a code block in the message box, picked from a searchable list. */
import { useState } from 'react';
import { Button } from '../../ui/button.tsx';
import { Combobox, ComboboxEmpty, ComboboxItem, ComboboxList, ComboboxPopup, ComboboxSearchInput, ComboboxTrigger } from '../../ui/combobox.tsx';
import { CheckIcon, ChevronDownIcon, CodeIcon } from '../../ui/icons.tsx';
import { CODE_BLOCK_LANGUAGES, codeLanguageEntry, codeLanguageLabel, filterCodeLanguages, type CodeBlockLanguage } from '../code-languages.ts';

export function ComposerCodeBlockLanguagePicker(props: { readonly language: string; readonly disabled: boolean; readonly onChange: (language: string) => void }) {
  const [query, setQuery] = useState('');
  const current = codeLanguageEntry(props.language)?.id ?? props.language;
  const items: CodeBlockLanguage[] = CODE_BLOCK_LANGUAGES.some((entry) => entry.id === current) ? [...CODE_BLOCK_LANGUAGES] : [{ id: current, label: current }, ...CODE_BLOCK_LANGUAGES];
  const filteredItems = filterCodeLanguages(items, query);
  const selected = items.find((entry) => entry.id === current) ?? null;
  const label = codeLanguageLabel(props.language);

  return (
    <span className="-ml-1.5 flex min-w-0">
      <Combobox
        items={items}
        filteredItems={filteredItems}
        autoHighlight
        itemToStringLabel={(entry: CodeBlockLanguage) => entry.label}
        isItemEqualToValue={(a: CodeBlockLanguage, b: CodeBlockLanguage) => a.id === b.id}
        value={selected}
        onOpenChange={(open: boolean) => {
          if (!open) setQuery('');
        }}
        onValueChange={(entry: CodeBlockLanguage | null) => {
          if (entry && entry.id !== current) props.onChange(entry.id);
        }}
      >
        <ComboboxTrigger render={<Button type="button" variant="ghost-muted" size="xs" disabled={props.disabled} aria-label={`Code language: ${label}`} />}>
          <CodeIcon className="size-3.5" />
          <span className="max-w-40 truncate">{label}</span>
          <ChevronDownIcon className="opacity-60" />
        </ComboboxTrigger>
        <ComboboxPopup align="start" className="w-56">
          <ComboboxSearchInput aria-label="Search languages" placeholder="Search languages" value={query} onChange={(event) => setQuery(event.target.value)} />
          <ComboboxEmpty>No matching languages.</ComboboxEmpty>
          <ComboboxList>
            {(entry: CodeBlockLanguage) => (
              <ComboboxItem key={entry.id || 'plain'} value={entry}>
                <CodeIcon className="size-3.5" />
                <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                {entry.id === current ? <CheckIcon className="ml-auto" /> : null}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxPopup>
      </Combobox>
    </span>
  );
}
