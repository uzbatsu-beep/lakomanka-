import { useEffect, useState } from 'react';
import { formatFreeWindowsForDay, formatFreeWindowsForWeek } from '../lib/freeSlotsText';
import { copyMessageText, shareMessageText } from '../lib/messages';
import type { TimeInterval } from '../lib/schedule';

export type FreeSlotsShareTarget =
  | { kind: 'day'; date: string; windows: TimeInterval[] }
  | { kind: 'week'; days: Array<{ date: string; windows: TimeInterval[] }> };

interface Props {
  target: FreeSlotsShareTarget;
  onClose: () => void;
}

const MIN_DURATION_OPTIONS = [
  { minutes: 30, label: 'От 30 мин' },
  { minutes: 60, label: 'От 1 ч' },
  { minutes: 90, label: 'От 1.5 ч' },
] as const;

export function FreeSlotsShareSheet({ target, onClose }: Props) {
  const [minMinutes, setMinMinutes] = useState<number>(60);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    const generated =
      target.kind === 'day'
        ? formatFreeWindowsForDay(target.date, target.windows, minMinutes)
        : formatFreeWindowsForWeek(target.days, minMinutes);
    setText(generated);
    setStatus(null);
  }, [target, minMinutes]);

  const handleShare = async () => {
    setStatus(null);
    const res = await shareMessageText(text);
    if (res === 'shared') setStatus('Открыто меню «Поделиться»');
    else if (res === 'copied') setStatus('Меню «Поделиться» недоступно — текст скопирован');
    else if (res === 'failed') setStatus('Не удалось поделиться — скопируйте текст вручную');
  };

  const handleCopy = async () => {
    setStatus(null);
    const ok = await copyMessageText(text);
    setStatus(ok ? 'Текст свободных окон скопирован' : 'Не удалось скопировать — выделите текст вручную');
  };

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="free-slots-share-title">
      <header className="sheet__header">
        <button type="button" className="link-btn" onClick={onClose}>
          Закрыть
        </button>
        <h2 id="free-slots-share-title">Свободные окна</h2>
        <span />
      </header>

      <div className="sheet__body">
        <div>
          <p className="hint" style={{ marginBottom: '8px' }}>
            Показывать окна длительностью:
          </p>
          <div className="pill-row" role="radiogroup" aria-label="Минимальная длительность окна">
            {MIN_DURATION_OPTIONS.map((opt) => (
              <button
                key={opt.minutes}
                type="button"
                role="radio"
                aria-checked={minMinutes === opt.minutes}
                className={minMinutes === opt.minutes ? 'pill pill--active' : 'pill'}
                onClick={() => setMinMinutes(opt.minutes)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {text ? (
          <label>
            Готовый текст (можно поправить перед отправкой)
            <textarea
              rows={6}
              aria-label="Текст свободных окон"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setStatus(null);
              }}
            />
          </label>
        ) : (
          <p className="empty">Нет свободных окон выбранной длительности</p>
        )}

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
      </div>
    </div>
  );
}
