/** Right-aligned action buttons in a table row. Clicks here don't trigger the row's onRowClick. */
export default function RowActions({ children }) {
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div className="actions-cell" onClick={(e) => e.stopPropagation()}>{children}</div>
  );
}
