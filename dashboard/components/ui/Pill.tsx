export function Pill({ label, live = true }: { label: string; live?: boolean }) {
  return (
    <div className="pill">
      {live ? <span className="pill__dot" /> : null}
      {label}
    </div>
  );
}
