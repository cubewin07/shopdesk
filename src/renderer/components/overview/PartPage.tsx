import { createContext, useContext, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SegmentedControl, type SegmentedOption } from '../ui/SegmentedControl';

const ActionSlot = createContext<HTMLElement | null>(null);

export interface PartSections<T extends string> {
  testId: string;
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
}

/** A part of Tổng quan: its sections in one line under the tabs, with the action of the open one at the right. The tab above already says the title. */
export function PartPage<T extends string>({ testId, title, sections, children }: { testId: string; title: string; sections: PartSections<T> | null; children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <div data-testid={testId} className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 px-10 pt-5 pb-12 max-xl:px-7">
      <h1 className="sr-only">{title}</h1>
      {sections && (
        <header className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <SegmentedControl testId={sections.testId} ariaLabel={sections.label} value={sections.value} options={sections.options} onChange={sections.onChange} />
          <div ref={setSlot} className="ml-auto flex shrink-0 gap-2.5 empty:hidden" />
        </header>
      )}
      <ActionSlot value={slot}>{children}</ActionSlot>
    </div>
  );
}

/** What the open section is mostly for, put in the line of the sections. */
export function PartAction({ children }: { children: ReactNode }) {
  const slot = useContext(ActionSlot);
  return slot && createPortal(children, slot);
}
