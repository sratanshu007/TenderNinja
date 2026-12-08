import React from 'react';
import { Select } from '@/components/ui';
import { LANGUAGES } from '@/lib/languages';
import { useSession } from '@/lib/session';

/** Bhasha ka dropdown (11 bhashayein) */
export function LanguagePicker({ dark, label }: { dark?: boolean; label?: string }) {
  const { lang, setLang, t } = useSession();
  return (
    <Select
      dark={dark}
      label={label ?? t('langPick')}
      value={lang}
      onChange={(l) => setLang(l)}
      options={LANGUAGES.map((l) => ({ value: l.code, label: l.native, sub: l.code === 'en' ? l.sample : `${l.english} · ${l.sample}` }))}
    />
  );
}
