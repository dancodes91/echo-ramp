export function ActiveAccountBanner({ name }: { name: string | null }) {
  if (!name) {
    return null;
  }
  return <p className="echo-active-account">Transacting as {name}</p>;
}
