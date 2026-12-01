import Sidebar from "./Sidebar";

export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-[100dvh] grid-cols-[104px_minmax(0,1fr)] max-lg:block max-lg:pb-[calc(4.75rem+env(safe-area-inset-bottom))]">
      <a href="#contenuto" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90] focus:bg-white focus:px-4 focus:py-3 focus:font-semibold">
        Vai al contenuto
      </a>
      <Sidebar />
      <main id="contenuto" tabIndex={-1} className="relative min-w-0 overflow-x-clip outline-none">{children}</main>
    </div>
  );
}
