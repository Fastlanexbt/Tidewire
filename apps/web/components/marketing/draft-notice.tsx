/** The first line of the privacy policy and the terms: they are drafts, not reviewed by a lawyer. */
export const DRAFT_NOTICE = 'Draft for the QIE Hackathon 3.0 release; not legal advice.';

export function DraftNotice() {
  return (
    <p className="tw-note" data-testid="draft-notice">
      <strong>{DRAFT_NOTICE}</strong>
      These are plain-language drafts. They will be reviewed and replaced before any wider launch.
    </p>
  );
}
