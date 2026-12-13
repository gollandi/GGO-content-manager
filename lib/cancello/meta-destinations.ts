/** The two checkboxes are a choice within Meta, not a way to add destinations. */
export const META_DESTINATIONS = ["Instagram", "Facebook"] as const;
export type MetaDestination = typeof META_DESTINATIONS[number];

export function isMetaDestination(value: unknown): value is MetaDestination {
    return META_DESTINATIONS.some((channel) => value === channel);
}

export function validMetaSelection(value: unknown): value is MetaDestination[] {
    return Array.isArray(value) && value.length > 0 && value.length <= META_DESTINATIONS.length
        && value.every(isMetaDestination) && new Set(value).size === value.length;
}

export function sameMetaSelection(a: readonly MetaDestination[], b: readonly MetaDestination[]): boolean {
    return a.length === b.length && a.every((channel) => b.includes(channel));
}
