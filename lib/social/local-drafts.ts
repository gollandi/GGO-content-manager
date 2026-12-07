const LOCAL_DRAFT_PREFIX = "ggo:post-draft:v1:";

export const localDraftPrefix = (email: string) => `${LOCAL_DRAFT_PREFIX}${email.trim().toLowerCase()}`;

/** An explicit sign-out drops the composer copies in this tab. */
export function clearLocalPostDrafts() {
    try {
        for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
            const key = sessionStorage.key(i);
            if (key?.startsWith(LOCAL_DRAFT_PREFIX)) sessionStorage.removeItem(key);
        }
    } catch { /* Storage may be unavailable; sign-out still needs to proceed. */ }
}
