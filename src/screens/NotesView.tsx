import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import type { MasterNote } from '../db';
import {
  ValidationError,
  addNote,
  allNotes,
  deleteNote,
  toggleNotePinned,
  updateNote,
} from '../data/repo';

interface Props {
  focusedNoteId?: string;
}

export function NotesView({ focusedNoteId }: Props) {
  const notes = useLiveQuery(() => allNotes(), []);
  const [filter, setFilter] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [pinned, setPinned] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const resetForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setTitle('');
    setContent('');
    setPinned(false);
    setError(null);
  };

  const startCreate = () => {
    setEditingId(null);
    setTitle('');
    setContent('');
    setPinned(false);
    setError(null);
    setFormOpen(true);
  };

  const startEdit = (n: MasterNote) => {
    setEditingId(n.id);
    setTitle(n.title);
    setContent(n.content);
    setPinned(n.pinned);
    setError(null);
    setFormOpen(true);
  };

  const submit = async () => {
    try {
      if (editingId) {
        await updateNote(editingId, { title, content, pinned });
      } else {
        await addNote({ title, content, pinned });
      }
      resetForm();
    } catch (e) {
      setError(e instanceof ValidationError ? e.message : 'Не удалось сохранить заметку');
    }
  };

  const q = filter.trim().toLocaleLowerCase('ru');
  const filtered = (notes ?? []).filter(
    (n) =>
      !q ||
      n.title.toLocaleLowerCase('ru').includes(q) ||
      n.content.toLocaleLowerCase('ru').includes(q),
  );

  return (
    <section className="screen">
      <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <h1>Заметки и инструкции</h1>
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => (formOpen ? resetForm() : startCreate())}
        >
          {formOpen ? 'Скрыть' : '+ Новая'}
        </button>
      </div>

      {formOpen && (
        <form
          className="subform"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h2>{editingId ? 'Редактирование заметки' : 'Новая заметка или инструкция'}</h2>
          <label>
            Заголовок
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Регламент стерилизации, палитра, идеи…"
              autoFocus
            />
          </label>
          <label>
            Текст заметки или инструкции
            <textarea
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Шаги инструкции, пропорции, артикулы оттенков…"
            />
          </label>
          <label className="check" style={{ borderBottom: 0, minHeight: '36px', padding: 0 }}>
            <input
              type="checkbox"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
            />
            <span>Закрепить наверху списка</span>
          </label>
          {error && <p className="error">{error}</p>}
          <div className="row">
            <button type="submit" className="btn btn--primary grow">
              Сохранить заметку
            </button>
            <button type="button" className="btn" onClick={resetForm}>
              Отмена
            </button>
          </div>
        </form>
      )}

      {(notes?.length ?? 0) > 0 && (
        <input
          type="search"
          aria-label="Фильтр заметок"
          placeholder="Фильтр по заголовку или тексту…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}

      {notes === undefined ? null : filtered.length === 0 ? (
        <p className="empty">
          {notes.length === 0
            ? 'Заметок и инструкций пока нет. Сохраняйте сюда регламенты стерилизации, любимые формулы и списки покупок.'
            : 'По фильтру ничего не найдено'}
        </p>
      ) : (
        <ul className="visit-list">
          {filtered.map((n) => {
            const isFocused = focusedNoteId === n.id;
            return (
              <li
                key={n.id}
                className={
                  isFocused
                    ? 'note-card note-card--focused'
                    : n.pinned
                      ? 'note-card note-card--pinned'
                      : 'note-card'
                }
              >
                <div className="row" style={{ alignItems: 'baseline', justifyContent: 'space-between' }}>
                  <strong>{n.title}</strong>
                  {n.pinned && <span className="note-pin-badge">Закреплено</span>}
                </div>
                {n.content && <p className="notes-text">{n.content}</p>}

                {confirmDeleteId === n.id ? (
                  <div className="row" style={{ marginTop: '4px' }}>
                    <button
                      type="button"
                      className="btn btn--danger grow"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        if (editingId === n.id) resetForm();
                        void deleteNote(n.id);
                      }}
                    >
                      Подтвердить удаление
                    </button>
                    <button
                      type="button"
                      className="btn grow"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Оставить
                    </button>
                  </div>
                ) : (
                  <div className="material-card__actions">
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => void toggleNotePinned(n.id)}
                    >
                      {n.pinned ? 'Открепить' : 'Закрепить'}
                    </button>
                    <button
                      type="button"
                      className="link-btn"
                      aria-label={`Изменить заметку «${n.title}»`}
                      onClick={() => startEdit(n)}
                    >
                      Изменить
                    </button>
                    <button
                      type="button"
                      className="link-btn"
                      aria-label={`Удалить заметку «${n.title}»`}
                      onClick={() => setConfirmDeleteId(n.id)}
                    >
                      Удалить
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
