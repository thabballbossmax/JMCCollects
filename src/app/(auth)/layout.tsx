export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2">
          <Logo />
          <span className="text-lg font-semibold tracking-tight">SlabDesk</span>
        </div>
        {children}
      </div>
    </main>
  );
}

function Logo() {
  return (
    <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden>
      <rect x="6" y="3" width="20" height="26" rx="3" fill="var(--accent)" />
      <rect x="9" y="6" width="14" height="5" rx="1" fill="#fff" opacity=".9" />
      <rect x="9" y="13" width="14" height="13" rx="1.5" fill="#fff" opacity=".35" />
    </svg>
  );
}
