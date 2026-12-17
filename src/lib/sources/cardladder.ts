import type { CardIdentity } from "./match";

/*
 * Card Ladder (app.cardladder.com) - cross-check source for slabs.
 *
 * Card Ladder's data is only available to logged-in subscribers. Its web app signs in through
 * Firebase and reads from Firestore. The client below is a placeholder: it switches itself off
 * until CARDLADDER_EMAIL and CARDLADDER_PASSWORD are set, and the lookup is built and tested
 * against a real account (see README > "Card Ladder").
 */

export type CardLadderValue = { value: number | null; sales?: number | null; details?: Record<string, unknown> };

export type CardLadderClient = {
  value(card: CardIdentity, grader: string, grade: string): Promise<CardLadderValue | null>;
  close(): Promise<void>;
};

export async function createClient(log: (m: string) => void): Promise<CardLadderClient | null> {
  if (!process.env.CARDLADDER_EMAIL || !process.env.CARDLADDER_PASSWORD) {
    log("Card Ladder: no login configured - skipping (Komp + Alt still used).");
    return null;
  }
  log("Card Ladder: login is configured, but the Card Ladder lookup is not built yet - skipping.");
  return null;
}
