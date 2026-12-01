/**
 * A Content Need's details as a person reads them. Sibilla stores her finding
 * for the machines on a line of its own (`finding:{json}`, ernesto-agents-house
 * core/sibilla-finding.js); the words around it are for JJ, the line is not.
 */
export function readableDetails(details: string | null | undefined): string {
    return (details ?? "")
        .split("\n")
        .filter((line) => !line.startsWith("finding:"))
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}
