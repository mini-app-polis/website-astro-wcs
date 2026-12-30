/**
 * When the site menu asks the API whether to show the admin links.
 *
 * Clerk's listener fires on every session token renewal (about once a minute),
 * not only when the person changes. The answer only depends on who is signed
 * in, so it is asked once per person: again only after a different user signs
 * in, or after a sign-out. A failed or unfinished ask is not remembered, so the
 * next event retries it.
 */

export type AdminMenuDeps = {
  /** The signed-in user's id, or null when signed out. Waits for Clerk. */
  currentUserId: () => Promise<string | null>;
  /** Ask the API; true/false is its answer, null means no answer yet. */
  fetchIsAdmin: () => Promise<boolean | null>;
  reveal: () => void;
  hide: () => void;
};

/**
 * Build the menu's admin check: call it on load and on every auth event, and
 * it asks the API only when the signed-in person has changed since the last
 * answer, then shows or hides the admin links.
 */
export function createAdminMenuCheck(deps: AdminMenuDeps): () => Promise<void> {
  let askedFor: string | null = null;
  let inFlight: string | null = null;

  return async function check(): Promise<void> {
    const userId = await deps.currentUserId();
    if (!userId) {
      askedFor = null;
      inFlight = null;
      deps.hide();
      return;
    }
    if (userId === askedFor || userId === inFlight) return;

    inFlight = userId;
    try {
      const isAdmin = await deps.fetchIsAdmin();
      // Someone else signed in or out while the call was pending.
      if (inFlight !== userId) return;
      if (isAdmin === null) return;
      askedFor = userId;
      if (isAdmin) deps.reveal();
      else deps.hide();
    } catch {
      // Not remembered; the next auth event asks again.
    } finally {
      if (inFlight === userId) inFlight = null;
    }
  };
}
