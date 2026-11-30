import { Alert } from '@/components/ui/primitives';
import type { ConfirmView } from '@/lib/confirm/describe';
import { TxLink } from './tx-link';

/**
 * The words and the little progress bar of a transaction being confirmed (Send, batches, the checkout). It draws what
 * `describeConfirmation` decided; it has no rules of its own. `aria-live` announces each change.
 */
export function ConfirmStatus({
  view,
  txHash,
  failure,
  completedText,
}: {
  view: ConfirmView;
  txHash: string | null;
  /** Why it failed or is under review, in words (from the payment's failure code). */
  failure?: string | null;
  /** Replaces "Payment completed." (a batch says "Batch completed."). */
  completedText?: string;
}) {
  const tone =
    view.phase === 'completed'
      ? 'success'
      : view.phase === 'failed'
        ? 'danger'
        : view.phase === 'review'
          ? 'warning'
          : 'info';
  return (
    <div className="space-y-3" aria-live="polite">
      <Alert tone={tone}>
        <p className="font-medium">
          {view.phase === 'completed' && completedText ? completedText : view.headline}
        </p>
        {view.phase === 'failed' || view.phase === 'review' ? (
          <p className="mt-1">
            {failure ??
              (view.phase === 'failed'
                ? 'The payment did not go through. Nothing was taken unless your wallet says otherwise.'
                : 'We are checking this payment. Nothing is lost.')}
          </p>
        ) : view.hint ? (
          <p className="mt-1">{view.hint}</p>
        ) : null}
      </Alert>
      {view.step ? (
        <div
          role="progressbar"
          aria-label="Confirmations"
          aria-valuemin={0}
          aria-valuemax={view.step.of}
          aria-valuenow={view.step.done}
          aria-valuetext={`${view.step.done} of ${view.step.of} confirmations`}
          className="h-2 overflow-hidden rounded-full bg-surface-2"
        >
          <div
            className="h-full rounded-full bg-brand-600 transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${(view.step.done / view.step.of) * 100}%` }}
          />
        </div>
      ) : null}
      {txHash && (view.slow || view.phase !== 'confirming') ? (
        <p className="text-body">
          <TxLink hash={txHash} />
        </p>
      ) : null}
    </div>
  );
}
