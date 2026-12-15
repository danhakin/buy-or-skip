type BrandWordmarkProps = { mode: "light" | "dark" };

// "Buy or Skip" wordmark with its tag logo. Used in the expanded sidebar.
export function BrandWordmark({ mode }: BrandWordmarkProps) {
  return (
    <div
      className="openui-agent-sidebar-header__agent-name"
      style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600, fontSize: 15 }}
    >
      <img src="/buy-or-skip-logo.svg" alt="" width={22} height={22} style={{ borderRadius: 6 }} />
      <span style={{ color: mode === "dark" ? "#fff" : "#111" }}>Buy or Skip</span>
    </div>
  );
}
