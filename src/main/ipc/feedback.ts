/** IPC for reply feedback (👍/👎 + note): saved in feedback.db; every 👎 is an eval candidate. Only the main window may send. */
import { ipcMain } from 'electron';
import { FeedbackStore, type FeedbackRating } from '../../storage/feedback.ts';
import { requireConfig, type MainContext } from '../context.ts';

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

export function registerFeedbackIpc(context: MainContext): void {
  ipcMain.handle('vyomara:feedback', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Feedback request is invalid.');
    const value = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
    const rating = value.rating === 'up' || value.rating === 'down' ? value.rating as FeedbackRating : undefined;
    const replyId = text(value.replyId);
    if (!rating || !replyId) throw new Error('Rate a reply up or down.');
    const store = new FeedbackStore(requireConfig(context).dataDirectory);
    try {
      const sessionId = text(value.sessionId);
      const twin = text(value.twin);
      const note = text(value.note);
      const prompt = text(value.prompt);
      const reply = text(value.reply);
      store.record({
        rating, replyId,
        ...(sessionId ? { sessionId } : {}), ...(twin ? { twin } : {}), ...(note ? { note } : {}),
        ...(prompt ? { prompt } : {}), ...(reply ? { reply } : {}),
      });
    } finally {
      store.close();
    }
  });
}
