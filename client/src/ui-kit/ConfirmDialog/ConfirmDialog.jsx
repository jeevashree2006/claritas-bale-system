import Modal from '../Modal/Modal';
import Button from '../Button/Button';

/**
 * Yes/no confirmation. `children` can add extra inputs (e.g. a reason textarea).
 *   <ConfirmDialog open title="Deactivate vendor?" message="…" tone="danger" onConfirm={…} onClose={…} />
 */
export default function ConfirmDialog({
  open, title, message, confirmLabel = 'Confirm', tone = 'primary', loading = false, confirmDisabled = false, onConfirm, onClose, children,
}) {
  return (
    <Modal
      open={open}
      title={title}
      size="sm"
      onClose={loading ? undefined : onClose}
      footer={(
        <>
          <Button variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading} disabled={confirmDisabled}>{confirmLabel}</Button>
        </>
      )}
    >
      {message && <p className="text-muted" style={{ marginBottom: children ? 'var(--space-4)' : 0 }}>{message}</p>}
      {children}
    </Modal>
  );
}
