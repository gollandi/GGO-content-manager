import type { Metadata } from "next";
import { Familjen_Grotesk } from "next/font/google";
import "./globals.css";
import Providers from "../components/Providers";
import ShellGate from "../components/ShellGate";

const familjen = Familjen_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-familjen"
});

export const metadata: Metadata = {
  title: "GGO Med Content Manager",
  description: "Advanced content management and compliance tracking for GGOMed"
};

/**
 * The direction contract. Emitted as a real HTML comment so it survives the
 * production build and can be audited with a grep for the seed key.
 */
const DIRECTION_CONTRACT = `<!--
  IMPECCABLE DIRECTION CONTRACT
  THESIS: One decision at a time, at full size, in the colours of an Olivetti
  poster. It refuses the dark register, the KPI wall and the five-button foot.
  OWN-WORLD: White ground, flat square fields (sun yellow, rose, leaf, stone),
  quarter circles as the only ornament, one grotesque in four weights. Rounded
  corners belong to what you press or fill in. Red is the colour of publishing
  and of nothing else. Behind a post the ground is neutral grey.
  STORY: JJ opens on the first post, reads where and when it goes, and approves
  it in two steps or sends it back with a note. Diletta opens on what is hers to
  do and brings finished work against the free days of the calendar.
  FIRST VIEWPORT: The post on its neutral stage, the next ones in the yellow
  strip under it, the facts and the two acts beside it.
  FORM: Olivetti (direction A, chosen by JJ on 1 December 2026, with the neutral
  ground of B and the free days of C), seed key 8b7db7fe351650fd7021aac75f243dfa.
  FINISH: unreviewed and undocumented is unfinished; this build ends with the
  finish review, the verdict, and DESIGN.md
-->`;

export default function RootLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="it"
      className={familjen.variable}
      suppressHydrationWarning
    >
      <body className="font-sans bg-plate text-plate-foreground antialiased">
        <div hidden dangerouslySetInnerHTML={{ __html: DIRECTION_CONTRACT }} />
        <Providers>
          <ShellGate>{children}</ShellGate>
        </Providers>
      </body>
    </html>
  );
}
