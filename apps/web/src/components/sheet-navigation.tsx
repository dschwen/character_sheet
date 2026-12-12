"use client";

export function SheetNavigation<Id extends string>({
  sections,
  selected,
  onSelect,
  className,
  id,
}: {
  sections: readonly { id: Id; label: string; count?: number | undefined }[];
  selected: string;
  onSelect: (id: Id) => void;
  className?: string;
  id?: string;
}) {
  return (
    <nav
      className={className ? `tabs ${className}` : "tabs"}
      aria-label="Character sheet sections"
      id={id}
    >
      {sections.map(({ id, label, count }) => (
        <button
          key={id}
          type="button"
          className={id === selected ? "active" : undefined}
          aria-current={id === selected ? "page" : undefined}
          onClick={() => {
            onSelect(id);
          }}
        >
          {label}
          {count ? <span className="count">{String(count)}</span> : null}
        </button>
      ))}
    </nav>
  );
}
