export function EmptyState({ text }: { text: string }) {
  return (
    <div className="flex h-full items-center justify-center p-10">
      <p className="max-w-md text-center font-display text-2xl leading-snug font-bold tracking-tight text-quiet">{text}</p>
    </div>
  );
}
