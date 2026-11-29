/**
 * The "write to us" line at the end of the Security page. With no support address configured it renders NOTHING: no placeholder,
 * no "coming soon". (The sentences above it already say what to include in a report.)
 */
export function SecurityContact({ email }: { email: string }) {
  const address = email.trim();
  if (!address) return null;
  return (
    <p>
      Write to <a href={`mailto:${address}`}>{address}</a>.
    </p>
  );
}
