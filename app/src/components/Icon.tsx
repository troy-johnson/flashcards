/** Line icons drawn on a 24-unit grid. Each one sits beside a text label, so it is hidden from screen readers. */
const paths = {
  check: "M5 12.5l4.5 4.5L19 7.5",
  again: "M19 12a7 7 0 1 1-2.2-5.1M19 4v4.5h-4.5",
  notYet: "M6 12h12",
  skip: "M5 12h13M13 6.5l5.5 5.5-5.5 5.5",
  sound: "M4 10v4h3.5L12 18V6L7.5 10zM15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10",
  back: "M14.5 6L8.5 12l6 6"
} as const;

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={paths[name]} />
    </svg>
  );
}

/** Marks the part of a heart word that must be learned by heart. */
export function HeartMark() {
  return (
    <svg className="heart-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 20.5S3.5 15.4 3.5 9.3A4.8 4.8 0 0 1 12 6.4a4.8 4.8 0 0 1 8.5 2.9c0 6.1-8.5 11.2-8.5 11.2z" />
    </svg>
  );
}

/** The one quiet picture in practice. It frames the start and the end of a round. */
export function SunMark({ setting = false }: { setting?: boolean }) {
  return (
    <svg className="sun-mark" viewBox="0 0 120 64" aria-hidden="true" focusable="false">
      <path className="sun-disc" d={setting ? "M36 56a24 24 0 0 1 48 0z" : "M60 8a24 24 0 1 1 0 48 24 24 0 0 1 0-48z"} />
      <path className="sun-ground" d="M8 57h104" />
    </svg>
  );
}
