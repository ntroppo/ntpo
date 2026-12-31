// @effect-diagnostics-next-line nodeBuiltinImport:off -- Fingerprint admitted frames synchronously.
import * as NodeCrypto from "node:crypto";
import type { MemoryContextSnapshot } from "@ntpo/contracts";

// The validated frame includes item IDs, revisions, content and truncation, but not the projection watermark.
export function memoryContextSignature(snapshot: MemoryContextSnapshot | undefined) {
  return snapshot
    ? NodeCrypto.createHash("sha256")
        .update(snapshot.memorySpaceId)
        .update("\0")
        .update(snapshot.renderedText)
        .digest("hex")
    : null;
}

const MAX_SESSIONS = 64;
const MAX_KEYS = 64;

type Session = { slots: Map<string, string>; attempt?: symbol };

export class ContextLedger {
  private readonly sessions = new Map<string, Session>();

  private session(sessionId: string) {
    const session = this.sessions.get(sessionId) ?? { slots: new Map<string, string>() };
    this.sessions.delete(sessionId);
    this.sessions.set(sessionId, session);
    if (this.sessions.size > MAX_SESSIONS) {
      const oldest = this.sessions.keys().next();
      if (!oldest.done) this.sessions.delete(oldest.value);
    }
    return session;
  }

  // A late acknowledgement must not repopulate a compacted or replaced session.
  beginDelivery(sessionId: string) {
    const attempt = Symbol();
    this.session(sessionId).attempt = attempt;
    return () => this.sessions.get(sessionId)?.attempt === attempt;
  }

  shouldDeliver(sessionId: string, key: string, signature: string | null) {
    return signature !== null && this.sessions.get(sessionId)?.slots.get(key) !== signature;
  }

  markDelivered(sessionId: string, key: string, signature: string) {
    const { slots } = this.session(sessionId);
    slots.set(key, signature);
    if (slots.size > MAX_KEYS) {
      const oldest = slots.keys().next();
      if (!oldest.done) slots.delete(oldest.value);
    }
  }

  clearKey(sessionId: string, key: string) {
    this.sessions.get(sessionId)?.slots.delete(key);
  }

  reset(sessionId: string) {
    this.sessions.delete(sessionId);
  }

  clear() {
    this.sessions.clear();
  }
}
