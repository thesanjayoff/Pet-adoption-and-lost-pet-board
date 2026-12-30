import React from 'react';
import { ShieldAlert } from 'lucide-react';

export default function StandingWarning({ t }) {
  return (
    <aside className="warning-strip" role="note" aria-label={t.standingWarning.title}>
      <ShieldAlert size={20} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
      <div>
        <strong>{t.standingWarning.title}</strong>
        <span>{t.standingWarning.body}</span>
      </div>
    </aside>
  );
}
