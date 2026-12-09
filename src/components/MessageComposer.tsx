import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import type { Client, TemplateKind, Visit } from '../db';
import {
  DEFAULT_TEMPLATES,
  TEMPLATE_KINDS,
  TEMPLATE_LABELS,
  TEMPLATE_PLACEHOLDERS,
  copyMessageText,
  getTemplatesMap,
  renderTemplate,
  resetTemplate,
  saveTemplate,
  shareMessageText,
} from '../lib/messages';

interface Props {
  client?: Client;
  visit?: Visit;
  initialKind?: TemplateKind;
  onClose: () => void;
}

export function MessageComposer({ client, visit, initialKind, onClose }: Props) {
  const templates = useLiveQuery(() => getTemplatesMap(), []);
  const defaultKind: TemplateKind =
    initialKind ?? (visit ? (visit.status === 'cancelled' ? 'cancel' : 'confirm') : 'repeat');
  const [kind, setKind] = useState<TemplateKind>(defaultKind);
  const [text, setText] = useState('');
  const [editingTemplate, setEditingTemplate] = useState(false);
  const [templateDraft, setTemplateDraft] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  const availableKinds: readonly TemplateKind[] = visit ? TEMPLATE_KINDS : ['repeat'];

  // Пересчитываем текст при смене типа шаблона или загрузке шаблонов из БД
  useEffect(() => {
    const raw = templates?.[kind] ?? DEFAULT_TEMPLATES[kind];
    setText(renderTemplate(raw, { client, visit }));
    setTemplateDraft(raw);
  }, [kind, templates, client, visit]);

  const handleShare = async () => {
    setStatus(null);
    const res = await shareMessageText(text);
    if (res === 'shared') setStatus('Открыто меню «Поделиться»');
    else if (res === 'copied') setStatus('Меню «Поделиться» недоступно — текст скопирован');
    else if (res === 'failed') setStatus('Не удалось поделиться — выделите текст вручную');
  };

  const handleCopy = async () => {
    setStatus(null);
    const ok = await copyMessageText(text);
    setStatus(ok ? 'Текст скопирован в буфер обмена' : 'Не удалось скопировать — выделите текст вручную');
  };

  const handleSaveTemplate = async () => {
    await saveTemplate(kind, templateDraft);
    setEditingTemplate(false);
    setStatus('Шаблон сохранён');
  };

  const handleResetTemplate = async () => {
    await resetTemplate(kind);
    setTemplateDraft(DEFAULT_TEMPLATES[kind]);
    setEditingTemplate(false);
    setStatus('Шаблон сброшен по умолчанию');
  };

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="message-composer-title">
      <header className="sheet__header">
        <button type="button" className="link-btn" onClick={onClose}>
          Назад
        </button>
        <h2 id="message-composer-title">Сообщение клиенту</h2>
        <span />
      </header>

      <div className="sheet__body">
        {client && (
          <p className="hint">
            Получатель: <strong>{client.name}</strong>
            {client.phone ? ` (${client.phone})` : ''}
          </p>
        )}

        {availableKinds.length > 1 && (
          <div className="pill-row" role="tablist" aria-label="Тип сообщения">
            {availableKinds.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                className={kind === k ? 'pill pill--active' : 'pill'}
                onClick={() => {
                  setKind(k);
                  setEditingTemplate(false);
                  setStatus(null);
                }}
              >
                {TEMPLATE_LABELS[k]}
              </button>
            ))}
          </div>
        )}

        <label>
          Текст сообщения
          <textarea
            rows={5}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setStatus(null);
            }}
          />
        </label>

        <div className="actions-col">
          <button
            type="button"
            className="btn btn--primary btn--wide"
            disabled={!text.trim()}
            onClick={() => void handleShare()}
          >
            Поделиться
          </button>
          <button
            type="button"
            className="btn btn--wide"
            disabled={!text.trim()}
            onClick={() => void handleCopy()}
          >
            Скопировать текст
          </button>
        </div>

        {status && (
          <div className="notice" role="status">
            {status}
          </div>
        )}

        <section className="subform">
          <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <h3>Шаблон «{TEMPLATE_LABELS[kind]}»</h3>
            <button
              type="button"
              className="link-btn"
              onClick={() => setEditingTemplate((v) => !v)}
            >
              {editingTemplate ? 'Скрыть' : 'Изменить шаблон'}
            </button>
          </div>

          {editingTemplate && (
            <>
              <textarea
                rows={4}
                aria-label="Текст шаблона"
                value={templateDraft}
                onChange={(e) => setTemplateDraft(e.target.value)}
              />
              <div className="pill-row">
                {TEMPLATE_PLACEHOLDERS.map((ph) => (
                  <button
                    key={ph}
                    type="button"
                    className="pill"
                    onClick={() => setTemplateDraft((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${ph}`)}
                  >
                    + {ph}
                  </button>
                ))}
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn btn--primary grow"
                  onClick={() => void handleSaveTemplate()}
                >
                  Сохранить шаблон
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void handleResetTemplate()}
                >
                  Сбросить
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
