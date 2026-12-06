export const LINKEDIN_DESTINATIONS = [
    { value: "personal", label: "Giangiacomo Ollandini" },
    { value: "practice", label: "G. Ollandini -GGOMED- Urologist" },
] as const;

export type LinkedInDestination = (typeof LINKEDIN_DESTINATIONS)[number]["value"];

export function isLinkedInDestination(value: unknown): value is LinkedInDestination {
    return LINKEDIN_DESTINATIONS.some((item) => item.value === value);
}
