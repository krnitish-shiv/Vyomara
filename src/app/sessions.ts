/** Saved conversations for the desktop: list, open, export, delete. */
import type { AppConfig } from '../config/config.ts';
import type { DesktopConversationMessage, DesktopSessionHistory, DesktopSessionSummary } from '../desktop/contracts.ts';
import type { SessionMessage } from '../session/session.ts';
import { SqliteStore } from '../storage/sqlite-store.ts';

export function readDesktopSessions(config: AppConfig): readonly DesktopSessionSummary[] {
  const store = new SqliteStore(config.dataDirectory);
  try {
    return store.listSessions();
  } finally {
    store.close();
  }
}

/** Pins or unpins a conversation; returns the updated list. */
export function pinDesktopSession(config: AppConfig, sessionId: string, pinned: boolean): readonly DesktopSessionSummary[] {
  const store = new SqliteStore(config.dataDirectory);
  try {
    store.setSessionPinned(sessionId, pinned);
    return store.listSessions();
  } finally {
    store.close();
  }
}

/** Renames a conversation (an empty name goes back to its first question); returns the updated list. */
export function renameDesktopSession(config: AppConfig, sessionId: string, title: string): readonly DesktopSessionSummary[] {
  const store = new SqliteStore(config.dataDirectory);
  try {
    store.renameSession(sessionId, title);
    return store.listSessions();
  } finally {
    store.close();
  }
}

export function deleteDesktopSession(config: AppConfig, sessionId: string): boolean {
  const store = new SqliteStore(config.dataDirectory);
  try {
    return store.deleteSession(sessionId);
  } finally {
    store.close();
  }
}

export function readDesktopSession(config: AppConfig, sessionId: string): DesktopSessionHistory {
  const store = new SqliteStore(config.dataDirectory);
  try {
    const messages: DesktopConversationMessage[] = [];
    for (const message of store.getSession(sessionId).messages()) {
      if (message.role === 'user') {
        messages.push({ role: 'user', content: message.content });
      } else if (message.role === 'assistant' && message.kind !== 'tool-call') {
        messages.push({ role: 'assistant', content: message.content });
      }
    }
    return { sessionId, messages };
  } finally {
    store.close();
  }
}

export function exportDesktopSession(config: AppConfig, sessionId: string): string {
  const store = new SqliteStore(config.dataDirectory);
  try {
    const messages: readonly SessionMessage[] = store.getSession(sessionId).messages();
    return `${JSON.stringify({
      format: 'vyomara-session',
      version: 1,
      sessionId,
      exportedAt: new Date().toISOString(),
      messages,
    }, null, 2)}\n`;
  } finally {
    store.close();
  }
}
